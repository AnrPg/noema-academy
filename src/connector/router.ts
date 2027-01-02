/* The MCP router: Streamable HTTP, stateless, JSON responses (POST /mcp), the OAuth protected-resource metadata the
   clients discover the sign-in from, and JSON-RPC dispatch to the tools and prompts. POST /mcp/compact is the same server
   with the compact tool list (listing.ts) for clients that cap the size of tool definitions (OpenAI Codex). */
import { trimSlash, type ConnectorEnv } from './env.ts';
import { PROMPTS } from './prompts.ts';
import { INSTRUCTIONS, PROTOCOLS, SERVER_INFO } from './protocol.ts';
import { currentUser, Supabase, SupabaseError, type AuthUser } from './services/supabase.ts';
import { listed } from './listing.ts';
import { fail, type Args, type Tool, type ToolContext, type ToolResult } from './tool.ts';
import { message, rec } from './util.ts';
import { checkArgs } from './validate.ts';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-expose-headers': 'www-authenticate',
};

const J = (obj: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(obj === null ? null : JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...CORS, ...headers } });

interface RpcMessage {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: { protocolVersion?: unknown; name?: unknown; arguments?: unknown };
}
/** a JSON-RPC message is an object; anything else is an invalid request */
const asMessage = (raw: unknown): RpcMessage | null => (raw !== null && typeof raw === 'object' ? raw : null);
type RpcReply = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

export interface Router {
  handler(req: Request): Promise<Response>;
  /** One JSON-RPC message for a signed-in user (tests call it directly); compact: as /mcp/compact answers it. */
  dispatch(m: unknown, ctx: () => ToolContext, compact?: boolean): Promise<RpcReply | null>;
}

/** how the scope question of a corpus starts (features/corpus/domain/corpus.ts scopeQuestion) */
export const SCOPE_MARK = '❓ SCOPE NEEDED';

/** Run a tool: its arguments checked against its schema first. */
export async function callTool(tool: Tool, args: unknown, ctx: ToolContext): Promise<ToolResult> {
  const c = checkArgs(tool.definition.inputSchema, args ?? {});
  // a refusal of the arguments gets the tool's after too: its description no longer says what to do next
  if (!c.ok) return withAfter(tool, fail(`Invalid arguments for ${tool.definition.name}:\n- ${c.problems.join('\n- ')}`), rec(args));
  return withAfter(tool, await tool.handler(c.value, ctx), c.value);
}

/** the path of the compact endpoint (listing.ts) */
export const COMPACT_PATH = '/mcp/compact';

/** an answer of the compact endpoint: the tool's text that its compact definition left out, as a content item of its own
 *  after the answer (a JSON answer stays parseable; the scope question of a corpus stays the only answer) */
export function withMore(more: string, r: ToolResult): ToolResult {
  const first = r.content[0];
  if (!more || (first?.type === 'text' && first.text.startsWith(SCOPE_MARK))) return r;
  return { ...r, content: [...r.content, { type: 'text', text: 'About this tool: ' + more }] };
}

