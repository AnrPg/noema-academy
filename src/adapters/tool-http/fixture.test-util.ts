/// <reference types="node" />
/**
 * Answers of a tool's REST API for its tests, HAND-BUILT from the example responses of the vendor's official documentation
 * (docs/adr/057 "Tests"): Databricks, Microsoft Fabric and Palantir Foundry have no emulator a test could record, and Noema
 * has no account of theirs to record. Each fixture file says so in its "$comment" and lists the pages it was built from in
 * "sources"; its answers keep the documented fields and shapes, with names changed to fit a task.
 *
 * A file holds named states ("empty": a new account; "done": after the learner's work…), each a map of routes to answers; a
 * state lists only what changes from "empty". A route is "METHOD /path?query" on the file's host, or "METHOD host/path?query"
 * for another host; the query is written decoded, its keys sorted. A POST whose JSON body has a "statement" is routed
 * by it too: "POST /api/2.0/sql/statements statement=SELECT 1". A call with no route fails the test.
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import type { ToolFetch } from './rest.ts';

export interface FixtureAnswer {
  readonly status?: number;
  readonly body: unknown;
}
export interface DocFixture {
  readonly $comment: string;
  readonly sources: readonly string[];
  readonly host: string;
  readonly states: Readonly<Record<string, Readonly<Record<string, FixtureAnswer>>>>;
}

export const loadFixture = (url: URL): DocFixture => JSON.parse(fs.readFileSync(url, 'utf8')) as DocFixture;

/** the route of a call, as a fixture writes it */
export function routeOf(url: string, init: { readonly method: string; readonly body?: string }, defaultHost: string): string {
  const u = new URL(url);
  const q = [...u.searchParams.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => `${k}=${v}`);
  const where = (u.host === defaultHost ? '' : u.host) + decodeURIComponent(u.pathname) + (q.length ? '?' + q.join('&') : '');
  let extra = '';
  if (init.body && init.body.startsWith('{')) {
    const j = JSON.parse(init.body) as { statement?: unknown };
    if (typeof j.statement === 'string') extra = ` statement=${j.statement}`;
  }
  return `${init.method} ${where}${extra}`;
}

export interface FixtureFetch {
  readonly fetch: ToolFetch;
  /** the calls made, as routes */
  readonly routes: string[];
  /** every call's URL, headers and body, to look for a secret */
  readonly sent: string[];
  /** the account changes (the learner works) */
  setState(name: string): void;
}

export function fixtureFetch(f: DocFixture, state = 'empty'): FixtureFetch {
  let now = state;
  const routes: string[] = [];
  const sent: string[] = [];
  return {
    routes,
    sent,
    setState: s => {
      assert.ok(f.states[s], `the fixture has a state ${s}`);
      now = s;
    },
    fetch: (url, init) => {
      if (init.signal?.aborted) return Promise.reject(new Error('aborted'));
      assert.match(url, /^https:\/\//, 'https only');
      const route = routeOf(url, init, f.host);
      routes.push(route);
      sent.push(JSON.stringify({ url, init: { ...init, signal: undefined } }));
      const a = f.states[now]?.[route] ?? f.states.empty?.[route];
      assert.ok(a, `the fixture has no answer for ${route} (state ${now})`);
      const text = typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
      return Promise.resolve({ status: a.status ?? 200, text: () => Promise.resolve(text) });
    },
  };
}
