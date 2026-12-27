/**
 * The documents of a credential (plan C1-CRED, docs/adr/104), pure: the same facts always give the same document.
 *
 *  · The Open Badges 3.0 OpenBadgeCredential (1EdTech OB 3.0, a W3C Verifiable Credentials Data Model 2.0 credential)
 *    before it is secured, with its BitstringStatusListEntry (W3C Bitstring Status List v1.0).
 *  · Securing it: the Data Integrity proof of the cryptosuite eddsa-jcs-2022 (W3C Data Integrity EdDSA Cryptosuites
 *    v1.0: SHA-256 of the JCS of the proof configuration, then of the document; the Ed25519 signature of the 64 bytes,
 *    base58-btc), and the VC-JWT of OB 3.0 §8.2 (VC-JOSE-COSE: the credential is the JWT's payload, with iss, jti,
 *    nbf, sub and exp as OB 3.0 asks; JOSE header alg EdDSA, kid the verification method's URL, typ JWT).
 *  · The status list credential (BitstringStatusListCredential): the bits of the revoked indexes, left-most first.
 *  · The mapping to the European Learning Model 3 (EDC generic profile): a EuropeanDigitalCredential document an EDC
 *    issuer can seal; this app does not seal it.
 */
import { sha256Hex } from '../../../../kernel/bytes.ts';
import { CRED_PATHS, CRED_LIMITS as CL, OB_CONTEXT, OB_SCHEMA, VC_CONTEXT, type Achievement } from '../../../../contracts/credentials.ts';
import { b64urlJson, base58btc, concat, hexToBytes, jcs } from './encoding.ts';

export type Json = Readonly<Record<string, unknown>>;

const iso = (t: number): string => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** The issuer's id: its profile, which is also the controlled-identifier document holding its keys. */
export const issuerUrl = (apiBase: string, tenantId: string): string => `${apiBase.replace(/\/+$/, '')}${CRED_PATHS.issuers}/${tenantId}`;
export const statusListUrl = (apiBase: string, tenantId: string, list: number): string =>
  `${apiBase.replace(/\/+$/, '')}${CRED_PATHS.status}/${tenantId}/${String(list)}`;
/** a verification method of the issuer: its key id after the fragment mark */
export const methodId = (issuer: string, kid: string): string => `${issuer}#${kid}`;

/** A urn:uuid (RFC 9562 version 8, name-based on SHA-256) for a name: the same name always gives the same id. */
export function urnUuid(name: string): string {
  const h = sha256Hex(`noema-credential:${name}`).slice(0, 32).split('');
  h[12] = '8';
  h[16] = ((Number.parseInt(h[16] ?? '0', 16) & 0x3) | 0x8).toString(16);
  const x = h.join('');
  return `urn:uuid:${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

export interface CredentialFacts {
  /** the credential's own id (cr_…); the document's id is a urn:uuid made from it (or from the copy's own name) */
  readonly id: string;
  readonly copyOf?: string;
  readonly issuer: { readonly id: string; readonly name: string };
  /** the holder: a key (did:…) for a wallet's copy; otherwise a urn:uuid made from the credential's id */
  readonly holderId: string | null;
  readonly holderName: string;
  readonly achievement: Achievement;
  readonly achievementId: string;
  readonly language: string;
  readonly validFrom: number;
  readonly validUntil: number | null;
  readonly status: { readonly listUrl: string; readonly index: number };
}

/** The OpenBadgeCredential before it is secured. */
export function openBadge(f: CredentialFacts): Json {
  const a = f.achievement;
  const achievement: Record<string, unknown> = {
    id: f.achievementId,
    type: ['Achievement'],
    name: a.name,
    description: a.description || a.name,
    criteria: { narrative: a.criteria || a.description || a.name },
    achievementType: a.type,
    inLanguage: f.language,
    creator: { id: f.issuer.id, type: ['Profile'], name: f.issuer.name },
  };
  if (a.ects !== null) {
    achievement['creditsAvailable'] = a.ects;
  }
  if (a.outcomes.length)
    achievement['alignment'] = a.outcomes.map(o => ({
      type: ['Alignment'],
      targetName: o.text,
      targetUrl: `${f.issuer.id}/outcomes/${o.id}`,
      ...(o.code ? { targetCode: o.code } : {}),
      targetType: 'ceterms:Competency',
    }));
  const vc: Record<string, unknown> = {
    '@context': [VC_CONTEXT, OB_CONTEXT],
    id: urnUuid(f.copyOf ? `${f.id}:${f.copyOf}` : f.id),
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    name: a.name,
    issuer: { id: f.issuer.id, type: ['Profile'], name: f.issuer.name },
    validFrom: iso(f.validFrom),
    credentialSubject: {
      id: f.holderId ?? urnUuid(`${f.id}:subject`),
      type: ['AchievementSubject'],
      identifier: [{ type: 'IdentityObject', identityHash: f.holderName, identityType: 'name', hashed: false }],
      achievement,
    },
    credentialSchema: [{ id: OB_SCHEMA, type: '1EdTechJsonSchemaValidator2019' }],
    credentialStatus: {
      id: `${f.status.listUrl}#${String(f.status.index)}`,
      type: 'BitstringStatusListEntry',
      statusPurpose: 'revocation',
      statusListIndex: String(f.status.index),
      statusListCredential: f.status.listUrl,
    },
  };
  if (f.validUntil !== null) vc['validUntil'] = iso(f.validUntil);
  return vc;
}

