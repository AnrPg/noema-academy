/* noema-academy — terminal workspaces (docs/adr/072 "Phase 4b: terminal workspaces", docs/TOOL_TASKS.md §19): the data the
   runner, the API, the terminal tool and the browser share. Pure (no I/O).

   A workspace is a long-lived sandbox of the server runner, one per learner and activity: a small Linux machine with a
   terminal, closed after 15 minutes without typing and after 2 hours at most, one per learner (opening another closes the
   first). The terminal goes browser ⇄ API ⇄ runner over WebSockets; a tool-task@1 task with the tool terminal@1 is checked
   by a fixed, read-only probe the runner runs inside the workspace (PROBE_SCRIPT), whose output the runner reads into the
   snapshot below (parseProbe). The learner's input never reaches the probe's command line. */
import { hmacSha256Hex } from '../kernel/bytes.ts';
import type { Json } from './tool-task.ts';

/** one image a workspace may run (WORKSPACE_IMAGES); later phases add docker, k3d, k9s… as more entries */
export interface WorkspaceImage {
  readonly id: string;
  /** terminal: a shell (terminal@1); desktop: a GUI program streamed to the browser (desktop@1, docs/adr/072 "Phase 4c") */
  readonly kind: 'terminal' | 'desktop';
  /** the image's name after the runner's prefix (<prefix><image>:<tag>, the same as the run images: noema-run-<image>) */
  readonly image: string;
  /** it has git (the probe reads repositories only then) */
  readonly git: boolean;
  /** what it holds, for authors (docs) */
  readonly holds: string;
  readonly cpus: number;
  readonly memoryMb: number;
  readonly pids: number;
  /** the size of /home/learner and of /tmp */
  readonly homeMb: number;
}

/** the images of workspaces, the default first; a task names one (task.json "workspace.image") */
export const WORKSPACE_IMAGES: Readonly<Record<string, WorkspaceImage>> = Object.freeze({
  workspace: Object.freeze({
    id: 'workspace',
    kind: 'terminal',
    image: 'workspace',
    git: true,
    holds: 'bash, git, coreutils, findutils, grep, sed, gawk, diffutils, less, nano, tree',
    cpus: 1,
    memoryMb: 512,
    pids: 128,
    homeMb: 256,
  }),
  bash: Object.freeze({
    id: 'bash',
    kind: 'terminal',
    image: 'bash',
    git: false,
    holds: 'bash, coreutils, grep, sed, gawk, findutils, diffutils, jq, bc (the image of the bash runs)',
    cpus: 1,
    memoryMb: 256,
    pids: 128,
    homeMb: 128,
  }),
  // phase 4c (docs/adr/072 "Phase 4c: streamed programs"): one X display, KasmVNC and Selkies on it, xterm as the demo program
  desktop: Object.freeze({
    id: 'desktop',
    kind: 'desktop',
    image: 'desktop',
    git: false,
    holds: 'an X display (KasmVNC, software rendering), openbox, xterm; streamed with Selkies (WebRTC) or KasmVNC',
    cpus: 2,
    memoryMb: 2048,
    pids: 256,
    homeMb: 512,
  }),
});
/** the images of terminal workspaces (terminal@1's "workspace.image") */
export const WORKSPACE_IMAGE_IDS: readonly string[] = Object.freeze(
  Object.values(WORKSPACE_IMAGES)
    .filter(i => i.kind === 'terminal')
    .map(i => i.id),
);
/** every workspace image the runner has, terminal and desktop (code.open_workspace's "image") */
export const ALL_WORKSPACE_IMAGE_IDS: readonly string[] = Object.freeze(Object.keys(WORKSPACE_IMAGES));

export const WORKSPACE_LIM = Object.freeze({
  /** closed after this long without typing (or Stay) */
  idleMs: 15 * 60_000,
  /** "Closes in 2 min" is said this long before the idle close */
  warnMs: 2 * 60_000,
  /** closed after this long, whatever happens */
  maxMs: 2 * 60 * 60_000,
  /** a terminal ticket is good this long, once */
  ticketMs: 30_000,
  /** the task's starting files */
  files: 64,
  filesKb: 256,
  pathChars: 200,
  /** a terminal's size */
  minCols: 10,
  maxCols: 500,
  minRows: 2,
  maxRows: 200,
  /** the largest WebSocket message either side takes (a paste is cut into frames of this size) */
  frameBytes: 64 * 1024,
  /** the probe: its time and what is read of its output */
  probeMs: 10_000,
  probeBytes: 512 * 1024,
  /** what the snapshot keeps */
  fileList: 200,
  history: 200,
  repos: 10,
  commits: 50,
  branches: 50,
  tree: 200,
  status: 200,
  /** text of one value (a path, a command, a message) */
  valueChars: 1024,
});

