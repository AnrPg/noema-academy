/**
 * The pedagogy catalogue in the fake server (docs/adr/055, src/composition/inst-fake.ts): the release shipped in
 * library/pedagogy/ imported as the platform operator does it (pedagogy.import_release with a service token), so the
 * catalogue's screens (src/features/pedagogy/ui) and every screen that reads the catalogue show the real 1.0.0. Importing
 * the same release twice changes nothing (ADR 055), so any test may call it, in any order. Node only (it reads a file).
 */
import { readFileSync } from 'node:fs';
import type { PedagogyImportReleaseInput } from '../contracts/generated/ops-sdk.ts';
import type { FakeInstitutions } from './inst-fake.ts';

/** the release the fake imports */
export const DEMO_RELEASE = '1.0.0';
const FILE = new URL(`../../library/pedagogy/${DEMO_RELEASE}.json`, import.meta.url);

let release: PedagogyImportReleaseInput['release'] | null = null;

/** imports library/pedagogy/1.0.0.json into the fake (idempotent) → its version */
export async function seedPedagogyCatalog(fake: FakeInstitutions): Promise<string> {
  release ??= JSON.parse(readFileSync(FILE, 'utf8')) as PedagogyImportReleaseInput['release'];
  const r = await fake.client('pedagogy-operator', true).pedagogyImportRelease({ release });
  return r.version;
}
