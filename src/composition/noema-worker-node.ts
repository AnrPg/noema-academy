/** `npm run worker`: noema-worker on Node over Postgres + pgmq (NOEMA_DATABASE_URL), docs/API_SERVER.md. */
import { pgPedagogyTx } from '../adapters/postgres/pedagogy.ts';
import { pgClient } from '../adapters/postgres/client.ts';
import { pgDispatchOnce, pgInbox, pgJobStore, pgOutbox, pgQueue, pgTaskLease } from '../adapters/postgres/dispatch.ts';
import { NoemaError } from '../kernel/errors.ts';
import { errorAttributes } from '../interfaces/invoke.ts';
import { createTracer, discardTracer } from '../adapters/otel/tracer.ts';
import { scrub } from '../adapters/otel/pii.ts';
import type { Tracer } from '../ports/telemetry.ts';
import { otlpSink } from '../adapters/otel/otlp.ts';
import { filesFrom, otlpHeaders } from './settings.ts';
import { pgFileGarbage } from '../adapters/postgres/submissions.ts';
import { pgLessonReminders } from '../adapters/postgres/tutoring.ts';
import { pgOfficeReminders } from '../adapters/postgres/office.ts';
import { pgItemStatsWork } from '../adapters/postgres/quality.ts';
import { collectFiles } from '../features/assignments/application/file-garbage.ts';
import { refreshItemStats } from '../features/content/application/quality.ts';
import { pgProgrammeWork } from '../adapters/postgres/programme.ts';
import { refreshProgrammeLearning } from '../features/analytics/application/programme.ts';
import { createWorker } from './noema-worker.ts';
import { pgTenancyTx } from '../adapters/postgres/tenancy.ts';
import { ERASURE_SUBSCRIBER, erasureSaga, exportJob, sweepRetention } from '../features/compliance/application/retention.ts';
import { pgDeliveryQueue } from '../adapters/postgres/notify.ts';
import { brevoMailer } from '../adapters/brevo/mailer.ts';
import { webPusher } from '../adapters/webpush/webpush.ts';
import type { Pusher } from '../ports/pusher.ts';
import { deliverDue } from '../features/communication/application/deliver.ts';
import { publishDueAnnouncements } from '../features/communication/application/messaging.ts';
import { pgDueAnnouncements } from '../adapters/postgres/messaging.ts';
import { loadEmailCatalogs } from './email-catalogs.ts';
import { pgWebhookQueue } from '../adapters/postgres/webhooks.ts';
import { pgAuditAnchors } from '../adapters/postgres/audit.ts';
import { anchorChains } from '../features/compliance/application/audit.ts';
import { httpWebhookSender } from '../adapters/webhooks/http.ts';
import { deliverWebhooks, WEBHOOK_SUBSCRIBER, webhookConsumer } from '../features/integrations/application/webhooks.ts';
import { WEBHOOK_EVENTS } from '../contracts/webhooks.ts';
import { pgLrsQueue } from '../adapters/postgres/lrs.ts';
import { httpLrsSender } from '../adapters/lrs/http.ts';
import { deliverLrs, LRS_SUBSCRIBER, lrsConsumer } from '../features/integrations/application/lrs/deliver.ts';
import { pgRosterDue } from '../adapters/postgres/roster.ts';
import { pgLtiRosterDue, pgLtiScoreQueue } from '../adapters/postgres/lti.ts';
import { ltiAdvantage } from '../adapters/lti/advantage.ts';
import { lazyLtiToolKeys, parseLtiKeys } from '../adapters/lti/keys.ts';
import { deliverLtiScores, type ScoreDeliveryDeps } from '../features/integrations/application/lti/scores.ts';
import { syncDueLtiRosters, type RosterSyncDeps } from '../features/integrations/application/lti/roster.ts';
import { gotrueAdmin } from '../adapters/supabase/auth-admin.ts';
import { secretBoxFrom } from '../adapters/crypto/secret-box.ts';
import { aesGcmCipher, parseKeyRing } from '../adapters/crypto/aes-gcm-cipher.ts';
import { rosterConnector } from '../adapters/roster/index.ts';
import { pinnedFetch } from '../adapters/tool-http/pinned-fetch.ts';
import { rosterService, syncDue } from '../features/integrations/application/roster.ts';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { qaPackJob } from '../features/analytics/application/qa/qa-exports.ts';
import { qaTemplateCatalog } from '../plugins/qa/catalog.ts';
import { readFileSync } from 'node:fs';
import { defaultRegistry } from '../contracts/operations/index.ts';
import { createOperationBus } from '../features/platform/application/operation-bus.ts';
import { handleCredentialOperations } from '../features/credentials/application/vc/credentials.ts';
import {
  CRED_SWEEP_SUBSCRIBER,
  microSweepConsumer,
  sweepDueMicros,
  type MicroSweepDeps,
} from '../features/credentials/application/vc/sweep.ts';
import { pgMicroSweepDue } from '../adapters/postgres/credentials.ts';
import { nodeVcCrypto } from '../adapters/vc/node-vc.ts';
import { lazySigner, parseSigningKeys } from '../adapters/signer/ed25519.ts';
import { pdfPrinter, readTrueType, type TrueType } from '../adapters/pdf/pdf.ts';
import { PERSON_SCOPES } from '../contracts/scopes.ts';

