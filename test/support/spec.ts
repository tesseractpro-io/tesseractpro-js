import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import { parse } from 'yaml';

// ajv-formats ships CommonJS with a default export.
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;

const specDir = new URL('../../spec/', import.meta.url);

export interface OpenAPIParameter {
  name: string;
  in: 'path' | 'query' | 'header';
  required?: boolean;
  explode?: boolean;
  schema: Record<string, unknown>;
  $ref?: string;
}

export interface OpenAPIResponse {
  $ref?: string;
  content?: Record<string, MediaType>;
}

export interface OpenAPIOperation {
  operationId: string;
  parameters?: OpenAPIParameter[];
  requestBody?: { content: Record<string, MediaType> };
  responses: Record<string, OpenAPIResponse>;
}

export interface MediaType {
  schema: { $ref: string };
  example?: unknown;
  examples?: Record<string, { $ref: string } | { value: unknown }>;
}

export const openapi = parse(readFileSync(new URL('openapi.yaml', specDir), 'utf8'));
export const asyncapi = parse(readFileSync(new URL('asyncapi.yaml', specDir), 'utf8'));

// The ids place the documents as in the monorepo, so the AsyncAPI document's
// `../openapi/v1.yaml#…` references resolve.
const OPENAPI_ID = 'https://spec.invalid/openapi/v1.yaml';
const ASYNCAPI_ID = 'https://spec.invalid/asyncapi/v1.yaml';

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema({ ...openapi, $id: OPENAPI_ID });
ajv.addSchema({ ...asyncapi, $id: ASYNCAPI_ID });

const cache = new Map<string, ValidateFunction>();

function validator(ref: string): ValidateFunction {
  let fn = cache.get(ref);
  if (!fn) {
    fn = ajv.getSchema(ref);
    if (!fn) throw new Error(`no schema ${ref}`);
    cache.set(ref, fn);
  }
  return fn;
}

/** Validates against a JSON pointer into the OpenAPI document (`#/components/schemas/Market`); returns the errors. */
export function openapiErrors(pointer: string, value: unknown): string[] {
  const fn = validator(OPENAPI_ID + pointer);
  return fn(value) ? [] : (fn.errors ?? []).map((e) => `${e.instancePath} ${e.message}`);
}

/** Validates against a JSON pointer into the AsyncAPI document. */
export function asyncapiErrors(pointer: string, value: unknown): string[] {
  const fn = validator(ASYNCAPI_ID + pointer);
  return fn(value) ? [] : (fn.errors ?? []).map((e) => `${e.instancePath} ${e.message}`);
}

/** Resolves a local `$ref` of the OpenAPI document. */
export function resolve<T>(node: T | { $ref: string }): T {
  if (typeof node === 'object' && node !== null && '$ref' in node && typeof node.$ref === 'string') {
    let target: unknown = openapi;
    for (const part of node.$ref.replace(/^#\//, '').split('/')) {
      target = (target as Record<string, unknown>)[part];
    }
    return target as T;
  }
  return node as T;
}

export interface SpecOperation {
  method: string;
  path: string;
  operation: OpenAPIOperation;
}

export const operations: SpecOperation[] = Object.entries(
  openapi.paths as Record<string, Record<string, OpenAPIOperation>>,
).flatMap(([path, item]) => Object.entries(item).map(([method, operation]) => ({ method, path, operation })));

// Payloads: the examples of the contract, plus the extra cases in spec/fixtures/.
//
// Contract examples are taken from the 2xx responses and request bodies of every
// operation, the `example`/`examples` of every schema and the examples of every
// realtime message. Each is also walked down its schema, so the objects nested in
// an example (a `Candle` in a `CandlePage`, the `Origin` of an event) count as
// examples of their own schemas. spec/fixtures/ holds hand-written cases the
// contract examples do not show, such as null branches.

export type PayloadKind = 'rest' | 'events';
type Schema = Record<string, unknown> & {
  $ref?: string;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
  items?: Schema;
  properties?: Record<string, Schema>;
  additionalProperties?: Schema | boolean;
};

const documents = { rest: openapi, events: asyncapi };
const errorsOf = { rest: openapiErrors, events: asyncapiErrors };
const examples = new Map<string, unknown[]>();

function addExample(kind: PayloadKind, name: string, value: unknown): void {
  const list = examples.get(`${kind}:${name}`) ?? [];
  if (!list.some((v) => JSON.stringify(v) === JSON.stringify(value))) list.push(value);
  examples.set(`${kind}:${name}`, list);
}

function refTarget(kind: PayloadKind, ref: string): [PayloadKind, string] | undefined {
  const local = /^#\/components\/schemas\/(\w+)$/.exec(ref);
  if (local?.[1]) return [kind, local[1]];
  const shared = /^\.\.\/openapi\/v1\.yaml#\/components\/schemas\/(\w+)$/.exec(ref);
  return shared?.[1] ? ['rest', shared[1]] : undefined;
}

function walk(kind: PayloadKind, schema: Schema, value: unknown): void {
  if (value === null || value === undefined) return;
  if (schema.$ref) {
    const target = refTarget(kind, schema.$ref);
    if (!target) return;
    addExample(target[0], target[1], value);
    walk(target[0], documents[target[0]].components.schemas[target[1]], value);
    return;
  }
  for (const part of schema.allOf ?? []) walk(kind, part, value);
  for (const branch of [...(schema.oneOf ?? []), ...(schema.anyOf ?? [])]) {
    const target = branch.$ref ? refTarget(kind, branch.$ref) : undefined;
    if (target && errorsOf[target[0]](`#/components/schemas/${target[1]}`, value).length === 0) {
      walk(kind, branch, value);
    }
  }
  if (Array.isArray(value) && schema.items) for (const item of value) walk(kind, schema.items, item);
  if (schema.properties && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, property] of Object.entries(schema.properties)) {
      if (key in value) walk(kind, property, (value as Record<string, unknown>)[key]);
    }
  }
  const entry = schema.additionalProperties;
  if (typeof entry === 'object' && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, item] of Object.entries(value)) if (!schema.properties?.[key]) walk(kind, entry, item);
  }
}

