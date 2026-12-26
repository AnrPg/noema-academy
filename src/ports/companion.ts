/**
 * The Companion port (docs/adr/083, docs/TOOL_TASKS.md §23): how the page reaches the Noema Companion, the small app on the
 * learner's own computer that runs the fixed, read-only probes of the programs there (Fusion through our add-in, Blender by
 * its probe file). The tool-task@1 runtime and the device's gateway know only this port; the browser's adapter speaks the
 * local API v1 (src/contracts/companion.ts) over loopback HTTP, the memory adapter is the reference and the tests' stand-in.
 *
 * The page pairs once per site, Noema account and computer: the Companion shows a 6-digit code, the learner types it here,
 * and the token that comes back stays encrypted on this device (DeviceSecrets) while the Companion keeps only its hash. The
 * Companion never signs in to Noema and never sends a snapshot anywhere: the page gets the probe's line and decides.
 *
 * The contract suite every adapter passes: src/ports/contract/companion.contract.ts.
 */
import type { AsyncResult } from '../kernel/result.ts';
import type {
  CompanionEvent,
  CompanionGrant,
  LocalFileRequest,
  LocalOpenRequest,
  LocalOs,
  LocalProbeRequest,
  LocalProgram,
} from '../contracts/companion.ts';

export type {
  CompanionEvent,
  CompanionGrant,
  LocalFileRequest,
  LocalOpenRequest,
  LocalProbeRequest,
  LocalProgram,
} from '../contracts/companion.ts';

/** where the page stands with the Companion:
    absent    no Companion answers (not installed, not running);
    blocked   the browser refuses this site the loopback ("local network") permission;
    unasked   the browser would ask the learner first: status() does not ask unless `ask` (the first call comes from a click);
    unpaired  a Companion answers, but this site and account are not paired with it (or the pairing ended on either side);
    paired    ready;
    outdated  the Companion speaks another version of the local API (the page or the Companion must be updated);
    refused   a Companion answers but does not serve this site (its build does not list this origin: 403 origin), so the
              browser's permission cannot help: another build of the Helper can (phase 6 review 1, C9);
    rekeyed   a Companion answers with a validly signed hello for this origin, but with another key than the one this page
              pinned when it paired (the Helper's key was lost and made again: a keychain error, a reinstall). The pairing is
              void: the page forgets its token and pin, and the learner pairs again, comparing the new key's fingerprint
              (`fingerprint`) with the Helper's window (phase 6 review 2, D1). Never `absent`: the Helper runs */
export type CompanionState = 'absent' | 'blocked' | 'unasked' | 'unpaired' | 'paired' | 'outdated' | 'refused' | 'rekeyed';
export const COMPANION_STATES: readonly CompanionState[] = [
  'absent',
  'blocked',
  'unasked',
  'unpaired',
  'paired',
  'outdated',
  'refused',
  'rekeyed',
];

export interface CompanionStatus {
  readonly state: CompanionState;
  /** the Companion's version and API, when one answered */
  readonly version?: string;
  readonly api?: number;
  readonly os?: LocalOs;
  /** `rekeyed`: the new key's fingerprint (companionKeyFingerprint), shown in the pairing step */
  readonly fingerprint?: string;
}

/** this page's pairing with the Companion, as screens show it (never the token) */
export interface CompanionLink {
  readonly pairedAt: number;
  readonly version?: string;
  readonly os?: LocalOs;
}

export interface Companion {
  /** where the page stands; never an error for a Companion that is absent or refuses (that is a state). `ask`: the call
      comes from the learner's click, so the browser may ask for the loopback permission */
  status(opts?: { readonly ask?: boolean }): AsyncResult<CompanionStatus>;
  /** starts a pairing: the Companion brings its window forward with the site's origin and a 6-digit code; `fingerprint`: the
      Helper's key as its window shows it ("3F2A 91C0 7B1E 0D44", a Companion that proved its signed hello), shown beside the
      code field so a code typed for another program is a red flag (phase 6 review 1, C4; an adapter may leave it out) */
  pair(start: {
    readonly deviceLabel?: string;
  }): AsyncResult<{ readonly pairingId: string; readonly expiresAt?: number; readonly fingerprint?: string }>;
  /** the code the learner typed: the token is kept on this device only (companion.pair_code: wrong, params.left;
      companion.pair_expired: expired, locked after 5 wrong codes, or unknown) */
  confirm(pairingId: string, code: string): AsyncResult<CompanionLink>;
  /** forgets the pairing on both sides (on this device even when the Companion cannot be reached) */
  unpair(): AsyncResult<void>;
  /** the programs found on the computer (Fusion with its add-in's state, Blender with its version) */
  programs(): AsyncResult<readonly LocalProgram[]>;
  /** asks the learner, in the Companion's own window, to install or update Fusion's add-in; the answer comes as an event */
  installBridge(program: 'fusion'): AsyncResult<'pending' | 'installed'>;
  /** the folders the learner picked for this account */
  grants(): AsyncResult<readonly CompanionGrant[]>;
  /** opens the Companion's native folder picker; the answer comes as an event */
  requestGrant(purpose: string, suggest?: string): AsyncResult<'pending'>;
  /** runs the program's fixed probe → its raw output (the `NOEMA-PROBE <nonce> <json>` line), unparsed: the caller parses it
      with the tool's parser (src/contracts/companion.ts LOCAL_PROBES), as the server does */
  observe(req: LocalProbeRequest): AsyncResult<string>;
  /** downloads a published starting file into the task folder (sha256 checked; nothing is left behind when it differs) */
  fetchFile(req: LocalFileRequest): AsyncResult<void>;
  /** opens a file of the task folder in the program */
  open(req: LocalOpenRequest): AsyncResult<void>;
  /** what happened since `after` (a sequence number; 0: from the start), in order */
  events(after: number): AsyncResult<readonly CompanionEvent[]>;
}
