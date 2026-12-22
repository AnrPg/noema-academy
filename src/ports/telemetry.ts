/**
 * Telemetry port: counters and events about how the app behaves (docs/ARCHITECTURE.md §4).
 *
 * LOCAL ONLY: nothing here goes over the network. There is no adapter that sends; a future one would need the owner's
 * decision, the learner's consent and its own ADR. Names are stable dotted ids ("sync.conflict", "compute.timeout");
 * data holds counts and codes, never personal text.
 */
export type TelemetryData = { readonly [key: string]: string | number | boolean | null };

export interface TelemetryEvent {
  readonly at: number;
  readonly name: string;
  readonly data: TelemetryData;
}

export interface TelemetrySnapshot {
  readonly counters: { readonly [name: string]: number };
  /** The last events, oldest first. */
  readonly events: readonly TelemetryEvent[];
}

export interface Telemetry {
  count(name: string, by?: number): void;
  event(name: string, data?: TelemetryData): void;
  snapshot(): TelemetrySnapshot;
  reset(): void;
}

/* ---------- the server's telemetry (docs/adr/022) ----------
 * noema-api and noema-worker trace every call with OpenTelemetry and send traces, metrics and logs to the collector in the
 * cluster. Attributes carry ids, codes, counts and enums, never a person's words: the adapter drops what looks personal
 * before anything leaves the process (src/adapters/otel/pii.ts), and tests/telemetry_pii prove it. The device's Telemetry
 * above stays local. */

export type AttributeValue = string | number | boolean;
export type Attributes = { readonly [key: string]: AttributeValue };
export type SpanKind = 'server' | 'client' | 'internal' | 'consumer' | 'producer';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface Span {
  readonly traceId: string;
  readonly spanId: string;
  /** the W3C traceparent of this span, to pass on (an HTTP header, MCP _meta, a queued message) */
  readonly traceparent: string;
  set(attributes: Attributes): void;
  /** marks the span failed with an error code (a NoemaError code, never a message) */
  fail(code: string): void;
  end(): void;
}

export interface Tracer {
  /** A span; `parent` is an incoming traceparent (the span continues that trace) or a span of this process. */
  start(name: string, options?: { readonly parent?: string | Span; readonly kind?: SpanKind; readonly attributes?: Attributes }): Span;
  /** A measurement: a counter when `kind` is 'sum', a distribution (durations, sizes) when 'histogram'. */
  metric(
    name: string,
    value: number,
    options?: { readonly kind?: 'sum' | 'histogram'; readonly attributes?: Attributes; readonly unit?: string },
  ): void;
  /** A structured log line, tied to a span when one is given. */
  log(level: LogLevel, name: string, attributes?: Attributes, span?: Span): void;
  /** Sends what is buffered (at shutdown, and in tests). */
  flush(): Promise<void>;
}