function mediaExamples(media: MediaType | undefined): unknown[] {
  if (!media) return [];
  const named = Object.values(media.examples ?? {}).map((e) =>
    'value' in e ? e.value : resolve<{ value: unknown }>(e).value,
  );
  return media.example === undefined ? named : [media.example, ...named];
}

/** The examples of an operation's success response. */
export function responseExample<T = unknown>(operationId: string): T | undefined {
  const op = operations.find((o) => o.operation.operationId === operationId)?.operation;
  if (!op) throw new Error(`unknown operation ${operationId}`);
  const status = Object.keys(op.responses).find((s) => s.startsWith('2'));
  return mediaExamples(op.responses[status ?? '']?.content?.['application/json'])[0] as T | undefined;
}

{
  const roots: [PayloadKind, Schema, unknown][] = [];
  for (const { operation } of operations) {
    const media = [
      operation.requestBody?.content['application/json'],
      ...Object.entries(operation.responses)
        .filter(([status]) => status.startsWith('2'))
        .map(([, response]) => response.content?.['application/json']),
    ];
    for (const m of media) for (const value of mediaExamples(m)) if (m) roots.push(['rest', m.schema, value]);
  }
  // Error responses: the problem examples, such as the reason of a rejected order.
  for (const response of Object.values(openapi.components.responses as Record<string, OpenAPIResponse>)) {
    const m = response.content?.['application/problem+json'];
    for (const value of mediaExamples(m)) if (m) roots.push(['rest', m.schema, value]);
  }
  for (const kind of ['rest', 'events'] as const) {
    for (const [name, schema] of Object.entries(documents[kind].components.schemas as Record<string, Schema>)) {
      const values = [
        ...(schema.example === undefined ? [] : [schema.example]),
        ...((schema.examples as unknown[]) ?? []),
      ];
      for (const value of values) roots.push([kind, { $ref: `#/components/schemas/${name}` }, value]);
    }
  }
  type Message = { payload: Schema; examples?: { payload: unknown }[] };
  for (const message of Object.values(asyncapi.components.messages as Record<string, Message>)) {
    for (const example of message.examples ?? []) roots.push(['events', message.payload, example.payload]);
  }
  // Direct examples first, so the first example of a schema is one written for it.
  for (const [kind, schema, value] of roots) {
    const target = schema.$ref ? refTarget(kind, schema.$ref) : undefined;
    if (target) addExample(target[0], target[1], value);
  }
  for (const [kind, schema, value] of roots) walk(kind, schema, value);
}

/** The examples the contract gives for a schema, directly or nested in a larger example. */
export function contractExamples<T = unknown>(name: string, kind: PayloadKind = 'rest'): T[] {
  return (examples.get(`${kind}:${name}`) ?? []) as T[];
}

/** The hand-written extra cases of a schema in spec/fixtures/. */
export function extraFixtures<T = unknown>(name: string, kind: PayloadKind = 'rest'): T[] {
  const file = new URL(`${kind === 'rest' ? 'fixtures/' : 'fixtures/events/'}${name}.json`, specDir);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
}

export function extraFixtureNames(kind: PayloadKind): string[] {
  const dir = new URL(kind === 'rest' ? 'fixtures/' : 'fixtures/events/', specDir);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length));
}

/** Every payload of a schema: the contract's examples first, then the extra cases. */
export function fixtures<T = unknown>(name: string, kind: PayloadKind = 'rest'): T[] {
  return [...contractExamples<T>(name, kind), ...extraFixtures<T>(name, kind)];
}

export function fixture<T = unknown>(name: string, kind: PayloadKind = 'rest'): T {
  const [first] = fixtures<T>(name, kind);
  if (first === undefined) throw new Error(`no fixture for ${name}`);
  return first;
}
