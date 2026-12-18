import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EVENT_TYPES, VERSION } from '../src/index.js';
import {
  asyncapi,
  asyncapiErrors,
  contractExamples,
  extraFixtureNames,
  fixtures,
  openapi,
  openapiErrors,
  operations,
  responseExample,
} from './support/spec.js';

describe('contract examples', () => {
  const schemas = Object.keys(openapi.components.schemas);
  const eventSchemas = Object.keys(asyncapi.components.schemas);

  it('exist for every success response and request body', () => {
    for (const { operation } of operations) {
      const success = Object.entries(operation.responses).find(([status]) => status.startsWith('2'));
      if (success?.[1].content) expect(responseExample(operation.operationId), operation.operationId).toBeDefined();
      const body = operation.requestBody?.content['application/json'];
      if (body) expect(body.example ?? body.examples, operation.operationId).toBeDefined();
    }
  });

  it('exist for every message', () => {
    for (const [name, message] of Object.entries(
      asyncapi.components.messages as Record<string, { examples?: unknown[] }>,
    )) {
      expect(message.examples?.length, name).toBeGreaterThan(0);
    }
  });

  it('cover every schema of both documents', () => {
    expect(schemas.filter((name) => contractExamples(name).length === 0)).toEqual([]);
    expect(eventSchemas.filter((name) => contractExamples(name, 'events').length === 0)).toEqual([]);
  });

  it('are extended only by spec/fixtures/ files of known schemas', () => {
    expect(extraFixtureNames('rest').filter((name) => !schemas.includes(name))).toEqual([]);
    expect(extraFixtureNames('events').filter((name) => !eventSchemas.includes(name))).toEqual([]);
  });

  for (const name of schemas) {
    it(`${name} examples and fixtures validate`, () => {
      for (const value of fixtures(name)) expect(openapiErrors(`#/components/schemas/${name}`, value)).toEqual([]);
    });
  }

  for (const name of eventSchemas) {
    it(`event ${name} examples and fixtures validate`, () => {
      for (const value of fixtures(name, 'events')) {
        expect(asyncapiErrors(`#/components/schemas/${name}`, value)).toEqual([]);
      }
    });
  }
});

describe('realtime contract', () => {
  type Message = { name: string; payload: { $ref: string } };
  const messageRef = (ref: string): Message =>
    asyncapi.components.messages[ref.slice(ref.lastIndexOf('/') + 1)] as Message;

  it('covers every channel with the event types of its messages', () => {
    const channels = asyncapi.channels as Record<string, { messages: Record<string, { $ref: string }> }>;
    const fromSpec = Object.fromEntries(
      Object.entries(channels).map(([name, channel]) => [
        name,
        Object.values(channel.messages).map((m) => messageRef(m.$ref).name),
      ]),
    );
    expect(EVENT_TYPES).toEqual(fromSpec);
  });

  it('names each event as its envelope type', () => {
    for (const message of Object.values(asyncapi.components.messages as Record<string, Message>)) {
      const envelope =
        asyncapi.components.schemas[message.payload.$ref.slice(message.payload.$ref.lastIndexOf('/') + 1)];
      const type = envelope.properties.type;
      expect(type.const !== undefined ? [type.const] : type.enum).toContain(message.name);
    }
  });

  it('validates the examples of the spec', () => {
    for (const [name, message] of Object.entries(
      asyncapi.components.messages as Record<string, Message & { examples?: { payload: unknown }[] }>,
    )) {
      for (const example of message.examples ?? []) {
        expect(asyncapiErrors(message.payload.$ref, example.payload), name).toEqual([]);
      }
    }
  });
});

describe('package', () => {
  it('records the spec version it was built from', () => {
    const version = readFileSync(new URL('../spec/VERSION', import.meta.url), 'utf8');
    expect(version).toContain(`openapi ${openapi.info.version}`);
    expect(version).toContain(`asyncapi ${asyncapi.info.version}`);
  });

  it('reports the version of package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(VERSION).toBe(pkg.version);
  });
});