const randomFill = (buf: Uint8Array): Uint8Array => {
  crypto.getRandomValues(new Uint8Array(buf.buffer as ArrayBuffer, buf.byteOffset, buf.length));
  return buf;
};

/** HMAC-SHA-256 of a message under a key given as hex, as hex (a learner's pseudonym in a school's LRS, docs/adr/097) */
export async function hmacHex(keyHex: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', Buffer.from(keyHex, 'hex'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))).toString('hex');
}

/**
 * The worker's warnings and errors on stderr too (`kubectl logs`), whether or not a collector is configured: a loop that
 * failed every second used to say so only to OTLP (the outbox's rollback alerts of 2026-12). One JSON line, with the
 * attributes the PII allowlist lets out (src/adapters/otel/pii.ts) and nothing else. The same line (name and error code)
 * is written at most once per `everyMs`; the next one says how many were held back meanwhile.
 */
export function withStderrLogs(
  t: Tracer,
  now: () => number,
  write: (line: string) => void = line => {
    process.stderr.write(line);
  },
  everyMs = 60_000,
): Tracer {
  const last = new Map<string, { at: number; held: number }>();
  return {
    ...t,
    log(level, name, attributes, span) {
      t.log(level, name, attributes, span);
      if (level !== 'warn' && level !== 'error') return;
      const attrs = scrub(attributes).attributes;
      const key = `${name}|${String(attrs['error.code'] ?? '')}`;
      const at = now();
      const seen = last.get(key);
      if (seen && at - seen.at < everyMs) {
        seen.held++;
        return;
      }
      last.set(key, { at, held: 0 });
      const held = seen?.held ? { 'noema.held_back': seen.held } : {};
      write(JSON.stringify({ time: new Date(at).toISOString(), level, event: name, ...attrs, ...held }) + '\n');
    },
  };
}

