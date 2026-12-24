/**
 * How the runner reaches the Kubernetes API (docs/adr/072): in the cluster, the ServiceAccount's token and CA from
 * /var/run/secrets/kubernetes.io/serviceaccount and the API at https://$KUBERNETES_SERVICE_HOST:$KUBERNETES_SERVICE_PORT;
 * outside it (k3d on a laptop or in CI), a kubeconfig file (the current context's cluster and user: a token, or a client
 * certificate as k3d writes it). Requests go through node:https, which takes the cluster's CA and the client certificate.
 * The kubeconfig reader understands the subset of YAML kubeconfig files use (maps, lists of maps, plain and quoted scalars),
 * and JSON.
 */
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import type { Duplex } from 'node:stream';
import { NoemaError } from '../../kernel/errors.ts';
import { err, ok, type Result } from '../../kernel/result.ts';
import { clientHandshake, upgradeVia } from '../websocket/websocket.ts';

export interface KubeConnection {
  /** https://host:port */
  readonly server: string;
  readonly namespace: string;
  readonly token?: string;
  /** PEM */
  readonly ca?: string;
  readonly cert?: string;
  readonly key?: string;
  /** only for a local test cluster whose kubeconfig says insecure-skip-tls-verify */
  readonly insecure?: boolean;
}

export interface KubeAnswer {
  readonly status: number;
  readonly text: string;
}
/** one call to the API: a path with its query, a JSON body (or a merge patch) */
export type KubeHttp = (method: string, path: string, body?: unknown, contentType?: string) => Promise<KubeAnswer>;

type Y = string | number | boolean | null | Y[] | { [k: string]: Y };

