/**
 * The tokens of the core's registrations (src/composition/container.ts). Helpers add their own tokens in their own
 * modules (e.g. src/plugins/… for the plugin registry); these keys are taken.
 */
import type { AsyncResult } from '../kernel/result.ts';
import type { Auth } from '../ports/auth.ts';
import type { CloudServer, ConversationServer, EntryTableServer } from '../ports/cloud.ts';
import type { AiFactory } from '../ports/ai.ts';
import type { Clock } from '../ports/clock.ts';
import type { Compute } from '../ports/compute.ts';
import type { ErrorReporter } from '../ports/error-reporter.ts';
import type { I18n } from '../ports/i18n.ts';
import type { Lifecycle } from '../ports/lifecycle.ts';
import type { Notifier } from '../ports/notifier.ts';
import type { Remote } from '../ports/remote.ts';
import type { EventStore } from '../ports/event-store.ts';
import type { Storage } from '../ports/storage.ts';
import type { Telemetry } from '../ports/telemetry.ts';
import type { MutableJobRegistry } from '../adapters/local/jobs.ts';
import type { EngineLibrary } from '../engines/register.ts';
import type { RuntimeLibrary } from '../runtimes/library.ts';
import type { LearningLog } from '../features/study/application/learning-log.ts';
import { token } from './container.ts';

/** The public settings of this deployment (config.js → window.NOEMA_CONFIG), as far as the core reads them. */
export interface CoreConfig {
  readonly supabaseUrl?: string;
  readonly supabaseKey?: string;
  readonly supabaseAnonKey?: string;
  readonly anthropicBase?: string;
  readonly geminiBase?: string;
}

/** The cloud of this deployment (null when config.js names no Supabase project). */
export interface Cloud {
  readonly auth: Auth;
  readonly remote: Remote;
  /** The account's cloud beyond Auth and Remote (src/ports/cloud.ts); absent in tests that need only the sync. */
  readonly server?: CloudServer;
  readonly tables?: EntryTableServer;
  readonly conversations?: ConversationServer;
  /** The old screens' raw REST door (NoemaCloud.api): a call's JSON answer. */
  readonly call?: (
    path: string,
    options?: { method?: string; body?: unknown; headers?: Record<string, string>; auth?: boolean; keepalive?: boolean },
  ) => AsyncResult<unknown>;
}

export const CONFIG = token<CoreConfig>('core.config', 'the deployment settings (config.js)');
export const STORAGE = token<Storage>('core.storage', "this device's storage (Storage port)");
export const CLOCK = token<Clock>('core.clock', "the time and the learner's day (Clock port)");
export const I18N = token<I18n>('core.i18n', 'the interface language (I18n port)');
export const NOTIFIER = token<Notifier>('core.notifier', 'toasts, notices, alerts (Notifier port)');
export const TELEMETRY = token<Telemetry>('core.telemetry', 'local counters and events (Telemetry port)');
export const ERRORS = token<ErrorReporter>('core.errors', "the error journal and the learner's warnings (ErrorReporter port)");
export const JOBS = token<MutableJobRegistry>('core.jobs', 'the Compute jobs by name');
export const COMPUTE = token<Compute>('core.compute', 'jobs off the main thread (Compute port)');
export const AI = token<AiFactory>('core.ai', 'makes the AI of a provider for a key (AI port)');
export const LIFECYCLE = token<Lifecycle>('core.lifecycle', 'the page: shown, hidden, left, touched, on line (Lifecycle port)');
export const CLOUD = token<Cloud | null>('core.cloud', 'Auth + Remote of the Supabase project, or null');
export const ENGINES = token<EngineLibrary>(
  'engines.library',
  'the engine library of sim-spec@1 (src/engines): the expression language, the catalogue, every engine as a lazy plugin',
);
export const RUNTIMES = token<RuntimeLibrary>(
  'runtimes.library',
  'the activity runtimes (src/runtimes): their manifests and checks at once, their code a lazy plugin each',
);
export const EVENT_STORE = token<EventStore>('study.eventStore', 'the learning log on this device (EventStore port)');
export const LEARNING = token<LearningLog>('study.log', 'the learning log of the account in use (src/features/study/application)');