/* ── Data Integrity: eddsa-jcs-2022 ──────────────────────────────────────────────────────────────────────────────── */

export interface ProofOptions {
  readonly verificationMethod: string;
  readonly created: number;
  readonly proofPurpose?: string;
}

/** The proof configuration (the proof without its value), with the document's @context as the suite asks. */
export function proofConfig(doc: Json, o: ProofOptions): Json {
  return {
    type: 'DataIntegrityProof',
    cryptosuite: 'eddsa-jcs-2022',
    created: iso(o.created),
    verificationMethod: o.verificationMethod,
    proofPurpose: o.proofPurpose ?? 'assertionMethod',
    ...(doc['@context'] !== undefined ? { '@context': doc['@context'] } : {}),
  };
}

/** The 64 bytes Ed25519 signs: SHA-256 of the canonical proof configuration, then of the canonical document. */
export function hashData(doc: Json, config: Json): Uint8Array {
  return concat(hexToBytes(sha256Hex(jcs(config))), hexToBytes(sha256Hex(jcs(doc))));
}

/** The document with its proof (`signature`: the 64 bytes of the Ed25519 signature over hashData). */
export function withProof(doc: Json, config: Json, signature: Uint8Array): Json {
  return { ...doc, proof: { ...config, proofValue: `z${base58btc(signature)}` } };
}

/* ── VC-JWT (OB 3.0 §8.2) ────────────────────────────────────────────────────────────────────────────────────────── */

const seconds = (s: unknown): number | undefined => (typeof s === 'string' ? Math.floor(Date.parse(s) / 1000) : undefined);

/** The JOSE header and the payload of a credential's VC-JWT; the signing input is `header.payload`. */
export function jwtParts(vc: Json, kidUrl: string): { header: Json; payload: Json; signingInput: string } {
  const issuer = vc['issuer'];
  const subject = vc['credentialSubject'] as { id?: string } | undefined;
  const header = { alg: 'EdDSA', kid: kidUrl, typ: 'JWT' };
  const payload: Record<string, unknown> = {
    ...vc,
    iss: typeof issuer === 'string' ? issuer : (issuer as { id: string }).id,
    jti: vc['id'],
    nbf: seconds(vc['validFrom']),
    ...(subject?.id ? { sub: subject.id } : {}),
  };
  const exp = seconds(vc['validUntil']);
  if (exp !== undefined) payload['exp'] = exp;
  return { header, payload, signingInput: `${b64urlJson(header)}.${b64urlJson(payload)}` };
}

/* ── the status list ─────────────────────────────────────────────────────────────────────────────────────────────── */

/** The status list's bits (index 0 the left-most bit of the first byte) with these indexes set. */
export function statusBits(indexes: readonly number[], size: number = CL.statusListSize): Uint8Array {
  const bytes = new Uint8Array(Math.ceil(size / 8));
  for (const i of indexes) if (Number.isInteger(i) && i >= 0 && i < size) bytes[i >> 3] = (bytes[i >> 3] ?? 0) | (0x80 >> (i & 7));
  return bytes;
}

/** The BitstringStatusListCredential before it is secured (`encodedList`: Multibase base64url of the GZIP of the bits). */
export function statusListCredential(f: {
  readonly url: string;
  readonly issuer: { readonly id: string; readonly name: string };
  readonly encodedList: string;
  readonly validFrom: number;
}): Json {
  return {
    '@context': [VC_CONTEXT],
    id: f.url,
    type: ['VerifiableCredential', 'BitstringStatusListCredential'],
    issuer: { id: f.issuer.id, name: f.issuer.name },
    validFrom: iso(f.validFrom),
    validUntil: iso(f.validFrom + CL.revocationVisibleMs),
    credentialSubject: {
      id: `${f.url}#list`,
      type: 'BitstringStatusList',
      statusPurpose: 'revocation',
      encodedList: f.encodedList,
      ttl: CL.statusTtlMs,
    },
  };
}

/* ── the controlled-identifier document of the issuer ────────────────────────────────────────────────────────────── */