/** a small YAML reader: block maps and lists (of maps or scalars), plain, single- and double-quoted scalars, comments */
export function parseSimpleYaml(text: string): Y {
  const lines = text
    .split(/\r?\n/)
    .map(l => l.replace(/\s+#.*$/, ''))
    .filter(l => l.trim() && !l.trim().startsWith('#') && l.trim() !== '---');
  let i = 0;
  const indent = (l: string): number => l.length - l.trimStart().length;
  const scalar = (s: string): Y => {
    const t = s.trim();
    if (t.startsWith('"') && t.endsWith('"')) return JSON.parse(t) as string;
    if (t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replace(/''/g, "'");
    if (t === 'true' || t === 'false') return t === 'true';
    if (t === 'null' || t === '~' || t === '') return null;
    if (/^-?\d+$/.test(t)) return Number(t);
    if (t === '{}') return {};
    if (t === '[]') return [];
    return t;
  };
  function block(level: number): Y {
    const first = lines[i];
    if (first === undefined) return null;
    if (first.trimStart().startsWith('- ') || first.trim() === '-') {
      const list: Y[] = [];
      while (i < lines.length && indent(lines[i] ?? '') === level && (lines[i] ?? '').trimStart().startsWith('-')) {
        const line = lines[i] ?? '';
        const rest = line.trimStart().slice(1).trimStart();
        if (!rest) {
          i++;
          list.push(block(indent(lines[i] ?? '')));
        } else if (/^[^'"][^:]*:(\s|$)/.test(rest)) {
          // "- key: value" starts a map whose other keys are indented to the key
          lines[i] = ' '.repeat(level + 2) + rest;
          list.push(block(level + 2));
        } else {
          i++;
          list.push(scalar(rest));
        }
      }
      return list;
    }
    const map: { [k: string]: Y } = {};
    while (i < lines.length && indent(lines[i] ?? '') === level) {
      const line = (lines[i] ?? '').trim();
      const m = /^("[^"]*"|'[^']*'|[^:]+):(?:\s+(.*))?$/.exec(line);
      if (!m) throw new Error(`kubeconfig: cannot read "${line}"`);
      const raw = (m[1] ?? '').trim();
      const key = /^["']/.test(raw) ? raw.slice(1, -1) : raw;
      i++;
      const value = m[2] ?? '';
      if (value !== '') map[key] = scalar(value);
      else {
        const next = lines[i] ?? '';
        const deeper = next !== '' && (indent(next) > level || (indent(next) === level && next.trimStart().startsWith('-')));
        map[key] = deeper ? block(indent(next)) : null;
      }
    }
    return map;
  }
  return block(indent(lines[0] ?? ''));
}

const obj = (y: Y | undefined): { [k: string]: Y } => (y && typeof y === 'object' && !Array.isArray(y) ? y : {});
const str = (y: Y | undefined): string | undefined => (typeof y === 'string' ? y : undefined);
const named = (list: Y | undefined, name: string): { [k: string]: Y } =>
  obj((Array.isArray(list) ? list : []).map(obj).find(e => e['name'] === name));
const b64 = (s: string | undefined): string | undefined => (s ? Buffer.from(s, 'base64').toString('utf8') : undefined);
const file = (p: string | undefined): string | undefined => (p ? readFileSync(p, 'utf8') : undefined);

/** the connection a kubeconfig's current context names (or `context`) */
export function connectionFromKubeconfig(
  text: string,
  o: { readonly namespace?: string; readonly context?: string } = {},
): Result<KubeConnection> {
  try {
    const cfg = obj(text.trimStart().startsWith('{') ? (JSON.parse(text) as Y) : parseSimpleYaml(text));
    const ctxName = o.context ?? str(cfg['current-context']) ?? '';
    const ctx = obj(named(cfg['contexts'], ctxName)['context']);
    const cluster = obj(named(cfg['clusters'], str(ctx['cluster']) ?? '')['cluster']);
    const user = obj(named(cfg['users'], str(ctx['user']) ?? '')['user']);
    const server = str(cluster['server']);
    if (!server)
      return err(new NoemaError('sandbox.failed', `kubeconfig: no cluster for the context ${ctxName}`, { params: { step: 'config' } }));
    const ca = b64(str(cluster['certificate-authority-data'])) ?? file(str(cluster['certificate-authority']));
    const cert = b64(str(user['client-certificate-data'])) ?? file(str(user['client-certificate']));
    const key = b64(str(user['client-key-data'])) ?? file(str(user['client-key']));
    const token = str(user['token']);
    return ok({
      server,
      namespace: o.namespace ?? str(ctx['namespace']) ?? 'default',
      ...(token ? { token } : {}),
      ...(ca ? { ca } : {}),
      ...(cert ? { cert } : {}),
      ...(key ? { key } : {}),
      ...(cluster['insecure-skip-tls-verify'] === true ? { insecure: true } : {}),
    });
  } catch (e) {
    return err(NoemaError.from(e, 'sandbox.failed'));
  }
}

const SA = '/var/run/secrets/kubernetes.io/serviceaccount';
/** the connection inside the cluster (the pod's ServiceAccount), or an error when the runner does not run in one */
export function inClusterConnection(
  env: { readonly KUBERNETES_SERVICE_HOST?: string | undefined; readonly KUBERNETES_SERVICE_PORT?: string | undefined },
  namespace?: string,
): Result<KubeConnection> {
  const host = env.KUBERNETES_SERVICE_HOST;
  const port = env.KUBERNETES_SERVICE_PORT ?? '443';
  if (!host)
    return err(
      new NoemaError('sandbox.failed', 'not in a Kubernetes cluster (KUBERNETES_SERVICE_HOST unset)', { params: { step: 'config' } }),
    );
  try {
    const token = readFileSync(`${SA}/token`, 'utf8').trim();
    const ca = readFileSync(`${SA}/ca.crt`, 'utf8');
    const ns = namespace ?? readFileSync(`${SA}/namespace`, 'utf8').trim();
    return ok({ server: `https://${host.includes(':') ? `[${host}]` : host}:${port}`, namespace: ns, token, ca });
  } catch (e) {
    return err(NoemaError.from(e, 'sandbox.failed'));
  }
}

/** calls to the API over node:https with the connection's CA, client certificate or token */
export function kubeHttps(c: KubeConnection, o: { readonly timeoutMs?: number } = {}): KubeHttp {
  const base = new URL(c.server);
  return (method, path, body, contentType = 'application/json') =>
    new Promise((resolve, reject) => {
      const data = body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8');
      const req = request(
        {
          protocol: base.protocol,
          hostname: base.hostname.replace(/^\[|\]$/g, ''),
          port: base.port || 443,
          method,
          path: (base.pathname.replace(/\/$/, '') || '') + path,
          headers: {
            accept: 'application/json',
            ...(c.token ? { authorization: `Bearer ${c.token}` } : {}),
            ...(data ? { 'content-type': contentType, 'content-length': String(data.length) } : {}),
          },
          ...(c.ca ? { ca: c.ca } : {}),
          ...(c.cert ? { cert: c.cert } : {}),
          ...(c.key ? { key: c.key } : {}),
          rejectUnauthorized: c.insecure !== true,
          timeout: o.timeoutMs ?? 15_000,
        },
        res => {
          const chunks: Buffer[] = [];
          res.on('data', (b: Buffer) => chunks.push(b));
          res.on('end', () => {
            resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') });
          });
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('the Kubernetes API did not answer in time')));
      req.on('error', reject);
      req.end(data);
    });
}

/** a WebSocket to the API (pods/exec, docs/adr/072 "Phase 4b"): the path with its query and the sub-protocols offered, in
    order → the socket after the 101 and the protocol the API chose, or the answer that refused it */
export type KubeUpgrade = (
  path: string,
  protocols: readonly string[],
) => Promise<
  | { readonly ok: true; readonly socket: Duplex; readonly head: Buffer; readonly protocol: string | null }
  | { readonly ok: false; readonly status: number; readonly text: string }
>;

/** WebSockets to the API over node:https with the connection's CA, client certificate or token */
export function kubeUpgrade(c: KubeConnection, o: { readonly timeoutMs?: number } = {}): KubeUpgrade {
  const base = new URL(c.server);
  return async (path, protocols) => {
    const r = await clientHandshake(
      upgradeVia(headers =>
        request({
          protocol: base.protocol,
          hostname: base.hostname.replace(/^\[|\]$/g, ''),
          port: base.port || 443,
          method: 'GET',
          path: (base.pathname.replace(/\/$/, '') || '') + path,
          headers: { ...headers, ...(c.token ? { authorization: `Bearer ${c.token}` } : {}) },
          ...(c.ca ? { ca: c.ca } : {}),
          ...(c.cert ? { cert: c.cert } : {}),
          ...(c.key ? { key: c.key } : {}),
          rejectUnauthorized: c.insecure !== true,
          timeout: o.timeoutMs ?? 15_000,
          agent: false,
        }),
      ),
      { protocols },
    );
    return 'socket' in r
      ? { ok: true, socket: r.socket, head: r.head, protocol: r.protocol }
      : { ok: false, status: r.status, text: r.body };
  };
}
