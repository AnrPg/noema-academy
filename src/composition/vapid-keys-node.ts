/**
 * `noema vapid-keys`: a new Web Push (VAPID) key pair as two env lines, for the secret of noema-api (public key) and
 * noema-worker (both keys). Prints to stdout only, so the private key can go straight into an encrypted secret.
 */
import { newVapidKeys } from '../adapters/webpush/webpush.ts';

const k = newVapidKeys();
process.stdout.write(`NOEMA_VAPID_PUBLIC_KEY=${k.publicKey}\nNOEMA_VAPID_PRIVATE_KEY=${k.privateKey}\n`);
