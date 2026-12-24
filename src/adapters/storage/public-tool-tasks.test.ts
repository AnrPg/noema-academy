/// <reference types="node" />
/** The published tool tasks: the contract on memory and on Supabase Storage's public bucket (a fake one), and its URL. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toolTaskSourceContract } from '../../ports/contract/tool-task-source.contract.ts';
import { memoryToolTasks, publicToolTasks } from './public-tool-tasks.ts';

const BASE = 'https://project.supabase.co/storage/v1/object/public/noema-public';

const storage = (packs: Readonly<Record<string, unknown>>, urls: string[] = []) =>
  publicToolTasks({
    baseUrl: BASE + '/',
    fetch: url => {
      urls.push(url);
      const key = url.slice(BASE.length + 1).replace(/\.json$/, '');
      return Promise.resolve(
        Object.prototype.hasOwnProperty.call(packs, key)
          ? { status: 200, text: () => Promise.resolve(JSON.stringify(packs[key])) }
          : { status: 400, text: () => Promise.resolve('{"statusCode":"404","error":"not_found","message":"Object not found"}') },
      );
    },
  });

toolTaskSourceContract('memory', memoryToolTasks);
toolTaskSourceContract('Supabase Storage (public bucket, fake)', p => storage(p));

test('the public pack’s URL is built from the checked publisher and subject only; a failing store is an error', async () => {
  const urls: string[] = [];
  await storage({}, urls).find({ publisher: '0f8fad5b-d9cb-469f-a165-70867728950e', subject: 'data-eng', activityId: 'a' });
  assert.deepEqual(urls, [`${BASE}/0f8fad5b-d9cb-469f-a165-70867728950e/data-eng.json`]);
  const down = publicToolTasks({ baseUrl: BASE, fetch: () => Promise.reject(new Error('down')) });
  const r = await down.find({ publisher: '0f8fad5b-d9cb-469f-a165-70867728950e', subject: 'data-eng', activityId: 'a' });
  assert.ok(!r.ok && r.error.code === 'dependency.unavailable');
});
