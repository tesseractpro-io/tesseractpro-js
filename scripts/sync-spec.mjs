#!/usr/bin/env node
// Copies the public API contract into spec/ and records its version in
// spec/VERSION, either from a checkout of the Tesseract Pro monorepo or from
// the published files (`<url>/openapi.yaml` and `<url>/asyncapi.yaml`).
//
//   node scripts/sync-spec.mjs <path to monorepo checkout>
//   node scripts/sync-spec.mjs https://api.tesseractpro.io/v1
//
// The files are copied verbatim with one exception: the local-development
// server entries are removed. The script checks that the result parses to the
// source document minus exactly those entries.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'yaml';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = process.argv[2];
if (!source) {
  console.error('usage: node scripts/sync-spec.mjs <path to monorepo checkout | published base URL>');
  process.exit(2);
}

const isLocalDevelopment = (server) =>
  typeof server?.description === 'string' && server.description.startsWith('Local development');

// Splits the top-level `servers:` block into entries and drops the entries
// whose text matches `drop`. `entryStart` recognises the first line of an entry.
function dropServers(text, entryStart, drop) {
  const lines = text.split('\n');
  const start = lines.indexOf('servers:');
  if (start < 0) throw new Error('no top-level servers block');
  let end = start + 1;
  while (end < lines.length && (lines[end] === '' || lines[end].startsWith(' '))) end++;
  while (lines[end - 1] === '') end--;
  const entries = [];
  for (let i = start + 1; i < end; i++) {
    if (entryStart.test(lines[i])) entries.push([]);
    if (entries.length === 0) throw new Error(`unexpected line in servers: ${lines[i]}`);
    entries[entries.length - 1].push(lines[i]);
  }
  const kept = entries.filter((entry) => !drop(entry.join('\n')));
  return [...lines.slice(0, start + 1), ...kept.flat(), ...lines.slice(end)].join('\n');
}

const dropText = (entry) => /description: Local development/.test(entry);

function syncOpenAPI(text) {
  const out = dropServers(text, /^ {2}- /, dropText);
  const expected = parse(text);
  expected.servers = expected.servers.filter((s) => !isLocalDevelopment(s));
  if (!isDeepStrictEqual(parse(out), expected))
    throw new Error('openapi: transformation changed more than the servers');
  return out;
}

function syncAsyncAPI(text) {
  const out = dropServers(text, /^ {2}\S/, dropText);
  const expected = parse(text);
  for (const [name, server] of Object.entries(expected.servers)) {
    if (isLocalDevelopment(server)) delete expected.servers[name];
  }
  if (!isDeepStrictEqual(parse(out), expected))
    throw new Error('asyncapi: transformation changed more than the servers');
  return out;
}

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

let openapiText;
let asyncapiText;
let origin;
if (/^https?:\/\//.test(source)) {
  const base = source.replace(/\/+$/, '');
  [openapiText, asyncapiText] = await Promise.all([
    fetchText(`${base}/openapi.yaml`),
    fetchText(`${base}/asyncapi.yaml`),
  ]);
  origin = `${base} (openapi.yaml, asyncapi.yaml)`;
} else {
  openapiText = readFileSync(join(source, 'api/openapi/v1.yaml'), 'utf8');
  asyncapiText = readFileSync(join(source, 'api/asyncapi/v1.yaml'), 'utf8');
  const commit = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  origin = `tesseractpro-io/tesseractpro@${commit} (api/openapi/v1.yaml, api/asyncapi/v1.yaml)`;
}
const openapi = syncOpenAPI(openapiText);
const asyncapi = syncAsyncAPI(asyncapiText);

writeFileSync(join(root, 'spec/openapi.yaml'), openapi);
writeFileSync(join(root, 'spec/asyncapi.yaml'), asyncapi);
writeFileSync(
  join(root, 'spec/VERSION'),
  [
    `openapi ${parse(openapi).info.version}`,
    `asyncapi ${parse(asyncapi).info.version}`,
    `source ${origin}`,
    'transformation: the local-development server entries are removed; everything else is verbatim',
    '',
  ].join('\n'),
);
console.log(`spec synced from ${origin}`);
