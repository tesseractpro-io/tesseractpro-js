import { readdirSync, readFileSync } from 'node:fs';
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

export interface OpenAPIOperation {
  operationId: string;
  parameters?: OpenAPIParameter[];
  requestBody?: { content: Record<string, { schema: { $ref: string } }> };
  responses: Record<string, { $ref?: string; content?: Record<string, { schema: { $ref: string } }> }>;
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

/** The fixtures of a schema: `spec/fixtures/<name>.json` or `spec/fixtures/events/<name>.json`. */
export function fixtures<T = unknown>(name: string, kind: 'rest' | 'events' = 'rest'): T[] {
  const dir = kind === 'rest' ? 'fixtures/' : 'fixtures/events/';
  return JSON.parse(readFileSync(new URL(`${dir}${name}.json`, specDir), 'utf8'));
}

export function fixture<T = unknown>(name: string, kind: 'rest' | 'events' = 'rest'): T {
  const [first] = fixtures<T>(name, kind);
  if (first === undefined) throw new Error(`no fixture for ${name}`);
  return first;
}

export function fixtureNames(kind: 'rest' | 'events'): string[] {
  const dir = new URL(kind === 'rest' ? 'fixtures/' : 'fixtures/events/', specDir);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length));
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
