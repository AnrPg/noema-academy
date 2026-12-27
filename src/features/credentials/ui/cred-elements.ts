/**
 * The elements of the institutions area's screens of "cred" (docs/adr/103, 104, 105): the lazy piece build/inst-cred.js
 * (src/composition/inst-cred-piece.ts) hands them to the area's frame. Their entries (path, roles, nav) are in
 * ./cred-inst.ts. Two of them live outside any institution and are drawn by the root (src/composition/inst-root.ts page):
 * the public check (#/check/<code>, CRED_CHECK_TAG) and every credential of the person (#/credentials, CRED_WALLET_TAG).
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { CredAward } from './cred-award.ts';
import { CRED_CHECK_TAG, CRED_WALLET_TAG } from './cred-inst.ts';
import { CredCertificates } from './cred-certificates.ts';
import { CredCheck } from './cred-check.ts';
import { CredCredential } from './cred-credential.ts';
import { CredMine, CredWallet } from './cred-holder.ts';
import { CredIssued } from './cred-issued.ts';
import { CredMicro } from './cred-micro.ts';
import { CredMicros } from './cred-micros.ts';

export const CRED_ELEMENTS: InstElements = {
  'noema-inst-cred-micros': CredMicros,
  'noema-inst-cred-micro': CredMicro,
  'noema-inst-cred-award': CredAward,
  'noema-inst-cred-certificates': CredCertificates,
  'noema-inst-cred-issued': CredIssued,
  'noema-inst-cred-credential': CredCredential,
  'noema-inst-cred-mine': CredMine,
  [CRED_CHECK_TAG]: CredCheck,
  [CRED_WALLET_TAG]: CredWallet,
};
