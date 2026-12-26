/**
 * The worker's LRS sender (plan S1-LRS, docs/adr/094): one POST of a batch of xAPI statements to `<endpoint>/statements`,
 * with HTTP Basic (the school's key and secret) and the X-Experience-API-Version header. It goes through the pinned fetch
 * (src/adapters/tool-http/pinned-fetch.ts): https on 443 to a public name only, connected to the address it checked, no
 * redirect followed; it gives up after `timeoutMs`. Only the status of the answer counts.
 */
import type { XapiStatement, XapiVersion } from '../../contracts/lrs.ts';
import type { LrsAnswer, LrsSender } from '../../ports/lrs.ts';
import type { ToolFetch } from '../tool-http/rest.ts';

export interface HttpLrsOptions {
  readonly fetch: ToolFetch;
  readonly timeoutMs?: number;
}

const basic = (key: string, secret: string): string => `Basic ${Buffer.from(`${key}:${secret}`, 'utf8').toString('base64')}`;

export function httpLrsSender(o: HttpLrsOptions): LrsSender {
  const timeoutMs = o.timeoutMs ?? 15_000;
  return {
    async send(
      endpoint: string,
      version: XapiVersion,
      key: string,
      secret: string,
      statements: readonly XapiStatement[],
    ): Promise<LrsAnswer> {
      const signal = AbortSignal.timeout(timeoutMs);
      try {
        const r = await o.fetch(`${endpoint.replace(/\/+$/, '')}/statements`, {
          method: 'POST',
          headers: {
            authorization: basic(key, secret),
            'content-type': 'application/json',
            'x-experience-api-version': version === '2.0.0' ? '2.0.0' : '1.0.3',
            'user-agent': 'noema-academy-lrs/1',
          },
          body: JSON.stringify(statements),
          signal,
        });
        return { status: r.status };
      } catch (e) {
        if (signal.aborted) return { error: 'timeout' };
        const m = e instanceof Error ? e.message : '';
        return { error: /private address|by name, not by address/.test(m) ? 'private_address' : 'unreachable' };
      }
    },
  };
}
