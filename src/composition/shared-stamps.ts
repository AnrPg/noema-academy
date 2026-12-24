/**
 * The stamps of the tables of shared modules (P4 review 2 S3): build/app.js shares its modules with build/ui.js and the lazy
 * pieces (app-shared.ts), build/ui.js its Lit and kit (ui-shared.ts), build/inst.js its frame (inst-shared.ts). The build
 * (tools/esbuild.mjs sharedStamps) hashes each table's keys and modules and defines the stamps into every script; the owner
 * of a table puts it on globalThis[global] and its stamp on globalThis[global + 'Stamp'], and a piece built on the table
 * refuses to run (`piece.stale`) beside an owner of another stamp — a cached older app.js under a newer piece, after a deploy
 * while the tab was open — as build/workshop.js refuses another build's runtimes.js (ADR 056).
 */
declare const __NOEMA_SHARED_STAMPS__: Readonly<Record<string, string>> | undefined;

const STAMPS: Readonly<Record<string, string>> = typeof __NOEMA_SHARED_STAMPS__ === 'object' ? __NOEMA_SHARED_STAMPS__ : {};

/** This build's stamp of the table on globalThis[global] ('' outside a build: the unit tests). */
export const sharedStamp = (global: string): string => STAMPS[global] ?? '';

/** Puts a table and this build's stamp of it on `page`, once (the first owner on the page keeps its own). */
export function shareTable(global: string, table: object, page: object = globalThis): void {
  if (!(global in page)) Object.defineProperty(page, global, { value: table, enumerable: false });
  if (!(global + 'Stamp' in page)) Object.defineProperty(page, global + 'Stamp', { value: sharedStamp(global), enumerable: false });
}