/** a workspace's id (the runner's): it names the sandbox noema-ws-<id> */
export const WORKSPACE_ID_RE = /^[a-z0-9]{20}$/;
/** the learner's home in the workspace; the terminal and the probe start there */
export const WORKSPACE_HOME = '/home/learner';
/** a starting file's path: relative, safe, under the home */
export const WORKSPACE_PATH_RE = /^(?!\.noema(?:\/|$))(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._+-]+(?:\/[A-Za-z0-9._+-]+)*$/;
/** where the terminal starts, relative to the home ('' = the home) */
export const WORKSPACE_CWD_RE = /^(?:[A-Za-z0-9._+-]+(?:\/[A-Za-z0-9._+-]+)*)?$/;

export type WorkspaceStatus = 'starting' | 'on' | 'idle' | 'closed';
/** why a workspace closed */
export type WorkspaceEnd = 'idle' | 'cap' | 'closed' | 'replaced' | 'failed';

/** a workspace as the runner and the API tell it */
export interface WorkspaceState {
  readonly id: string;
  readonly status: WorkspaceStatus;
  readonly image: string;
  readonly activity: string;
  /** epoch ms */
  readonly startedAt: number;
  readonly lastActiveAt: number;
  /** when it closes for idleness, if nobody types */
  readonly idleAt: number;
  /** when it closes in any case (the 2 h cap) */
  readonly closesAt: number;
  readonly end?: WorkspaceEnd;
  /** terminal or desktop (phase 4c; the runner says it, an older runner leaves it out: terminal) */
  readonly kind?: 'terminal' | 'desktop';
  /** a desktop: the streams it serves, the preferred first (selkies only where WebRTC can reach it) */
  readonly streams?: readonly ('selkies' | 'kasmvnc')[];
}

/** a message of the terminal's WebSocket in a text frame (binary frames are the terminal's bytes) */
export type TerminalClientMessage = { readonly t: 'resize'; readonly cols: number; readonly rows: number } | { readonly t: 'stay' };
export type TerminalServerMessage =
  | {
      readonly t: 'state';
      readonly status: 'on' | 'idle';
      /** the runner's epoch ms (another clock than the browser's: read idleInMs and closesInMs instead) */
      readonly idleAt: number;
      readonly closesAt: number;
      /** how long from now until the idle close and the 2 h cap, by the runner's clock (review R25; an older runner leaves them out) */
      readonly idleInMs?: number;
      readonly closesInMs?: number;
    }
  | { readonly t: 'closed'; readonly why: WorkspaceEnd };

/** a client's text frame, or null when it is not one of TerminalClientMessage */
export function readClientMessage(text: string): TerminalClientMessage | null {
  if (text.length > 200) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  const m = v as { t?: unknown; cols?: unknown; rows?: unknown };
  if (m.t === 'stay') return { t: 'stay' };
  if (m.t === 'resize' && Number.isInteger(m.cols) && Number.isInteger(m.rows)) {
    const cols = Math.min(WORKSPACE_LIM.maxCols, Math.max(WORKSPACE_LIM.minCols, m.cols as number));
    const rows = Math.min(WORKSPACE_LIM.maxRows, Math.max(WORKSPACE_LIM.minRows, m.rows as number));
    return { t: 'resize', cols, rows };
  }
  return null;
}

/** the problems of a workspace's starting files and folder (task.json "workspace"; the API and the runner check them too) */
export function workspaceFilesProblem(files: unknown, cwd?: unknown): string | null {
  if (files !== undefined) {
    if (!files || typeof files !== 'object' || Array.isArray(files)) return 'files is an object of path → text';
    const entries = Object.entries(files as Record<string, unknown>);
    if (entries.length > WORKSPACE_LIM.files) return `at most ${String(WORKSPACE_LIM.files)} files`;
    let bytes = 0;
    for (const [p, t] of entries) {
      if (p.length > WORKSPACE_LIM.pathChars || !WORKSPACE_PATH_RE.test(p))
        return `the path ${JSON.stringify(p.slice(0, 80))} is not a safe relative path (letters, digits, . _ + -, folders with /; not .noema)`;
      if (typeof t !== 'string') return `the file ${p} is not a text`;
      bytes += new TextEncoder().encode(t).length;
    }
    if (bytes > WORKSPACE_LIM.filesKb * 1024) return `the files hold at most ${String(WORKSPACE_LIM.filesKb)} KB`;
  }
  if (cwd !== undefined && !(typeof cwd === 'string' && cwd.length <= WORKSPACE_LIM.pathChars && WORKSPACE_CWD_RE.test(cwd)))
    return 'cwd is a folder relative to the home (letters, digits, . _ + -)';
  return null;
}