export function runWorker(env: NodeJS.ProcessEnv): void {
  const url = env['NOEMA_DATABASE_URL'];
  if (!url) throw new Error('NOEMA_DATABASE_URL is not set');
  const sql = pgClient(url, { application: 'noema-worker' });
  // a worker that cannot reach its database says so on stderr and stops, so the pod restarts visibly instead of looping in
  // silence (no telemetry is configured then, or it cannot say much); the address is never printed (S1-16)
  void sql.query('select 1').catch((e: unknown) => {
    const n = NoemaError.from(e);
    process.stderr.write(
      `noema-worker: the database does not answer (${n.code}${n.params['sqlstate'] ? ` ${String(n.params['sqlstate'])}` : ''})\n`,
    );
    process.exit(1);
  });
  const endpoint = env['OTEL_EXPORTER_OTLP_ENDPOINT'];
  const otelTracer = endpoint
    ? createTracer({
        sink: otlpSink({
          endpoint,
          resource: {
            service: 'noema-worker',
            version: env['NOEMA_API_VERSION'] ?? '0.0.0',
            environment: env['NOEMA_ENVIRONMENT'] ?? 'development',
          },
          fetch: (input, init) => fetch(input, init),
          headers: otlpHeaders(env['OTEL_EXPORTER_OTLP_HEADERS']),
        }),
        now: Date.now,
        random: randomFill,
      })
    : discardTracer(Date.now, randomFill);
  const tracer = withStderrLogs(otelTracer, Date.now);
  const worker = createWorker({
    outbox: pgOutbox(sql),
    queue: pgQueue(sql),
    inbox: pgInbox(sql),
    jobs: pgJobStore(sql),
    dispatchOnce: pgDispatchOnce(sql),
    tracer,
    now: Date.now,
    worker: env['HOSTNAME'] ?? `worker-${String(process.pid)}`,
  });
  // the subscribers and job handlers of later PRs are added here
  const tenancy = pgTenancyTx(sql);
  const name = env['HOSTNAME'] ?? `worker-${String(process.pid)}`;
  const newId = (): string => crypto.randomUUID();
  // P0-HOOK: the events a webhook may want become deliveries (the sender refuses private addresses). Subscribed before
  // the erasure saga, so in each tick an event is fanned out before an erasure that follows it deletes what names the
  // person.
  const hooks = { queue: pgWebhookQueue(sql), sender: httpWebhookSender(), now: Date.now };
  worker.subscribe(
    { id: WEBHOOK_SUBSCRIBER, kind: 'webhook', events: WEBHOOK_EVENTS },
    webhookConsumer({ queue: hooks.queue, now: Date.now }),
  );
  // S1-LRS: the learning events become the statements of the schools whose learning record store is active (docs/adr/097);
  // subscribed before the erasure saga, as the webhooks are
  const lrsQueue = pgLrsQueue(sql);
  worker.subscribe(LRS_SUBSCRIBER, lrsConsumer({ queue: lrsQueue, now: Date.now }));
  // M2-RET: the erasure saga, the export job and the retention sweep (with the hourly outbox purge)
  worker.subscribe(ERASURE_SUBSCRIBER, erasureSaga({ transact: tenancy, now: Date.now, newId }));
  // the person's own proposals to the pedagogy catalogue are part of their export (phase-3 review S1-16)
  worker.handleJob('audit.request_export', exportJob({ transact: tenancy, now: Date.now, catalog: pgPedagogyTx(sql) }));
  // U1-QA: a programme's quality-assurance pack, made as the person who asked and kept as an export's receipt (docs/adr/106)
  worker.handleJob('report.export_qa_pack', qaPackJob({ transact: tenancy, now: Date.now, newId, templates: qaTemplateCatalog() }));
  // TH1-NOT: notification deliveries (e-mail through Brevo when NOEMA_BREVO_API_KEY, NOEMA_MAIL_FROM and NOEMA_SITE_URL,
  // the app's address the e-mail links to, are set; without them e-mail deliveries are skipped and the notifications
  // stay in the app)
  const apiKey = env['NOEMA_BREVO_API_KEY'];
  const from = env['NOEMA_MAIL_FROM'];
  const siteUrl = env['NOEMA_SITE_URL'] ?? '';
  const mailer =
    apiKey && from && /^https?:\/\//.test(siteUrl) ? brevoMailer({ apiKey, from, fetch: (url, init) => fetch(url, init) }) : null;
  if (apiKey && !mailer) tracer.log('warn', 'worker.mail', { 'error.type': 'mail_settings_incomplete' });
  const catalogs = loadEmailCatalogs(
    env['NOEMA_EMAIL_I18N_DIR'] ?? join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'i18n', 'email'),
  );
  // Web Push to the person's devices when NOEMA_VAPID_PUBLIC_KEY, NOEMA_VAPID_PRIVATE_KEY and NOEMA_VAPID_SUBJECT (a
  // mailto: or https: contact for the push services) are set; without them push deliveries are skipped
  const vapid = {
    publicKey: env['NOEMA_VAPID_PUBLIC_KEY'] ?? '',
    privateKey: env['NOEMA_VAPID_PRIVATE_KEY'] ?? '',
    subject: env['NOEMA_VAPID_SUBJECT'] ?? '',
  };
  const pusher = ((): Pusher | null => {
    if (!vapid.publicKey || !vapid.privateKey || !/^(mailto:|https:\/\/)/.test(vapid.subject) || !/^https?:\/\//.test(siteUrl)) return null;
    try {
      return webPusher(vapid);
    } catch {
      return null; // keys that are not a P-256 pair
    }
  })();
  if ((vapid.publicKey || vapid.privateKey) && !pusher) tracer.log('warn', 'worker.push', { 'error.type': 'push_settings_incomplete' });
  const deliveries = { queue: pgDeliveryQueue(sql), mailer, pusher, catalogs, siteUrl, now: Date.now };
  // set by the signal handler, read by the loops
  const run = { stopping: false };
  const stopped = (): boolean => run.stopping;
  // what the log may say about a thrown error: its code, type, SQLSTATE and the stack's fingerprint (S1-14)
  const failed = (where: string) => (e: unknown) => {
    tracer.log('error', where, errorAttributes(NoemaError.from(e)));
  };
  const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
  // the event loop: one pass at a time, a second apart
  const events = (async () => {
    while (!stopped()) {
      await worker.tick().catch(failed('noema.worker.tick'));
      await deliverDue(deliveries).catch(failed('noema.worker.deliver'));
      if (!stopped()) await sleep(1000);
    }
  })();
  // webhooks: their own loop (a slow endpoint never holds up the events), 4 requests at a time
  const webhooks = (async () => {
    while (!stopped()) {
      const r = await deliverWebhooks(hooks, 40, 4).catch((e: unknown) => {
        failed('noema.worker.webhooks')(e);
        return null;
      });
      if (!r || r.sent + r.retried + r.failed === 0) if (!stopped()) await sleep(1000);
    }
  })();
  // S1-LRS: the statements due go to each school's LRS, in their own loop (a slow LRS holds up nothing else); the schools'
  // credentials and pseudonym keys are opened with NOEMA_SECRETS_KEY (without it nothing is sent, and what waits waits)
  const lrsSecrets = secretBoxFrom(env['NOEMA_SECRETS_KEY']);
  if (!lrsSecrets) tracer.log('warn', 'worker.lrs', { 'error.type': 'secrets_key_missing' });
  const lrs = (async () => {
    while (!stopped()) {
      const r = lrsSecrets
        ? await deliverLrs(
            { queue: lrsQueue, sender: httpLrsSender({ fetch: pinnedFetch() }), secrets: lrsSecrets, hmac: hmacHex, now: Date.now },
            200,
          ).catch((e: unknown) => {
            failed('noema.worker.lrs')(e);
            return null;
          })
        : null;
      if (!r || r.sent + r.retried + r.failed === 0) for (let i = 0; i < 5 && !stopped(); i++) await sleep(1000);
    }
  })();
  // job lanes (NOEMA_WORKER_JOBS, default 2): each runs one job at a time, apart from the events
  const lanes = Array.from(
    {
      length: jobLanes(env['NOEMA_WORKER_JOBS'], () => {
        tracer.log('warn', 'worker.jobs', { 'error.type': 'jobs_setting_invalid' });
      }),
    },
    async () => {
      while (!stopped()) {
        const ran = await worker.runJob().catch((e: unknown) => {
          failed('noema.worker.job')(e);
          return false;
        });
        if (!ran && !stopped()) await sleep(1000);
      }
    },
  );
  // A1-ASG: the files of parts that are gone leave the file store (NOEMA_STORAGE_URL and NOEMA_STORAGE_SERVICE_KEY)
  const files = filesFrom({
    ...(env['NOEMA_STORAGE_URL'] ? { NOEMA_STORAGE_URL: env['NOEMA_STORAGE_URL'] } : {}),
    ...(env['NOEMA_STORAGE_SERVICE_KEY'] ? { NOEMA_STORAGE_SERVICE_KEY: env['NOEMA_STORAGE_SERVICE_KEY'] } : {}),
  });
  const garbage = pgFileGarbage(sql);
  const reminders = pgLessonReminders(sql);
  const officeReminders = pgOfficeReminders(sql);
  const stats = { work: pgItemStatsWork(sql), now: Date.now, newId };
  const programme = { work: pgProgrammeWork(sql), now: Date.now, newId };
  // The periodic tasks (S1-19): each runs at start and then once per period across all replicas (a lease in the
  // database decides which replica, and a rollout does not postpone it); a run never overlaps the one before.
  const lease = pgTaskLease(sql);
  const anchorKey = env['NOEMA_AUDIT_ANCHOR_KEY'] ?? '';
  const anchors = pgAuditAnchors(sql);
  // without the key nothing is anchored, and audit.verify_chain later reports the entries as unanchored (R2-S1-04): say so
  if (!anchorKey) tracer.log('warn', 'worker.anchors', { 'error.type': 'anchor_key_missing' });
  // S1-SSO: the roster sources that keep in sync, as the manager who connected each (docs/adr/079); accounts through
  // Supabase Auth's admin API (NOEMA_AUTH_URL, NOEMA_AUTH_SERVICE_KEY) and the sources' secrets (NOEMA_SECRETS_KEY)
  const authUrl = env['NOEMA_AUTH_URL'] ?? '';
  const authKey = env['NOEMA_AUTH_SERVICE_KEY'] ?? '';
  const rosterSecrets = secretBoxFrom(env['NOEMA_SECRETS_KEY']);
  // an enrolment a source ends keeps its line of history, its reason sealed with the records' key (NOEMA_RECORD_KEYS,
  // docs/adr/077); without it a sync that would end one is refused (no_key)
  const rosterCipher = env['NOEMA_RECORD_KEYS'] ? aesGcmCipher(parseKeyRing(env['NOEMA_RECORD_KEYS'])) : null;
  const rosters =
    authUrl && authKey && rosterSecrets
      ? rosterService({
          transact: tenancy,
          now: Date.now,
          newId,
          connector: rosterConnector({ fetch: pinnedFetch(), now: Date.now }),
          auth: gotrueAdmin({ url: authUrl, serviceKey: authKey, fetch: (u, i) => fetch(u, i), now: Date.now }),
          secrets: rosterSecrets,
          cipher: rosterCipher,
        })
      : null;
  if (!rosters) tracer.log('warn', 'worker.rosters', { 'error.type': 'roster_settings_incomplete' });
  const rosterDue = pgRosterDue(sql);
  // U1-LTI: the scores queued for learning platforms go out (AGS 2.0, docs/adr/092), the client assertions signed with the
  // tool's keys (NOEMA_LTI_KEYS, the API's ring); without them nothing is sent and the scores wait
  const ltiKeysText = env['NOEMA_LTI_KEYS'] ?? '';
  if (!ltiKeysText) tracer.log('warn', 'worker.lti', { 'error.type': 'lti_keys_unset' });
  const ltiScores: ScoreDeliveryDeps | null = ltiKeysText
    ? (() => {
        const ring = (): ReturnType<typeof parseLtiKeys> =>
          parseLtiKeys(ltiKeysText).catch((e: unknown) => {
            tracer.log('warn', 'worker.lti', { 'error.type': 'lti_keys_invalid' });
            throw e;
          });
        return {
          queue: pgLtiScoreQueue(sql),
          advantage: ltiAdvantage({ fetch: pinnedFetch(), keys: lazyLtiToolKeys(ring), now: Date.now, newId }),
          now: Date.now,
        };
      })()
    : null;
  // the linked courses whose class list follows the platform (docs/adr/103): synced once a day, as the platform's manager
  const ltiRosters: RosterSyncDeps | null = ltiScores
    ? { transact: tenancy, now: Date.now, newId, advantage: ltiScores.advantage, cipher: rosterCipher }
    : null;
  const ltiRosterDue = pgLtiRosterDue(sql);
  // C1-CRED: the automatic micro-credentials (award mode auto or review) are swept by the worker (docs/adr/104; phase-5
  // review S1-05), each as the person who defined it last, through the same operation (cred.award_micro, action sweep) and
  // with the API's signing keys (NOEMA_SIGNING_KEYS, NOEMA_PDF_FONT, NOEMA_API_PUBLIC_URL, NOEMA_SITE_URL); without the keys
  // nothing is swept (an award signed with keys nobody can check would be worthless)
  const microSweep = ((): MicroSweepDeps | null => {
    const keys = env['NOEMA_SIGNING_KEYS'] ?? '';
    if (!keys) {
      tracer.log('warn', 'worker.credentials', { 'error.type': 'signing_keys_unset' });
      return null;
    }
    let font: TrueType | undefined;
    try {
      if (env['NOEMA_PDF_FONT']) font = readTrueType(new Uint8Array(readFileSync(env['NOEMA_PDF_FONT'])));
    } catch {
      tracer.log('warn', 'worker.credentials', { 'error.type': 'pdf_font_unreadable' });
    }
    const words = (() => {
      try {
        return loadEmailCatalogs(
          env['NOEMA_CRED_I18N_DIR'] ?? join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', 'i18n', 'inst-cred'),
        );
      } catch {
        return {};
      }
    })();
    const bus = createOperationBus({ registry: defaultRegistry(), clock: { now: Date.now }, newId });
    handleCredentialOperations(bus, {
      transact: tenancy,
      now: Date.now,
      newId,
      random: n => crypto.getRandomValues(new Uint8Array(n)),
      signer: lazySigner(() => parseSigningKeys(keys)),
      printer: pdfPrinter(font ? { font } : {}),
      vc: nodeVcCrypto(),
      words,
      apiBase: env['NOEMA_API_PUBLIC_URL'] ?? 'https://api.noema-academy.com',
      checkBase: `${(env['NOEMA_SITE_URL'] ?? 'https://noema-academy.com').replace(/\/+$/, '')}/#/check/`,
    });
    return {
      due: pgMicroSweepDue(sql),
      now: Date.now,
      awardAs: (personId, input) =>
        bus.call<{ next?: string }>('cred.award_micro', input, { principal: { id: personId, kind: 'learner', scopes: PERSON_SCOPES } }),
    };
  })();
  if (microSweep) worker.subscribe(CRED_SWEEP_SUBSCRIBER, microSweepConsumer(microSweep));
  const tasks: readonly { readonly id: string; readonly every: number; readonly run: () => Promise<unknown> }[] = [
    // S1-SSO: the roster sources due a sync, every quarter of an hour (each keeps its own every N hours)
    // A source that fails is kept failed with its reason and logged, and paused after a few failures in a row (S1-03)
    {
      id: 'noema.worker.rosters',
      every: 900_000,
      run: () =>
        rosters
          ? syncDue(rosters, rosterDue, Date.now(), 20, (s, error) => {
              tracer.log('warn', 'worker.rosters', { 'error.type': error, 'noema.tenant': s.tenantId, 'noema.roster.source': s.sourceId });
            })
          : Promise.resolve(),
    },
    // U1-LTI: the scores due for learning platforms, every minute (each tried again later when the platform does not answer)
    { id: 'noema.worker.lti_scores', every: 60_000, run: () => (ltiScores ? deliverLtiScores(ltiScores, 100) : Promise.resolve()) },
    // the class lists of linked courses that follow their platform, checked every quarter of an hour (each once a day)
    {
      id: 'noema.worker.lti_rosters',
      every: 900_000,
      run: () => (ltiRosters ? syncDueLtiRosters(ltiRosters, ltiRosterDue) : Promise.resolve()),
    },
    // A1-ASG: the files of parts that are gone leave the file store (NOEMA_STORAGE_URL and NOEMA_STORAGE_SERVICE_KEY)
    { id: 'noema.worker.files', every: 60_000, run: () => (files ? collectFiles({ garbage, files }) : Promise.resolve()) },
    // T1-TUT: a day before a lesson, its learner, a paying guardian and the tutor are reminded (docs/adr/044)
    { id: 'noema.worker.reminders', every: 300_000, run: () => reminders.remind(Date.now(), 86_400_000, 200) },
    // S1-OFF: a day before a booked office-hours slot, its attendee, the guardian who booked it and the staff member (docs/adr/088)
    { id: 'noema.worker.office_reminders', every: 300_000, run: () => officeReminders.remind(Date.now(), 86_400_000, 200) },
    // LX-QUAL: the statistics of the exercises whose learners shared new answers, every five minutes (docs/adr/048)
    // TH1-COMM: the scheduled announcements whose time has come go, each as its author (docs/adr/082)
    {
      id: 'noema.worker.announcements',
      every: 60_000,
      run: () => publishDueAnnouncements({ transact: tenancy, now: Date.now, newId, due: pgDueAnnouncements(sql) }),
    },
    { id: 'noema.worker.quality', every: 300_000, run: () => refreshItemStats(stats) },
    // LX-INST: the school's learning aggregates, once a day per tenant or within the hour of a refresh asked for (docs/adr/096)
    { id: 'noema.worker.programme', every: 900_000, run: () => refreshProgrammeLearning(programme) },
    // C1-CRED: the automatic micro-credentials due their daily sweep, checked hourly (docs/adr/104)
    { id: 'noema.worker.cred_sweep', every: 3_600_000, run: () => (microSweep ? sweepDueMicros(microSweep, 50) : Promise.resolve()) },
    { id: 'noema.worker.purge', every: 3_600_000, run: () => worker.purge() },
    { id: 'noema.worker.retention', every: 3_600_000, run: () => sweepRetention(tenancy, Date.now(), name) },
    // S1-09: each chain's head is signed hourly with a key the database never sees (NOEMA_AUDIT_ANCHOR_KEY)
    {
      id: 'noema.worker.anchors',
      every: 3_600_000,
      // each anchor's MAC is also logged, a copy outside the database
      run: () =>
        anchorKey
          ? anchorChains(anchors, anchorKey, Date.now(), 500, a => {
              tracer.log('info', 'noema.audit.anchored', {
                'noema.audit.tenant': a.tenantId,
                'noema.audit.seq': a.seq,
                'noema.audit.hash': a.hash,
                'noema.audit.at': a.at,
                'noema.audit.mac': a.mac,
              });
            })
          : Promise.resolve(),
    },
  ];
  const periodic = (async () => {
    while (!stopped()) {
      for (const t of tasks) {
        if (stopped()) break;
        const mine = await lease.take(t.id, name, Date.now(), t.every).catch((e: unknown) => {
          failed('noema.worker.lease')(e);
          return false;
        });
        if (mine) await t.run().catch(failed(t.id));
      }
      for (let i = 0; i < 30 && !stopped(); i++) await sleep(1000);
    }
  })();
  const flush = setInterval(() => void tracer.flush(), 10_000);
  const stop = async (): Promise<void> => {
    run.stopping = true;
    clearInterval(flush);
    await Promise.all([events, webhooks, lrs, periodic, ...lanes]);
    await tracer.flush();
    await sql.end();
    process.exit(0);
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
}

/** The job lanes of NOEMA_WORKER_JOBS: a whole number from 1 to 32; anything else is 2, with a warning (S1-18). */
export function jobLanes(value: string | undefined, warn: () => void = () => undefined): number {
  if (value === undefined || value === '') return 2;
  const n = /^\d+$/.test(value.trim()) ? Number.parseInt(value, 10) : Number.NaN;
  if (Number.isFinite(n) && n >= 1 && n <= 32) return n;
  warn();
  return 2;
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) runWorker(process.env);
