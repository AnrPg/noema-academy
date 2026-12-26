/**
 * code.open_workspace and code.close_workspace on the API (docs/adr/072 "Phase 4b"): the learner's terminal workspace on the
 * server runner. The API never talks to Docker or Kubernetes: it checks the input, keeps each person to their rate (10 new
 * workspaces in 10 minutes, 30 tickets a minute) and calls the runner through the WorkspaceRunner port (signed HTTP) with the
 * person's owner key (a keyed hash of their id: the runner never holds the id). The ticket of the terminal's WebSocket is
 * issued only for a workspace the runner says is the person's and open. One event each, WorkspaceOpened and WorkspaceClosed
 * (ids only: never what the learner typed); the check of a terminal task is learn.check_tool_task (terminal@1).
 *
 * Phase 4c (docs/adr/072 "Phase 4c: streamed programs"): code.open_workspace with a desktop image (kind desktop) answers the
 * streams the desktop serves (selkies only when this API has a TURN server, kasmvnc always) and no terminal ticket;
 * code.stream_ticket gives a one-time ticket for one stream (its purpose: selkies or kasmvnc); code.stream_ice the ICE
 * servers of WebRTC with TURN credentials good 10 minutes (the TURN REST scheme: src/ports/turn.ts); code.stream_test a
 * stream of a small test desktop of its own (Settings › Advanced › Test my connection), which leaves the learner's
 * workspace alone and closes after 10 minutes.
 *
 * Who may open what (review R7, docs/adr/072 "Review 1"): a task of a published pack (publisher, subject) is read from the
 * pack (the ToolTaskSource of learn.check_tool_task): it must be a terminal@1 or desktop@1 task, and its image, files and
 * folder are opened, never the device's. A local pack's task cannot be checked by the server, so it opens a terminal
 * workspace (1 CPU) bounded by the person's caps, and a desktop only where the deployment says so (NOEMA_RUNNER_DESKTOPS:
 * published by default, all, off). Desktops, the test's included, have a rate of their own per person. code.stream_ice mints
 * TURN credentials only for the person's own open desktop that offers selkies, good while it is open (review R8, R4).
 *
 * Phase 5 (docs/adr/072 "Phase 5: Blender and Wireshark"): a desktop task of a published pack may name the file its program
 * opens (workspace.open) and binary starting files (workspace.blobs {path: {sha256, bytes}}, published beside the pack at
 * <publisher>/<subject>/tool-files/<sha256>). The API opens the desktop telling the runner how many files follow (its program
 * starts once they are there), then reads each file from the ToolFiles port (after the policy, the runner and the rate
 * limits, and only for a desktop that needs them: review P9) and uploads them one by one (WorkspaceRunner.upload; runner.busy
 * is tried again), the reads and the uploads all within UPLOAD_BUDGET_MS (review P10: each bounded by what is left of it).
 * A file that cannot be read or uploaded closes the desktop and answers the error: a desktop without its files is never
 * handed out. A workspace that was open already (reused) gets nothing again, unless the runner says its uploads are not all
 * there (uploadsPending: an open whose uploads were cut, review P8); it then gets them again and the runner skips the ones it
 * has. The tools whose tasks open a workspace, and the images
 * each may name, come from TOOL_CATALOG (terminal@1, desktop@1, blender@1, wireshark@1).
 */
import { NoemaError } from '../../../kernel/errors.ts';
import { err, ok } from '../../../kernel/result.ts';
import type { CloudEvent } from '../../../contracts/events/cloudevents.ts';
import {
  WORKSPACE_IMAGES,
  ownerKey,
  workspaceBlobsProblem,
  workspaceFilesProblem,
  type WorkspaceState,
} from '../../../contracts/workspaces.ts';
import { TOOL_CATALOG } from '../../../contracts/tool-task.ts';
import type { ToolFiles } from '../../../ports/tool-files.ts';
import { DESKTOP_LIM, STREAM_TEST_ACTIVITY, type DesktopPolicy } from '../../../contracts/desktops.ts';
import type { StreamKind } from '../../../contracts/streams.ts';
import type { TurnCredentials } from '../../../ports/turn.ts';
import type { PublishedToolTask, ToolTaskSource } from '../../../ports/tool.ts';
import type { RateLimiter } from '../../../ports/rate-limit.ts';
import type { TenancyUnitOfWork } from '../../../ports/tenancy.ts';
import type { WorkspaceRunner } from '../../../ports/workspaces.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import type { Tickets } from './ticket.ts';