/* ---------- the shell and the probe (fixed texts of the runner: no learner input in them) ---------- */

/** the learner's shell: bash with the runner's rc file (read-only at /in/.noema/bashrc), started in the task's folder */
export const TERMINAL_COMMAND: readonly string[] = Object.freeze(['/bin/bash', '--rcfile', '/in/.noema/bashrc', '-i']);

/** the rc file: a prompt, and every command with its exit code and folder in ~/.noema/history (what the probe reads) */
export const WORKSPACE_BASHRC = `# noema workspace (docs/adr/072): the runner's rc file, read-only
[ -r /etc/bash/bashrc ] && . /etc/bash/bashrc
export HOME=${WORKSPACE_HOME} LANG=C.UTF-8 TERM=xterm-256color PAGER=less EDITOR=nano GIT_PAGER=cat
PS1='\\[\\e[32m\\]learner@ws\\[\\e[0m\\]:\\[\\e[34m\\]\\w\\[\\e[0m\\]\\$ '
HISTFILE="$HOME/.noema/bash_history"; HISTSIZE=2000; HISTFILESIZE=2000; HISTCONTROL=; HISTTIMEFORMAT=
mkdir -p "$HOME/.noema" 2>/dev/null
__noema_last=
__noema_log() {
  local e=$? n c
  read -r n c <<<"$(builtin history 1)"
  if [ -n "$n" ] && [ "$n" != "$__noema_last" ]; then
    if [ -n "$__noema_last" ] || [ "$n" = 1 ]; then
      c=\${c//[$'\\t\\n\\r']/ }
      printf '%s\\t%s\\t%s\\n' "$e" "$PWD" "\${c:0:1000}" >>"$HOME/.noema/history" 2>/dev/null
    fi
    __noema_last=$n
  fi
  return $e
}
PROMPT_COMMAND=__noema_log
[ -n "$NOEMA_CWD" ] && [ -d "$HOME/$NOEMA_CWD" ] && cd "$HOME/$NOEMA_CWD"
`;

/** the container's own command: the task's files from /in into the home (not the runner's .noema), then it waits until
    the runner removes it (PID 1 is bash, which reaps the processes the terminal leaves) */
export const WORKSPACE_KEEPALIVE: readonly string[] = Object.freeze([
  '/bin/bash',
  '-c',
  `cd ${WORKSPACE_HOME} || exit 1
( cd /in && find -L . -mindepth 1 -maxdepth 8 \\( -name '..*' -o -path ./.noema \\) -prune -o -type f -print0 | while IFS= read -r -d '' f; do
    mkdir -p "${WORKSPACE_HOME}/$(dirname "$f")" && cat "$f" >"${WORKSPACE_HOME}/$f"; done ) 2>/dev/null
mkdir -p ${WORKSPACE_HOME}/.noema && : >${WORKSPACE_HOME}/.noema/history
trap 'exit 0' TERM INT
while :; do sleep 3600 & wait $!; done`,
]);

/** the backends' readiness check: wait (up to 30 s) until the file exists (the keep-alive's ~/.noema/history, a desktop's
    DESKTOP_READY); the path is an argument, never part of the script */
export const readyCommand = (path: string): readonly string[] => [
  '/bin/sh',
  '-c',
  'i=0; while [ ! -e "$1" ] && [ $i -lt 300 ]; do sleep 0.1; i=$((i+1)); done; [ -e "$1" ]',
  'noema-ready',
  path,
];

/** the probe: bash with the runner's nonce as its only argument; it prints NUL-separated records "<nonce>\t<kind>\t…" and
    changes nothing (git with GIT_OPTIONAL_LOCKS=0, no hooks, no fsmonitor, no pager). A record without the nonce (the
    learner's own output, a file that holds such text) is not read. */
