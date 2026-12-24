/**
 * The AWS tool's calls (docs/adr/057): where each service answers in each environment, signing (sigv4.ts) and AWS's errors
 * turned into NoemaErrors at this edge (ADR 006). LocalStack answers every service at one endpoint the deployment names; a
 * real account answers at AWS's own hosts, built here from the service and a checked region, never from a URL the learner or
 * the author gives (the hosts of TOOL_CATALOG["aws@1"].apiHosts). No message carries a credential.
 */
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type AsyncResult } from '../../kernel/result.ts';
import type { ToolSession } from '../../ports/tool.ts';
import { sign, uriEncode, type AwsKeys } from './sigv4.ts';
import { at, parseXml, textOf } from './xml.ts';

export type AwsService = 's3' | 'iam' | 'lambda' | 'dynamodb';

/** what the adapter needs of fetch (the platform's, or a recording in the tests) */
export type AwsFetch = (
  url: string,
  init: {
    readonly method: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body?: string;
    readonly signal?: AbortSignal;
  },
) => Promise<{ readonly status: number; text(): Promise<string> }>;

export interface AwsClientOptions {
  readonly fetch: AwsFetch;
  readonly now: () => number;
  /** LocalStack's endpoint (default http://localhost:4566): the deployment's setting, or the learner's workspace */
  readonly localstackUrl?: string;
  /** the region when the session names none */
  readonly region?: string;
}

export const REGION_RE = /^[a-z]{2}(-[a-z]+)+-\d{1,2}$/;
/** the regions of AWS's other partitions (China, GovCloud, the ISO clouds): their hosts are not amazonaws.com, so this tool
    refuses them with a clear message rather than calling a host that cannot answer (review T20) */
export const OTHER_PARTITION_RE = /^(?:cn|us-gov|us-iso[a-z]?|eu-iso[a-z]?)-/;
/** a bucket's region as GetBucketLocation answers it: empty (or null) is us-east-1, the legacy "EU" is eu-west-1 */
export const bucketRegion = (location: string): string => {
  const l = location.trim();
  return !l ? 'us-east-1' : l === 'EU' ? 'eu-west-1' : l;
};
const regionError = (r: string): NoemaError =>
  OTHER_PARTITION_RE.test(r)
    ? new NoemaError('input.invalid', `${r} is in another AWS partition (China, GovCloud, ISO), which this tool does not reach`, {
        params: { path: '/region', rule: 'tool.region' },
      })
    : new NoemaError('input.invalid', 'not an AWS region', { params: { path: '/region' } });
const regionOk = (r: string): boolean => REGION_RE.test(r) && !OTHER_PARTITION_RE.test(r);
/** LocalStack's well-known keys: it checks no signature, but every call is signed the same way as on AWS */
const LOCALSTACK_KEYS: AwsKeys = { accessKeyId: 'test', secretAccessKey: 'test' };

export interface AwsResponse {
  readonly status: number;
  readonly body: string;
}

/** the error codes that mean the credential itself is refused (the whole observation stops) */
const CREDENTIAL_CODES = new Set([
  'InvalidClientTokenId',
  'SignatureDoesNotMatch',
  'UnrecognizedClientException',
  'ExpiredToken',
  'ExpiredTokenException',
  'InvalidAccessKeyId',
  'InvalidToken',
  'IncompleteSignature',
  'MissingAuthenticationToken',
  'AuthFailure',
]);

/** the AWS error code of an answer (XML <Code>, JSON __type or code, Lambda's x-amzn-errortype is not read) */
export function awsErrorCode(body: string): string {
  const x = parseXml(body);
  if (x) return textOf(at(x, 'Error'), 'Code') ?? textOf(x, 'Code') ?? '';
  try {
    const j = JSON.parse(body) as { __type?: unknown; code?: unknown; Type?: unknown };
    const t = typeof j.__type === 'string' ? j.__type : typeof j.code === 'string' ? j.code : '';
    return t.slice(t.lastIndexOf('#') + 1);
  } catch {
    return '';
  }
}

export interface AwsCall {
  readonly service: AwsService;
  readonly method: 'GET' | 'PUT' | 'POST' | 'DELETE';
  /** the path, each part already encoded (use path()) */
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
  /** S3 in a real account: the bucket's own region */
  readonly region?: string;
}

/** a path from its parts, each encoded once ("/" between them) */
export const path = (...parts: readonly string[]): string => '/' + parts.map(p => uriEncode(p)).join('/');

