/* noema-academy — 👥 the rows of shared curricula as the app reads them (noema_curricula_shared, its members): shared by
   share.ts (what runs at start) and share-owner.ts (the owner's and the invitations' operations, lazy in the app). */
import type { JsonObject } from '../../../ports/roadmap-world.ts';
import type { Roadmap, SharedFile } from '../domain/model.ts';
import { TABLES as T, type MapRecord } from '../domain/share.ts';

export const enc = encodeURIComponent;
export const one = (cid: string, nid: string): string => `${T.steps}?curriculum=eq.${enc(cid)}&node_id=eq.${enc(nid)}`; // i18n-ignore (REST queries)
export const rowsOf = <R>(v: unknown): R[] => (Array.isArray(v) ? (v as R[]) : []);

/** c.shared of a shared Roadmap (docs/CURRICULUM.md §8). */
export interface Shared {
  id?: string;
  role?: string;
  owner?: string | null;
  ownerName?: string;
  public?: boolean;
  version?: number;
  seen?: number;
  at?: string | null;
  hash?: string;
  files?: Record<string, SharedFile>;
  declined?: Record<string, string>;
  incoming?: { version?: number; at?: string; count: number; lines: string[] } | null;
  ended?: boolean;
  [k: string]: unknown;
}
/** A row of noema_curricula_shared. */
export interface SharedRow {
  id?: string;
  owner?: string;
  owner_name?: string | null;
  title?: string;
  description?: string | null;
  language?: string | null;
  public?: boolean;
  record?: MapRecord;
  version?: number;
  updated_at?: string;
  published_at?: string;
  meta?: JsonObject & { files?: Record<string, SharedFile> };
  prepared?: number;
}
export interface MemberRow {
  curriculum: string;
  email?: string;
  status?: string;
  message?: string | null;
  [k: string]: unknown;
}
export const sharedOf = (c: Roadmap | null | undefined): Shared | null => (c?.shared ? c.shared : null);
export const asRec = (c: Roadmap): MapRecord => c;
export const asRoadmap = (r: MapRecord): Roadmap => r as unknown as Roadmap;
