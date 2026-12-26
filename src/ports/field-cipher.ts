/**
 * FieldCipher port (plan S1-ENR, docs/adr/082 "Field encryption"): seals the sensitive parts of a student record
 * (details, accommodations, the individual plan, guardians' contacts, applications, the reasons of enrolment changes)
 * before they are stored, and opens them after the application has decided who may read them. The database keeps only
 * the sealed text: a copy of the database, a backup or a reader of a table sees no names, no needs, no reasons.
 *
 * `context` is bound into the seal (authenticated data: tenant, person, part), so a sealed value moved to another row or
 * part does not open. Node: src/adapters/crypto/aes-gcm-cipher.ts (AES-256-GCM, a key ring with a current key, older keys
 * still open what they sealed).
 */
export interface FieldCipher {
  seal(plain: string, context: string): Promise<string>;
  /** Throws when the value was not sealed by a key of the ring or for this context. */
  open(sealed: string, context: string): Promise<string>;
  /** the id of the key new seals use */
  readonly keyId: string;
}