export const PROBE_SCRIPT = `N=$1
cd ${WORKSPACE_HOME} 2>/dev/null || exit 0
export LC_ALL=C GIT_OPTIONAL_LOCKS=0 GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_TERMINAL_PROMPT=0 GIT_PAGER=cat PAGER=cat
find . -mindepth 1 -maxdepth 6 \\( -name .git -o -path ./.noema \\) -prune -o \\( -type f -o -type d -o -type l \\) -printf "$N\\tF\\t%y\\t%s\\t%P\\0" 2>/dev/null | head -z -n ${String(WORKSPACE_LIM.fileList)}
if [ -f .noema/history ]; then tail -n ${String(WORKSPACE_LIM.history)} .noema/history | while IFS= read -r l; do printf '%s\\tH\\t%s\\0' "$N" "$l"; done; fi
command -v git >/dev/null 2>&1 || exit 0
G() { git -c core.fsmonitor=false -c core.hooksPath=/dev/null -c core.untrackedCache=false -c safe.directory='*' -c color.ui=false "$@"; }
find . -maxdepth 5 -name .git -prune -printf '%h\\0' 2>/dev/null | head -z -n ${String(WORKSPACE_LIM.repos)} | while IFS= read -r -d '' d; do
  ( cd "$d" 2>/dev/null || exit 0
    r=\${d#./}; [ "$d" = . ] && r=.
    printf '%s\\tR\\t%s\\0' "$N" "$r"
    printf '%s\\tB\\t%s\\0' "$N" "$(G symbolic-ref --short -q HEAD 2>/dev/null)"
    G for-each-ref --count=${String(WORKSPACE_LIM.branches)} --format="$N%09L%09%(refname:short)" refs/heads 2>/dev/null | tr '\\n' '\\0'
    printf '%s\\tN\\t%s\\0' "$N" "$(G rev-list --count HEAD 2>/dev/null || echo 0)"
    G log -n ${String(WORKSPACE_LIM.commits)} --format="$N%x09C%x09%h%x09%s" 2>/dev/null | tr '\\n' '\\0'
    G ls-tree -r -z --name-only HEAD 2>/dev/null | head -z -n ${String(WORKSPACE_LIM.tree)} | while IFS= read -r -d '' p; do printf '%s\\tT\\t%s\\0' "$N" "$p"; done
    G status --porcelain=v1 -z --untracked-files=all 2>/dev/null | head -z -n ${String(WORKSPACE_LIM.status)} | while IFS= read -r -d '' s; do printf '%s\\tS\\t%s\\0' "$N" "$s"; done
    printf '%s\\tE\\t\\0' "$N" )
done
`;

/** the probe's command line (the nonce is the runner's own random hex, never the learner's) */
export const probeCommand = (nonce: string): readonly string[] => [
  '/bin/bash',
  '--noprofile',
  '--norc',
  '-c',
  PROBE_SCRIPT,
  'noema-probe',
  nonce,
];
export const PROBE_NONCE_RE = /^[0-9a-f]{32}$/;

/** the snapshot of a workspace (terminal@1's observes: files, history, git) */
export interface WorkspaceSnapshot {
  readonly files: readonly { readonly path: string; readonly type: 'file' | 'dir' | 'link'; readonly size: number }[];
  readonly history: readonly { readonly command: string; readonly exit: number; readonly cwd: string }[];
  readonly git: {
    readonly repos: readonly {
      readonly path: string;
      readonly branch: string;
      readonly branches: readonly string[];
      readonly commitCount: number;
      readonly commits: readonly { readonly id: string; readonly message: string }[];
      readonly tree: readonly string[];
      readonly staged: readonly string[];
      readonly modified: readonly string[];
      readonly untracked: readonly string[];
      readonly clean: boolean;
    }[];
  };
}

const cut = (s: string): string => (s.length > WORKSPACE_LIM.valueChars ? s.slice(0, WORKSPACE_LIM.valueChars) : s);
/** the learner's home as the history shows it: ~ and paths under it */
/** a folder as the snapshot names it: under the home relative to it like files.path and git.repos.path ("." the home itself),
    anywhere else its absolute path (/tmp) */
const homeRel = (p: string): string =>
  p === WORKSPACE_HOME ? '.' : p.startsWith(WORKSPACE_HOME + '/') ? p.slice(WORKSPACE_HOME.length + 1) : p;