/** The issuer's profile: OB 3.0's Profile and the controller document of its keys (Multikey, and JsonWebKey for JOSE). */
export function issuerDocument(
  issuer: { readonly id: string; readonly name: string },
  keys: readonly { readonly kid: string; readonly multikey: string; readonly jwk: Json }[],
): Json {
  const methods = keys.flatMap(k => [
    { id: methodId(issuer.id, k.kid), type: 'Multikey', controller: issuer.id, publicKeyMultibase: k.multikey },
    { id: methodId(issuer.id, `${k.kid}-jwk`), type: 'JsonWebKey', controller: issuer.id, publicKeyJwk: k.jwk },
  ]);
  return {
    '@context': ['https://www.w3.org/ns/cid/v1', VC_CONTEXT, OB_CONTEXT],
    id: issuer.id,
    type: ['Profile'],
    name: issuer.name,
    verificationMethod: methods,
    assertionMethod: methods.map(m => m.id),
  };
}

/* ── the European Learning Model (EDC) ───────────────────────────────────────────────────────────────────────────── */

const lang = (language: string, text: string): Record<string, string> => ({ [language]: text });

/** The ELM 3 EuropeanDigitalCredential mapping of a credential (the EDC generic profile), to be sealed by an EDC issuer. */
export function edcMapping(f: CredentialFacts & { readonly issuedAt: number }): Json {
  const a = f.achievement;
  const spec: Record<string, unknown> = {
    id: `${f.achievementId}#specification`,
    type: 'LearningAchievementSpecification',
    title: lang(f.language, a.name),
    description: lang(f.language, a.description || a.name),
  };
  if (a.ects !== null)
    spec['creditPoint'] = [
      {
        id: `${f.achievementId}#credit`,
        type: 'CreditPoint',
        framework: 'http://data.europa.eu/snb/education-credit/6fcec5c5af',
        point: String(a.ects),
      },
    ];
  if (a.eqfLevel !== null) spec['eqfLevel'] = `http://data.europa.eu/snb/eqf/${String(a.eqfLevel)}`;
  if (a.outcomes.length)
    spec['learningOutcome'] = a.outcomes.map(o => ({
      id: `${f.issuer.id}/outcomes/${o.id}`,
      type: 'LearningOutcome',
      title: lang(f.language, o.text),
    }));
  return {
    '@context': ['https://www.w3.org/2018/credentials/v1', 'http://data.europa.eu/snb/model/context/edc-ap'],
    id: urnUuid(`${f.id}:edc`),
    type: ['VerifiableCredential', 'EuropeanDigitalCredential'],
    credentialSchema: [{ id: 'http://data.europa.eu/snb/model/ap/edc-generic-full', type: 'ShaclValidator2017' }],
    credentialProfiles: [{ id: 'http://data.europa.eu/snb/credential/e34929035b', type: 'Concept', prefLabel: { en: 'Generic' } }],
    issuer: { id: f.issuer.id, type: 'Organisation', legalName: lang(f.language, f.issuer.name) },
    issued: iso(f.issuedAt),
    validFrom: iso(f.validFrom),
    ...(f.validUntil !== null ? { expirationDate: iso(f.validUntil) } : {}),
    credentialStatus: {
      id: `${f.status.listUrl}#${String(f.status.index)}`,
      type: 'BitstringStatusListEntry',
      statusPurpose: 'revocation',
      statusListIndex: String(f.status.index),
      statusListCredential: f.status.listUrl,
    },
    credentialSubject: {
      id: f.holderId ?? urnUuid(`${f.id}:subject`),
      type: 'Person',
      fullName: lang(f.language, f.holderName),
      hasClaim: [
        {
          id: `${urnUuid(`${f.id}:edc`)}#claim`,
          type: 'LearningAchievement',
          title: lang(f.language, a.name),
          awardedBy: {
            id: `${urnUuid(`${f.id}:edc`)}#awarding`,
            type: 'AwardingProcess',
            awardingBody: [f.issuer.id],
            awardingDate: iso(f.issuedAt),
          },
          specifiedBy: spec,
        },
      ],
    },
    displayParameter: {
      id: `${urnUuid(`${f.id}:edc`)}#display`,
      type: 'DisplayParameter',
      title: lang(f.language, a.name),
      language: [`http://publications.europa.eu/resource/authority/language/${f.language.toUpperCase()}`],
      primaryLanguage: `http://publications.europa.eu/resource/authority/language/${f.language.toUpperCase()}`,
    },
  };
}

/** Initials of a name, for the public page ("Anna Papadopoulou" → "A. P."). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map(w => `${(Array.from(w)[0] ?? '').toLocaleUpperCase()}.`)
    .join(' ');
}

/** A name given on the public page matches the holder's, case and accents aside. */
export function sameName(a: string, b: string): boolean {
  const norm = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().split(/\s+/).filter(Boolean).join(' ');
  return norm(a) !== '' && norm(a) === norm(b);
}