export interface AwsClient {
  /** the region of the session (checked) */
  region(session: ToolSession): string | NoemaError;
  call(c: AwsCall, session: ToolSession): AsyncResult<AwsResponse>;
  /** the AWS error of a failed answer as a NoemaError (tool.denied for a refused credential or permission) */
  fail(c: AwsCall, r: AwsResponse): NoemaError;
}

export function awsClient(o: AwsClientOptions): AwsClient {
  const local = (o.localstackUrl ?? 'http://localhost:4566').replace(/\/+$/, '');
  const regionOf = (s: ToolSession): string | NoemaError => {
    const r = s.region ?? o.region ?? 'us-east-1';
    return regionOk(r) ? r : regionError(r);
  };
  const keysOf = (s: ToolSession): AwsKeys | NoemaError => {
    if (s.environment === 'localstack') return LOCALSTACK_KEYS;
    const c = s.credential;
    if (!c) return new NoemaError('tool.credential_missing', 'this AWS environment needs the learner’s own access key');
    if (c.kind !== 'aws-keys' || !c.id || !/^[A-Z0-9]{16,128}$/.test(c.id))
      return new NoemaError('tool.denied', 'the credential is not an AWS access key');
    return { accessKeyId: c.id, secretAccessKey: c.secret, ...(c.session ? { sessionToken: c.session } : {}) };
  };
  /** the host of a service in a real account: AWS's own, never one given from outside */
  const hostOf = (svc: AwsService, region: string): string =>
    svc === 'iam' ? 'https://iam.amazonaws.com' : `https://${svc}.${region}.amazonaws.com`;

  return {
    region: regionOf,
    async call(c, session) {
      if (session.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
      const region = regionOf(session);
      if (region instanceof NoemaError) return err(region);
      const keys = keysOf(session);
      if (keys instanceof NoemaError) return err(keys);
      const signRegion = c.service === 'iam' && session.environment !== 'localstack' ? 'us-east-1' : (c.region ?? region);
      if (!regionOk(signRegion)) return err(regionError(signRegion));
      const base = session.environment === 'localstack' ? local : hostOf(c.service, signRegion);
      const q = Object.entries(c.query ?? {})
        .map(([k, v]) => `${uriEncode(k)}=${uriEncode(v)}`)
        .join('&');
      const url = `${base}${c.path}${q ? '?' + q : ''}`;
      const headers = sign(
        {
          method: c.method,
          url,
          headers: c.headers ?? {},
          ...(c.body !== undefined ? { body: c.body } : {}),
          region: signRegion,
          service: c.service,
          now: o.now(),
        },
        keys,
      );
      try {
        const r = await o.fetch(url, {
          method: c.method,
          headers,
          ...(c.body !== undefined ? { body: c.body } : {}),
          ...(session.signal ? { signal: session.signal } : {}),
        });
        const body = await r.text();
        if (r.status >= 500)
          return err(
            new NoemaError('tool.unreachable', `AWS ${c.service} answered ${String(r.status)}`, { retryable: true, status: r.status }),
          );
        return ok({ status: r.status, body });
      } catch (thrown) {
        if (session.signal?.aborted) return err(new NoemaError('compute.cancelled', 'the call was stopped'));
        // the network's own words may hold the URL, never the keys: they are only in headers
        return err(new NoemaError('tool.unreachable', `AWS ${c.service} did not answer`, { retryable: true, cause: thrown }));
      }
    },
    fail(c, r) {
      const code = awsErrorCode(r.body);
      if (r.status === 401 || r.status === 403 || CREDENTIAL_CODES.has(code) || /AccessDenied|NotAuthorized|Forbidden/.test(code))
        return new NoemaError('tool.denied', `AWS ${c.service} refused: ${code || String(r.status)}`, {
          params: { service: c.service, aws: code || String(r.status) },
          status: r.status,
        });
      return new NoemaError('dependency.unavailable', `AWS ${c.service} answered ${String(r.status)} ${code}`, {
        params: { service: c.service, aws: code || String(r.status) },
        status: r.status,
      });
    },
  };
}

/** is this failed answer a refusal of the credential itself (so nothing else will work either)? */
export const credentialRefused = (e: NoemaError): boolean => e.code === 'tool.denied' && CREDENTIAL_CODES.has(String(e.params.aws ?? ''));