/** the probe's output (stdout) → the snapshot; records without the nonce are dropped, every list is bounded */
export function parseProbe(out: string, nonce: string): WorkspaceSnapshot {
  const files: { path: string; type: 'file' | 'dir' | 'link'; size: number }[] = [];
  const history: { command: string; exit: number; cwd: string }[] = [];
  type Repo = WorkspaceSnapshot['git']['repos'][number] & {
    branches: string[];
    commits: { id: string; message: string }[];
    tree: string[];
    staged: string[];
    modified: string[];
    untracked: string[];
    branch: string;
    commitCount: number;
    clean: boolean;
  };
  const repos: Repo[] = [];
  let repo: Repo | null = null;
  let renamed = false;
  const lead = nonce + '\t';
  for (const rec of out.split('\0')) {
    if (!rec.startsWith(lead)) {
      renamed = false;
      continue;
    }
    const body = rec.slice(lead.length);
    const tab = body.indexOf('\t');
    const kind = tab < 0 ? body : body.slice(0, tab);
    const rest = tab < 0 ? '' : body.slice(tab + 1);
    if (kind === 'F' && files.length < WORKSPACE_LIM.fileList) {
      const [y = '', size = '0'] = rest.split('\t', 2);
      const path = rest.split('\t').slice(2).join('\t');
      const type = y === 'd' ? 'dir' : y === 'l' ? 'link' : y === 'f' ? 'file' : null;
      if (type && path) files.push({ path: cut(path), type, size: Number(size) || 0 });
    } else if (kind === 'H' && history.length < WORKSPACE_LIM.history) {
      const [e = '', cwd = ''] = rest.split('\t', 2);
      const command = rest.split('\t').slice(2).join('\t');
      if (/^\d{1,3}$/.test(e)) history.push({ command: cut(command), exit: Number(e), cwd: cut(homeRel(cwd)) });
    } else if (kind === 'R' && repos.length < WORKSPACE_LIM.repos) {
      repo = {
        path: cut(rest),
        branch: '',
        branches: [],
        commitCount: 0,
        commits: [],
        tree: [],
        staged: [],
        modified: [],
        untracked: [],
        clean: true,
      };
      repos.push(repo);
    } else if (repo) {
      if (kind === 'B') repo.branch = cut(rest);
      else if (kind === 'L' && repo.branches.length < WORKSPACE_LIM.branches && rest) repo.branches.push(cut(rest));
      else if (kind === 'N') repo.commitCount = /^\d{1,9}$/.test(rest) ? Number(rest) : 0;
      else if (kind === 'C' && repo.commits.length < WORKSPACE_LIM.commits) {
        const i = rest.indexOf('\t');
        if (i > 0) repo.commits.push({ id: rest.slice(0, i), message: cut(rest.slice(i + 1)) });
      } else if (kind === 'T' && repo.tree.length < WORKSPACE_LIM.tree && rest) repo.tree.push(cut(rest));
      else if (kind === 'S') {
        // porcelain v1 -z: "XY path"; after a rename or a copy (X is R or C) the next record is the old path
        if (renamed) {
          renamed = false;
          continue;
        }
        const x = rest[0] ?? ' ',
          y = rest[1] ?? ' ',
          p = cut(rest.slice(3));
        if (!p) continue;
        repo.clean = false;
        if (x === '?' && y === '?') {
          if (repo.untracked.length < WORKSPACE_LIM.status) repo.untracked.push(p);
        } else {
          if (x !== ' ' && x !== '?' && repo.staged.length < WORKSPACE_LIM.status) repo.staged.push(p);
          if (y !== ' ' && y !== '?' && repo.modified.length < WORKSPACE_LIM.status) repo.modified.push(p);
        }
        renamed = x === 'R' || x === 'C';
      } else if (kind === 'E') repo = null;
    }
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const r of repos) {
    r.branches.sort();
    r.tree.sort();
    r.staged.sort();
    r.modified.sort();
    r.untracked.sort();
  }
  repos.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files, history, git: { repos } };
}

/** the snapshot as the Tool port's JSON (src/contracts/tool-task.ts ToolSnapshot.data) */
export const snapshotData = (s: WorkspaceSnapshot): { readonly [k: string]: Json } => s as unknown as { readonly [k: string]: Json };

/** the owner key the runner keeps for a workspace: an HMAC of the person's id (the runner never sees the id itself) */
export const OWNER_RE = /^[0-9a-f]{64}$/;
/** the owner key of a person under a public, fixed key: for tests and a deployment without a runner secret only. Anyone with a
    list of person ids could compute it, so the API keys it with its secret instead (ownerKeyer, review R15) */
export const ownerKey = (personId: string): string => hmacSha256Hex('noema-workspace-owner', personId);
/** the owner keys of a deployment (review R15): HMAC-SHA256 of the person's id under a key derived from the API's secret
    (NOEMA_RUNNER_SECRET, label "noema-workspace-owner"), so the runner's and the TURN server's logs (which hold a prefix of it)
    cannot be linked to people by someone who only holds person ids. What the runner, the ticket and terminal@1's session hold
    instead of the id */
export function ownerKeyer(secret: string): (personId: string) => string {
  const key = hmacSha256Hex(secret, 'noema-workspace-owner');
  return personId => hmacSha256Hex(key, personId);
}
