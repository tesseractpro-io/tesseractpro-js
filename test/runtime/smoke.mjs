#!/usr/bin/env node
// Runs the built package (dist/, ESM and CJS) on one runtime against a small
// local API and realtime server: a request, a retried 429, and a realtime
// subscription that receives one event.
//
//   node test/runtime/smoke.mjs node|bun|deno

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const runtime = process.argv[2];
const commands = {
  node: [process.execPath],
  bun: ['bun', 'run'],
  deno: ['deno', 'run', '--allow-net', '--allow-read', '--allow-env'],
};
if (!commands[runtime]) {
  console.error('usage: node test/runtime/smoke.mjs node|bun|deno');
  process.exit(2);
}

const KEY = 'tpro_smoke';
const USER = '5d2e8f1a-3b4c-4d5e-8f6a-7b8c9d0e1f2a';
const quote = {
  type: 'quote',
  v: 1,
  data: { market: 'btcusdt', price: 101873.5, change_24h_percent: 1.92, time: 1766059200123 },
};

const ws = new WebSocketServer({ port: 0, host: '127.0.0.1' });
await new Promise((done) => ws.once('listening', done));
ws.on('connection', (socket) => {
  socket.on('message', (data) => {
    for (const line of data.toString().split('\n').filter(Boolean)) {
      const command = JSON.parse(line);
      if (command.connect) {
        const ok = command.connect.token === 'rt-token';
        socket.send(
          JSON.stringify(
            ok
              ? { id: command.id, connect: { client: 'c1', version: '6.6.0' } }
              : { id: command.id, error: { code: 109, message: 'token expired' } },
          ),
        );
      } else if (command.subscribe) {
        socket.send(JSON.stringify({ id: command.id, subscribe: {} }));
        socket.send(JSON.stringify({ push: { channel: command.subscribe.channel, pub: { data: quote } } }));
      } else if (command.id) {
        socket.send(JSON.stringify({ id: command.id, [Object.keys(command).find((k) => k !== 'id')]: {} }));
      }
    }
  });
});

let limited = 0;
const http = createServer((req, res) => {
  const json = (status, body, headers = {}) => {
    res.writeHead(status, {
      'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json',
      'Request-Id': 'req_smoke',
      ...headers,
    });
    res.end(JSON.stringify(body));
  };
  if (req.headers.authorization !== `Bearer ${KEY}`)
    return json(401, {
      type: 'https://api.tesseractpro.io/problems/invalid-api-key',
      title: 'invalid',
      status: 401,
      code: 'invalid-api-key',
      request_id: 'req_smoke',
    });
  if (req.url === '/v1/me') {
    if (limited++ % 2 === 0)
      return json(
        429,
        {
          type: 'https://api.tesseractpro.io/problems/rate-limited',
          title: 'rate limited',
          status: 429,
          code: 'rate-limited',
          request_id: 'req_smoke',
        },
        { 'Retry-After': '0' },
      );
    return json(200, { user_id: USER, plan: 'pro', key: {}, rate_limits: {} });
  }
  if (req.url === '/v1/realtime/token' && req.method === 'POST' && req.headers['idempotency-key']) {
    return json(201, {
      token: 'rt-token',
      expires_at: '2026-12-18T10:30:00Z',
      websocket_url: `ws://127.0.0.1:${ws.address().port}`,
      channels: ['api_quotes:{market}'],
    });
  }
  json(404, {
    type: 'https://api.tesseractpro.io/problems/not-found',
    title: 'not found',
    status: 404,
    code: 'not-found',
    request_id: 'req_smoke',
  });
});
await new Promise((done) => http.listen(0, '127.0.0.1', done));

const [bin, ...args] = commands[runtime];
const child = spawn(bin, [...args, fileURLToPath(new URL('child.mjs', import.meta.url))], {
  env: { ...process.env, TESSERACTPRO_API_KEY: KEY, SMOKE_BASE_URL: `http://127.0.0.1:${http.address().port}/v1` },
  stdio: 'inherit',
});
const timer = setTimeout(() => child.kill(), 30_000);
const code = await new Promise((done) => child.on('close', done));
clearTimeout(timer);
http.close();
ws.close();
process.exit(code ?? 1);