/** a tool's answer with its "after" sentences (what to do with it), moved out of the description every turn carries */
export function withAfter(tool: Tool, r: ToolResult, args: Args = {}): ToolResult {
  const first = r.content[0];
  // a JSON answer stays JSON: a client or a script may parse it
  if (!tool.after || first?.type !== 'text' || /^\s*[[{]/.test(first.text)) return r;
  // the scope question of a corpus is the ONLY answer while the learner has not answered it (docs/CORPUS_ROADMAP.md §1)
  if (first.text.startsWith(SCOPE_MARK)) return r;
  if (tool.afterIf && !tool.afterIf(args, first.text)) return r;
  return { ...r, content: [{ ...first, text: `${first.text}\n\n(${tool.definition.name}) ${tool.after}` }, ...r.content.slice(1)] };
}

export function createRouter(env: ConnectorEnv, tools: readonly Tool[], context: (token: string, user: AuthUser) => ToolContext): Router {
  const site = trimSlash(env.config.siteUrl);
  // the protected-resource metadata of an endpoint (/mcp or /mcp/compact): the same sign-in, its own resource
  const prm = (path: string) => ({
    resource: site + path,
    authorization_servers: [trimSlash(env.config.supabaseUrl) + '/auth/v1'],
    bearer_methods_supported: ['header'],
    scopes_supported: ['openid', 'email', 'profile'],
    resource_name: 'noema-academy',
    resource_documentation: env.config.siteUrl,
  });
  const challenge = (path: string) => ({
    'www-authenticate': `Bearer resource_metadata="${site}/.well-known/oauth-protected-resource${path}"`,
  });
  const definitions = tools.map(t => t.definition);
  const compactList = tools.map(listed);
  const compactDefinitions = compactList.map(l => l.definition);
  const moreOf = new Map(compactList.map(l => [l.definition.name, l.more]));
  const byName = new Map(tools.map(t => [t.definition.name, t]));

  async function dispatch(raw: unknown, ctx: () => ToolContext, compact = false): Promise<RpcReply | null> {
    const m = asMessage(raw);
    if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string')
      return { jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32600, message: 'Invalid request' } };
    const isNote = m.id === undefined || m.id === null;
    const id = m.id ?? null;
    const ok = (result: unknown): RpcReply | null => (isNote ? null : { jsonrpc: '2.0', id, result });
    try {
      switch (m.method) {
        case 'initialize': {
          const want = m.params?.protocolVersion;
          const version = typeof want === 'string' && (PROTOCOLS as readonly string[]).includes(want) ? want : PROTOCOLS[0];
          return ok({
            protocolVersion: version,
            capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
            serverInfo: SERVER_INFO,
            instructions: INSTRUCTIONS,
          });
        }
        case 'notifications/initialized':
        case 'notifications/cancelled':
          return null;
        case 'ping':
          return ok({});
        case 'tools/list':
          return ok({ tools: compact ? compactDefinitions : definitions });
        case 'tools/call': {
          const t = byName.get(String(m.params?.name));
          if (!t) return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown tool: ' + String(m.params?.name) } };
          const r = await callTool(t, m.params?.arguments, ctx());
          return ok(compact ? withMore(moreOf.get(t.definition.name) ?? '', r) : r);
        }
        case 'resources/list':
          return ok({ resources: [] });
        case 'prompts/list':
          return ok({ prompts: PROMPTS.map(({ name, title, description, arguments: a }) => ({ name, title, description, arguments: a })) });
        case 'prompts/get': {
          const pr = PROMPTS.find(x => x.name === m.params?.name);
          if (!pr) return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown prompt: ' + String(m.params?.name) } };
          const a = m.params?.arguments;
          return ok({
            description: pr.description,
            messages: [{ role: 'user', content: { type: 'text', text: pr.text(a && typeof a === 'object' ? a : {}) } }],
          });
        }
        default:
          return isNote ? null : { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + m.method } };
      }
    } catch (e) {
      return isNote ? null : { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: '❌ ' + message(e) }], isError: true } };
    }
  }

  async function handler(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const path = url.pathname.replace(/\/+$/, '');
    const compact = path.endsWith(COMPACT_PATH);
    const endpoint = compact ? COMPACT_PATH : '/mcp';
    if (path.startsWith('/.well-known/oauth-protected-resource')) return J(prm(endpoint));
    if (req.method === 'GET' || req.method === 'DELETE')
      return new Response('noema-academy MCP endpoint: POST JSON-RPC (Streamable HTTP).', {
        status: 405,
        headers: { allow: 'POST', ...CORS },
      });
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: CORS });
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    const unauth = (): Response =>
      J(
        { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Sign in to noema-academy: authorization required' } },
        401,
        challenge(endpoint),
      );
    if (!token) return unauth();
    let user: AuthUser | null;
    try {
      user = await currentUser(new Supabase(env.config, token, env.fetch));
    } catch (e) {
      return J(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32603, message: 'Auth check failed: ' + (e instanceof SupabaseError ? e.message : message(e)) },
        },
        502,
      );
    }
    if (!user) return unauth();
    let msg: unknown;
    try {
      msg = await req.json();
    } catch {
      return J({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
    }
    const batch = Array.isArray(msg) ? (msg as unknown[]) : [msg];
    const signed = user;
    let made: ToolContext | null = null;
    const ctx = (): ToolContext => (made ??= context(token, signed));
    const out = (await Promise.all(batch.map(m => dispatch(m, ctx, compact)))).filter((x): x is RpcReply => x !== null);
    if (!out.length) return new Response(null, { status: 202, headers: CORS });
    return J(Array.isArray(msg) ? out : out[0]);
  }

  return { handler, dispatch };
}