export interface WorkspaceOpsDeps {
  /** the runner; null where the deployment has none (NOEMA_RUNNER_URL unset) */
  readonly runner: WorkspaceRunner | null;
  readonly tickets: Tickets | null;
  readonly transact: TenancyUnitOfWork;
  readonly now: () => number;
  readonly newId: () => string;
  /** the new workspaces of one person (api.ts: 10 in 10 minutes) */
  readonly openLimiter?: RateLimiter;
  /** the tickets of one person, a reconnect included (api.ts: 30 a minute); the ICE servers count here too */
  readonly ticketLimiter?: RateLimiter;
  /** the TURN server's credentials (phase 4c); null: no WebRTC stream is offered */
  readonly turn?: TurnCredentials | null;
  /** the published tool tasks (NOEMA_PACKS_URL): a published pack's task is opened as its pack names it (review R7) */
  readonly published?: ToolTaskSource;
  /** which desktops this API opens (NOEMA_RUNNER_DESKTOPS); default published */
  readonly desktops?: DesktopPolicy;
  /** the desktops one person may open, Test my connection's included (api.ts: 6 an hour) */
  readonly desktopLimiter?: RateLimiter;
  /** a person's owner key (api.ts: keyed with NOEMA_RUNNER_SECRET, review R15); default the unkeyed ownerKey (tests) */
  readonly ownerKey?: (personId: string) => string;
  /** the published tool files (phase 5: a task's workspace.blobs); none: a task with blobs is not opened */
  readonly toolFiles?: ToolFiles;
  /** wait this long (api.ts: setTimeout; tests: the clock moves); none: runner.busy during the uploads is not tried again */
  readonly sleep?: (ms: number) => Promise<void>;
}

/** how long the reads and the uploads of one open's files may take in all, runner.busy retries included (code.open_workspace's
    timeoutMs is above the runner's open, 150 s, plus this) */
export const UPLOAD_BUDGET_MS = 90_000;
/** how long a published file found unreadable for good is refused without trying it again (review 2 Q6), and how many such
    files are remembered */
export const UNREADABLE_MS = 5 * 60_000;
const UNREADABLE_MAX = 512;
/** the first wait after runner.busy, doubled up to 8 s */
const BUSY_WAIT_MS = 500;

/** where the terminal's WebSocket is on the API */
export const TERMINAL_PATH = '/v1/workspaces/terminal';
/** where a desktop's streams are on the API: STREAM_PATH/<kind>?ticket=… */
export const STREAM_PATH = '/v1/workspaces/stream';

interface OpenInput {
  readonly activityId: string;
  /** the published pack the task comes from (both or neither) */
  readonly publisher?: string;
  readonly subject?: string;
  /** terminal or desktop: when given, the image must be of this kind (the default image of desktop is desktop) */
  readonly kind?: 'terminal' | 'desktop';
  readonly workspaceId?: string;
  readonly image?: string;
  readonly files?: readonly { readonly path: string; readonly text: string }[];
  readonly cwd?: string;
}

const closedWorkspace = (why: string): NoemaError =>
  new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', { params: { why } });

const noRunner = (): NoemaError =>
  new NoemaError('runner.unavailable', 'Workspaces run on our code server, which cannot be reached right now. Try again in a moment.', {
    params: { language: 'workspace' },
  });

/** a workspace the API will not open (review R7): never retryable, the device says why */
const notOpened = (rule: 'workspace.published' | 'workspace.desktops', reason: string, message: string): NoemaError =>
  new NoemaError('input.constraint', message, { params: { rule, reason } });

/** the tools whose tasks run in a workspace (TOOL_CATALOG: terminal@1, desktop@1, blender@1, wireshark@1), the kind of image
    each needs and the images it may name (none: any of its kind) */
