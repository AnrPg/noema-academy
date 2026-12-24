/// <reference types="node" />
/** The fetch adapter of the Web port against a local server (the Web contract). */
import { after, before } from 'node:test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { webContract } from '../../ports/contract/web.contract.ts';
import { fetchWeb } from './fetch-web.ts';

let server: Server,
  base = '';
const slow: { end(): void }[] = [];
before(async () => {
  server = createServer((req, res) => {
    const ua = req.headers['user-agent'] ?? '';
    const send = (status: number, type: string, body: string | Uint8Array, h: Record<string, string> = {}): void => {
      res.writeHead(status, { 'content-type': type, 'x-ua': ua, ...h });
      res.end(body);
    };
    if (req.url === '/hello') send(200, 'text/plain', 'hello', { 'X-Answer': '42' });
    else if (req.url === '/data') send(200, 'application/json', '{"a":[1,2]}');
    else if (req.url === '/bytes') send(200, 'application/octet-stream', new Uint8Array([0, 1, 2, 255]));
    else if (req.url === '/moved') send(302, 'text/plain', '', { location: '/hello' });
    else if (req.url === '/slow') slow.push(res);
    else send(404, 'text/plain', 'no');
  });
  await new Promise<void>(res => server.listen(0, '127.0.0.1', res));
  base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});
after(() => {
  for (const r of slow) r.end();
  server.closeAllConnections();
  server.close();
});

webContract('fetch', () => ({ web: fetchWeb(() => (url, init) => fetch(url, init)), base }));
