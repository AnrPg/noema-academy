/**
 * What the learner's device does for the area "assign" (docs/adr/036, 038, 041):
 *
 *   HandInOutbox   the hand-ins not sent yet, kept on this device per account (localStorage noema-inst:outbox:<person>),
 *                  each with its own key (clientKey, also the Idempotency-Key) and the time the learner pressed "hand in"
 *                  (deviceAt): sent again with the same key when back online, so it counts once; the server answers a
 *                  hand-in it already has as the first time
 *   tusUpload      a part sent straight to the file store (resumable TUS, the token in x-signature, chunks of chunkSize),
 *                  resumed from where it stopped (the upload's address kept per part)
 *   ASSIGN_DEVICE  the seam the screens use (storage, online, upload, the learning log): a test replaces its members
 */
import type { NoemaOpsClient, AssignUploadPartOutput } from '../../../contracts/generated/ops-sdk.ts';
import { unreachable } from './inst-kit.ts';

export interface HandIn {
  readonly tenantId: string;
  readonly assignmentId: string;
  readonly title: string;
  readonly clientKey: string;
  readonly deviceAt: string;
  readonly text: string;
  readonly partIds: readonly string[];
  /** the server's error code once it refused it (kept for the learner to see and discard) */
  readonly refused?: string;
}

/** the learning log's event of a grade (assign.get_feedback logEvent, ADR 041) */
export interface GradeEvent {
  readonly type: 'tutor.exercise_graded';
  readonly id: string;
  readonly subject: string;
  readonly item: string;
  readonly data: { readonly ok: boolean; readonly score: number };
  /** the learner's day of the grading (YYYY-MM-DD, the device's time zone): the log counts it on that day */
  readonly day?: string;
}

type Upload = AssignUploadPartOutput['upload'];
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface AssignDevice {
  store: () => Store | null;
  online: () => boolean;
  upload: (file: Blob, u: Upload, partId: string, progress: (sent: number) => void) => Promise<void>;
  /** appends to the learner's own log once (by the event's id); false: no log open on this device */
  log: (e: GradeEvent) => Promise<boolean>;
}

interface LogWindow {
  NoemaCore?: { learning?: { recordOnce?: (drafts: readonly unknown[]) => Promise<unknown> } };
}

export const ASSIGN_DEVICE: AssignDevice = {
  store: () => {
    try {
      return globalThis.localStorage;
    } catch {
      return null; // storage switched off: nothing is kept
    }
  },
  online: () => globalThis.navigator.onLine,
  upload: (file, u, partId, progress) => tusUpload(file, u, partId, progress, ASSIGN_DEVICE.store()),
  log: async e => {
    const L = (globalThis as LogWindow).NoemaCore?.learning;
    if (!L?.recordOnce) return false;
    await L.recordOnce([{ type: e.type, id: e.id, subject: e.subject, item: e.item, data: e.data, ...(e.day ? { day: e.day } : {}) }]);
    return true;
  },
};

const OUTBOX = 'noema-inst:outbox:';

export class HandInOutbox {
  #store: Store | null;
  #key: string;

  constructor(store: Store | null, person: string) {
    this.#store = store;
    this.#key = OUTBOX + person;
  }

  list(): HandIn[] {
    try {
      const v: unknown = JSON.parse(this.#store?.getItem(this.#key) ?? '[]');
      return Array.isArray(v) ? (v as HandIn[]) : [];
    } catch {
      return []; // a damaged copy: nothing to send
    }
  }

  #save(list: readonly HandIn[]): void {
    if (list.length) this.#store?.setItem(this.#key, JSON.stringify(list));
    else this.#store?.removeItem(this.#key);
  }

  of(assignmentId: string): HandIn | undefined {
    return this.list().find(h => h.assignmentId === assignmentId);
  }

  put(h: HandIn): void {
    this.#save([...this.list().filter(x => x.clientKey !== h.clientKey), h]);
  }

  drop(clientKey: string): void {
    this.#save(this.list().filter(x => x.clientKey !== clientKey));
  }

  /** sends one hand-in with its key: sent → dropped; no answer → kept; refused → kept with the code */
  async send(ops: NoemaOpsClient, h: HandIn): Promise<'sent' | 'waiting' | 'refused'> {
    try {
      await ops.assignSubmit(
        {
          tenantId: h.tenantId,
          assignmentId: h.assignmentId,
          clientKey: h.clientKey,
          deviceAt: h.deviceAt,
          text: h.text,
          ...(h.partIds.length ? { partIds: [...h.partIds] } : {}),
        },
        { idempotencyKey: h.clientKey },
      );
      this.drop(h.clientKey);
      return 'sent';
    } catch (e) {
      if (unreachable(e)) return 'waiting';
      const c = (e as { code?: unknown }).code;
      this.put({ ...h, refused: typeof c === 'string' ? c : 'other' });
      return 'refused';
    }
  }

  /** sends every waiting hand-in of this tenant (not those refused); → how many were sent */
  async flush(ops: NoemaOpsClient, tenantId: string): Promise<number> {
    let sent = 0;
    for (const h of this.list().filter(x => x.tenantId === tenantId && !x.refused)) {
      const r = await this.send(ops, h);
      if (r === 'sent') sent++;
      if (r === 'waiting') break;
    }
    return sent;
  }
}

/** a key the server takes (^[A-Za-z0-9_-]{8,64}$), new for each hand-in */
export const newClientKey = (): string => 'h' + crypto.randomUUID().replace(/-/g, '');

const b64 = (s: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

/** a resumable (TUS 1.0.0) upload to Supabase Storage with the signed token; resumes where the store says it stopped */
export async function tusUpload(
  file: Blob,
  u: Upload,
  partId: string,
  progress: (sent: number) => void,
  store: Store | null,
): Promise<void> {
  const keep = 'noema-inst:tus:' + partId;
  const head = { 'tus-resumable': '1.0.0', 'x-signature': u.token };
  let at = store?.getItem(keep) ?? null;
  let offset = 0;
  if (at) {
    const r = await fetch(at, { method: 'HEAD', headers: head });
    if (r.ok) offset = Number(r.headers.get('upload-offset') ?? 0);
    else at = null;
  }
  if (!at) {
    const meta = { bucketName: u.bucket, objectName: u.path, contentType: file.type || 'application/octet-stream' };
    const r = await fetch(u.endpoint, {
      method: 'POST',
      headers: {
        ...head,
        'upload-length': String(file.size),
        'upload-metadata': Object.entries(meta)
          .map(([k, v]) => `${k} ${b64(v)}`)
          .join(','),
      },
    });
    const loc = r.headers.get('location');
    if (!r.ok || !loc) throw Object.assign(new Error('upload'), { code: 'dependency.unavailable' });
    at = new URL(loc, u.endpoint).href;
    store?.setItem(keep, at);
  }
  progress(offset);
  while (offset < file.size) {
    const chunk = file.slice(offset, offset + u.chunkSize);
    const r = await fetch(at, {
      method: 'PATCH',
      headers: { ...head, 'upload-offset': String(offset), 'content-type': 'application/offset+octet-stream' },
      body: chunk,
    });
    if (!r.ok) throw Object.assign(new Error('upload'), { code: 'dependency.unavailable' });
    offset = Number(r.headers.get('upload-offset') ?? offset + chunk.size);
    progress(offset);
  }
  store?.removeItem(keep);
}