const WORKSPACE_TOOLS: Readonly<Record<string, { readonly kind: 'terminal' | 'desktop'; readonly images?: readonly string[] }>> =
  Object.fromEntries(
    Object.entries(TOOL_CATALOG)
      .filter(([, t]) => t.workspace)
      .map(([id, t]) => [
        id,
        { kind: t.desktop ? ('desktop' as const) : ('terminal' as const), ...(t.images ? { images: t.images } : {}) },
      ]),
  );

/** a published task's workspace, with the pack it comes from (for its blobs) */
type PublishedWorkspace = PublishedToolTask['workspace'] & { readonly publisher: string; readonly subject: string };

export function handleWorkspaceOperations(bus: OperationBus, d: WorkspaceOpsDeps): void {
  const ownerKeyOf = d.ownerKey ?? ownerKey;
  const desktops: DesktopPolicy = d.desktops ?? 'published';
  /** the workspace a published pack's task names, null for a local pack's task (nothing named), or why it is refused */
  const publishedWorkspace = async (input: OpenInput): Promise<NoemaError | PublishedWorkspace | null> => {
    if (input.publisher === undefined && input.subject === undefined) return null;
    if (!input.publisher || !input.subject)
      return new NoemaError('input.invalid', 'publisher and subject name the pack together', { params: { path: '/subject' } });
    if (!d.published)
      return notOpened('workspace.published', 'no-source', 'this server cannot read published packs, so it cannot open this task');
    const found = await d.published.find({ publisher: input.publisher, subject: input.subject, activityId: input.activityId });
    if (!found.ok)
      return found.error.retryable
        ? found.error
        : notOpened('workspace.published', 'unreadable', `the published pack cannot be read: ${found.error.message}`);
    const tool = found.value && Object.hasOwn(WORKSPACE_TOOLS, found.value.tool) ? WORKSPACE_TOOLS[found.value.tool] : undefined;
    const w = found.value?.workspace;
    const image = w && Object.prototype.hasOwnProperty.call(WORKSPACE_IMAGES, w.image) ? WORKSPACE_IMAGES[w.image] : undefined;
    if (!tool || !w || !image || image.kind !== tool.kind || (tool.images && !tool.images.includes(w.image)))
      return notOpened('workspace.published', 'no-task', `no published workspace task ${input.activityId} in that pack`);
    // the reader checked them already; checked again against the image (its extensions, the sizes, no path twice)
    const blobsWhy = w.blobs ? workspaceBlobsProblem(image, w.blobs, w.files) : null;
    if (blobsWhy) return notOpened('workspace.published', 'unreadable', `the published task's files: ${blobsWhy}`);
    if (w.blobs && Object.keys(w.blobs).length > 0 && !d.toolFiles)
      return notOpened('workspace.published', 'no-source', 'this server cannot read published files, so it cannot open this task');
    return { ...w, publisher: input.publisher, subject: input.subject };
  };
  /** the published files found unreadable for good (not there, another hash), by <publisher>/<subject>/<sha256>, until when
      (review 2 Q6): a retry within UNREADABLE_MS is refused before a desktop is opened or a desktop open is spent */
  const unreadable = new Map<string, number>();
  const blobKey = (w: PublishedWorkspace, sha256: string): string => `${w.publisher}/${w.subject}/${sha256}`;
  const knownUnreadable = (w: PublishedWorkspace): string | null => {
    const now = d.now();
    for (const [path, b] of Object.entries(w.blobs ?? {})) {
      const until = unreadable.get(blobKey(w, b.sha256));
      if (until === undefined) continue;
      if (until > now) return path;
      unreadable.delete(blobKey(w, b.sha256));
    }
    return null;
  };
  const markUnreadable = (w: PublishedWorkspace, sha256: string): void => {
    if (unreadable.size >= UNREADABLE_MAX) {
      const first = unreadable.keys().next();
      if (!first.done) unreadable.delete(first.value);
    }
    unreadable.set(blobKey(w, sha256), d.now() + UNREADABLE_MS);
  };
  /** the reason a budget ran out (review P10): the open answers dependency.timeout, retryable */
  const overBudget = (): NoemaError =>
    new NoemaError('dependency.timeout', 'the starting files did not reach the desktop in time: try again', { retryable: true });
  /** each blob's bytes (after the open, for a desktop that still needs them: review P9), each read bounded by what is left of
      the budget `until` */
  const readBlobs = async (
    w: PublishedWorkspace,
    until: number,
  ): Promise<NoemaError | { readonly path: string; readonly sha256: string; readonly bytes: Uint8Array }[]> => {
    const out: { path: string; sha256: string; bytes: Uint8Array }[] = [];
    for (const [path, b] of Object.entries(w.blobs ?? {})) {
      if (!d.toolFiles) return notOpened('workspace.published', 'no-source', 'this server cannot read published files');
      const left = until - d.now();
      if (left <= 0) return overBudget();
      const r = await d.toolFiles.get(
        { publisher: w.publisher, subject: w.subject, sha256: b.sha256, bytes: b.bytes },
        { timeoutMs: left },
      );
      if (!r.ok) {
        if (r.error.retryable) return r.error;
        markUnreadable(w, b.sha256);
        return notOpened('workspace.published', 'unreadable', `the published file ${path} cannot be read: ${r.error.message}`);
      }
      out.push({ path, sha256: b.sha256, bytes: r.value });
    }
    return out;
  };
  /** the files into a desktop, one by one, each bounded by what is left of the budget `until` (review P10); runner.busy is
      tried again within it. A file the runner has already (a reused desktop whose uploads were cut: review P8) is answered
      ok by the runner */
  const uploadAll = async (
    runner: WorkspaceRunner,
    id: string,
    owner: string,
    files: readonly { readonly path: string; readonly sha256: string; readonly bytes: Uint8Array }[],
    until: number,
  ): Promise<NoemaError | null> => {
    for (const f of files) {
      let wait = BUSY_WAIT_MS;
      for (;;) {
        const left = until - d.now();
        if (left <= 0) return overBudget();
        const r = await runner.upload(id, owner, f, { timeoutMs: left });
        if (r.ok) break;
        if (r.error.code !== 'runner.busy' || !d.sleep || d.now() + wait > until) return r.error;
        await d.sleep(wait);
        wait = Math.min(wait * 2, 8_000);
      }
    }
    return null;
  };
  const limited = async (limiter: RateLimiter | undefined, key: string): Promise<NoemaError | null> => {
    if (!limiter) return null;
    const r = await limiter.take(key);
    return r.allowed
      ? null
      : new NoemaError('rate.limited', `too many workspace calls: try again in ${String(r.resetSec)} s`, {
          retryable: true,
          params: { retryAfterMs: r.resetSec * 1000 },
        });
  };
  /** is there room for one more in the person's bucket, without taking it (cost 0: review 2 S10) */
  const roomIn = async (limiter: RateLimiter | undefined, key: string): Promise<NoemaError | null> => {
    if (!limiter) return null;
    const r = await limiter.take(key, 0);
    return r.allowed && r.remaining >= 1
      ? null
      : new NoemaError('rate.limited', `too many workspace calls: try again in ${String(r.resetSec)} s`, {
          retryable: true,
          params: { retryAfterMs: r.resetSec * 1000 },
        });
  };
  const event = (person: string, type: string, data: Readonly<Record<string, unknown>>, correlationId?: string): CloudEvent => ({
    specversion: '1.0',
    id: d.newId(),
    source: '/noema/code',
    type,
    subject: person,
    time: new Date(d.now()).toISOString(),
    datacontenttype: 'application/json',
    ...(correlationId ? { correlationid: correlationId } : {}),
    data,
  });

  /** the streams this API can serve: selkies needs a TURN server */
  const servable = (): readonly StreamKind[] => (d.turn ? ['selkies', 'kasmvnc'] : ['kasmvnc']);
  const ticketFor = (owner: string, state: WorkspaceState, purpose: StreamKind) => {
    const t = d.tickets?.issue({ owner, workspace: state.id, purpose });
    return t
      ? { path: `${STREAM_PATH}/${purpose}?ticket=${encodeURIComponent(t.ticket)}`, ticket: t.ticket, expiresAt: t.expiresAt }
      : null;
  };

  bus.handle('code.open_workspace', async (asked: OpenInput, ctx) => {
    const person = ctx.principal.id;
    // review R7: a published pack's task opens what its pack names, never what the device sends (a reconnect opens nothing)
    const task = asked.workspaceId ? null : await publishedWorkspace(asked);
    if (task instanceof NoemaError) return err(task);
    const input: OpenInput = task
      ? {
          activityId: asked.activityId,
          ...(asked.kind ? { kind: asked.kind } : {}),
          image: task.image,
          files: Object.entries(task.files ?? {}).map(([path, text]) => ({ path, text })),
          ...(task.cwd !== undefined ? { cwd: task.cwd } : {}),
        }
      : asked;
    // phase 5: the published files are read after the cheap checks and the open, and only for a desktop that needs them
    const blobCount = task?.blobs ? Object.keys(task.blobs).length : 0;
    const imageId = input.image ?? (input.kind === 'desktop' ? 'desktop' : 'workspace');
    const image = Object.prototype.hasOwnProperty.call(WORKSPACE_IMAGES, imageId) ? WORKSPACE_IMAGES[imageId] : undefined;
    if (image && input.kind && image.kind !== input.kind)
      return err(new NoemaError('input.invalid', `the image ${imageId} is not a ${input.kind}'s`, { params: { path: '/image' } }));
    const desktop = image?.kind === 'desktop';
    const files: Record<string, string> = {};
    for (const [i, f] of (input.files ?? []).entries()) {
      if (Object.hasOwn(files, f.path))
        return err(new NoemaError('input.invalid', `the file ${f.path} is there twice`, { params: { path: `/files/${String(i)}/path` } }));
      files[f.path] = f.text;
    }
    const why = workspaceFilesProblem(files, input.cwd);
    if (why) return err(new NoemaError('input.invalid', why, { params: { path: '/files' } }));
    // a desktop (2 CPUs, 2 GB, a shell): only for a published task by default, never when the deployment has them off
    if (desktop && !input.workspaceId) {
      if (desktops === 'off') return err(notOpened('workspace.desktops', 'off', 'this server opens no desktops'));
      if (desktops === 'published' && !task)
        return err(notOpened('workspace.desktops', 'local', 'a desktop opens only for a task of a published course here'));
    }
    if (!d.runner || !d.tickets) return err(noRunner());
    // a starting file found unreadable a moment ago: refused before any desktop opens or any open is spent (review 2 Q6)
    const bad = task && blobCount > 0 && !input.workspaceId ? knownUnreadable(task) : null;
    if (bad) return err(notOpened('workspace.published', 'unreadable', `the published file ${bad} cannot be read`));
    const owner = ownerKeyOf(person);
    let reused = false;
    let state: WorkspaceState;
    if (input.workspaceId) {
      // Reconnect: this workspace only, and only while it is the person's and open (else workspace.closed)
      const st = await d.runner.state(input.workspaceId, owner);
      if (!st.ok) return st;
      if (st.value.status === 'closed' || st.value.activity !== input.activityId)
        return err(
          new NoemaError('workspace.closed', 'This workspace has closed and its files are gone. Start a new one.', {
            params: { why: st.value.end ?? 'closed' },
          }),
        );
      state = st.value;
      reused = true;
    } else {
      // review 2 S10: every bucket is looked at before any is taken (a refused desktop costs none of the 10 opens; a
      // learner past their tickets hears it before a workspace is opened for nothing), then the opens are taken; the
      // ticket is taken once one is issued (review R18)
      const noRoom =
        (desktop ? await roomIn(d.desktopLimiter, `workspace_desktop:${person}`) : null) ??
        (desktop ? null : await roomIn(d.ticketLimiter, `workspace_ticket:${person}`));
      if (noRoom) return err(noRoom);
      const overOpen =
        (await limited(d.openLimiter, `workspace_open:${person}`)) ??
        (desktop ? await limited(d.desktopLimiter, `workspace_desktop:${person}`) : null);
      if (overOpen) return err(overOpen);
      const before = d.now();
      const r = await d.runner.open({
        owner,
        activity: input.activityId,
        image: imageId,
        ...(input.files ? { files } : {}),
        ...(input.cwd !== undefined ? { cwd: input.cwd } : {}),
        ...(desktop ? { streams: servable() } : {}),
        ...(desktop && task?.open !== undefined ? { open: task.open } : {}),
        ...(desktop && blobCount > 0 ? { uploads: blobCount } : {}),
      });
      if (!r.ok) return r;
      state = r.value;
      reused = state.startedAt < before;
      // a new desktop gets its files; a reused one only when its uploads were cut (the API stopped between the open and the
      // last upload: review P8) or are still going (a second open while the first uploads), and the runner skips what it has
      if (task && blobCount > 0 && (!reused || (state.uploadsPending ?? 0) > 0)) {
        const until = d.now() + UPLOAD_BUDGET_MS;
        const blobs = await readBlobs(task, until);
        const failed = blobs instanceof NoemaError ? blobs : await uploadAll(d.runner, state.id, owner, blobs, until);
        if (failed) {
          // a desktop without its files is never handed out: it is closed, and the open may be tried again
          await d.runner.close(state.id, owner);
          return err(failed);
        }
      }
    }
    const ev = event(
      person,
      'noema.code.WorkspaceOpened.v1',
      { workspaceId: state.id, activityId: input.activityId, image: state.image, reused },
      ctx.correlationId,
    );
    await d.transact(person, tx => tx.outbox.append([ev]));
    if (state.kind === 'desktop') {
      // a desktop: its streams, each opened with a ticket of its own (code.stream_ticket)
      const streams = (state.streams ?? ['kasmvnc']).filter(k => servable().includes(k));
      return ok({ data: { workspace: state, workspaceId: state.id, reused, streams }, events: [ev.id] });
    }
    // a ticket counts when one is issued, not for an open the runner refused (review R18)
    const overTicket = await limited(d.ticketLimiter, `workspace_ticket:${person}`);
    if (overTicket) return err(overTicket);
    const t = d.tickets.issue({ owner, workspace: state.id });
    return ok({
      data: {
        workspace: state,
        workspaceId: state.id,
        reused,
        ticket: t.ticket,
        path: `${TERMINAL_PATH}?ticket=${encodeURIComponent(t.ticket)}`,
        expiresAt: t.expiresAt,
      },
      events: [ev.id],
    });
  });

  bus.handle('code.stream_ticket', async (input: { readonly workspaceId: string; readonly purpose: StreamKind }, ctx) => {
    const person = ctx.principal.id;
    if (!d.runner || !d.tickets) return err(noRunner());
    const over = await limited(d.ticketLimiter, `workspace_ticket:${person}`);
    if (over) return err(over);
    const owner = ownerKeyOf(person);
    const st = await d.runner.state(input.workspaceId, owner);
    if (!st.ok) return st;
    const offered = (st.value.streams ?? []).filter(k => servable().includes(k));
    if (st.value.status === 'closed') return err(closedWorkspace(st.value.end ?? 'closed'));
    if (st.value.kind !== 'desktop' || !offered.includes(input.purpose))
      return err(
        new NoemaError('input.invalid', `this workspace serves no ${input.purpose} stream (${offered.join(', ') || 'none'})`, {
          params: { path: '/purpose' },
        }),
      );
    const t = ticketFor(owner, st.value, input.purpose);
    if (!t) return err(noRunner());
    const ev = event(person, 'noema.code.StreamTicketIssued.v1', { workspaceId: st.value.id, purpose: input.purpose }, ctx.correlationId);
    await d.transact(person, tx => tx.outbox.append([ev]));
    return ok({ data: { ...t, purpose: input.purpose, workspaceId: st.value.id }, events: [ev.id] });
  });

  bus.handle('code.stream_ice', async (input: { readonly workspaceId: string }, ctx) => {
    const person = ctx.principal.id;
    const over = await limited(d.ticketLimiter, `workspace_ticket:${person}`);
    if (over) return err(over);
    const now = d.now();
    // no TURN server: no ICE server either (and no desktop offers selkies)
    let ice: { readonly iceServers: readonly unknown[]; readonly iceTransportPolicy: 'relay' | 'all'; readonly expiresAt: number } = {
      iceServers: [],
      iceTransportPolicy: 'all',
      expiresAt: now,
    };
    if (d.turn) {
      // review R8: credentials only for the person's own open desktop that offers selkies, and (R4) good while it is open:
      // its closesAt and a margin, so the username is the same on every call for that desktop (coturn's user-quota then
      // counts per person) and coturn's Refresh and CreatePermission keep passing; the label is no person's id
      if (!d.runner) return err(noRunner());
      const owner = ownerKeyOf(person);
      const st = await d.runner.state(input.workspaceId, owner);
      if (!st.ok) return st;
      if (st.value.status === 'closed') return err(closedWorkspace(st.value.end ?? 'closed'));
      if (st.value.kind !== 'desktop' || !(st.value.streams ?? []).includes('selkies'))
        return err(new NoemaError('input.invalid', 'this workspace serves no selkies stream', { params: { path: '/workspaceId' } }));
      const until = Math.min(st.value.closesAt + DESKTOP_LIM.iceMarginMs, now + DESKTOP_LIM.iceMaxMs);
      ice = d.turn.mint(`b${owner.slice(0, 16)}`, until);
    }
    const ev = event(person, 'noema.code.TurnCredentialsIssued.v1', { expiresAt: ice.expiresAt }, ctx.correlationId);
    await d.transact(person, tx => tx.outbox.append([ev]));
    return ok({
      data: { iceServers: ice.iceServers, iceTransportPolicy: ice.iceTransportPolicy, expiresAt: ice.expiresAt },
      events: [ev.id],
    });
  });

  bus.handle('code.stream_test', async (input: { readonly purpose: StreamKind }, ctx) => {
    const person = ctx.principal.id;
    if (!d.runner || !d.tickets) return err(noRunner());
    if (!servable().includes(input.purpose))
      return err(
        new NoemaError('input.invalid', `this server serves no ${input.purpose} stream (${servable().join(', ')})`, {
          params: { path: '/purpose' },
        }),
      );
    if (desktops === 'off') return err(notOpened('workspace.desktops', 'off', 'this server opens no desktops'));
    // a test counts as a desktop and as a ticket, and in a bucket of new workspaces of its own (review R11: tests do not
    // use up the 10 opens in 10 minutes of the learner's tasks)
    const over =
      (await roomIn(d.desktopLimiter, `workspace_desktop:${person}`)) ??
      (await roomIn(d.ticketLimiter, `workspace_ticket:${person}`)) ??
      (await limited(d.openLimiter, `workspace_test:${person}`)) ??
      (await limited(d.desktopLimiter, `workspace_desktop:${person}`)) ??
      (await limited(d.ticketLimiter, `workspace_ticket:${person}`));
    if (over) return err(over);
    const owner = ownerKeyOf(person);
    const before = d.now();
    const r = await d.runner.open({
      owner,
      activity: STREAM_TEST_ACTIVITY,
      image: 'desktop',
      streams: servable(),
      capMs: DESKTOP_LIM.testMs,
    });
    if (!r.ok) return r;
    if (!(r.value.streams ?? []).includes(input.purpose))
      return err(new NoemaError('input.invalid', `the test desktop serves no ${input.purpose} stream`, { params: { path: '/purpose' } }));
    const t = ticketFor(owner, r.value, input.purpose);
    if (!t) return err(noRunner());
    const opened = event(
      person,
      'noema.code.WorkspaceOpened.v1',
      { workspaceId: r.value.id, activityId: STREAM_TEST_ACTIVITY, image: r.value.image, reused: r.value.startedAt < before },
      ctx.correlationId,
    );
    const issued = event(
      person,
      'noema.code.StreamTicketIssued.v1',
      { workspaceId: r.value.id, purpose: input.purpose },
      ctx.correlationId,
    );
    await d.transact(person, tx => tx.outbox.append([opened, issued]));
    return ok({
      data: { ...t, purpose: input.purpose, workspaceId: r.value.id, streams: r.value.streams ?? [] },
      events: [opened.id, issued.id],
    });
  });

  bus.handle('code.close_workspace', async (input: { readonly workspaceId: string }, ctx) => {
    const person = ctx.principal.id;
    if (!d.runner) return err(noRunner());
    const r = await d.runner.close(input.workspaceId, ownerKeyOf(person));
    if (!r.ok) return r;
    const ev = event(person, 'noema.code.WorkspaceClosed.v1', { workspaceId: input.workspaceId }, ctx.correlationId);
    await d.transact(person, tx => tx.outbox.append([ev]));
    return ok({ data: { closed: true }, events: [ev.id] });
  });
}
