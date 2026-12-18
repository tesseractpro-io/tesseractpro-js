import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  fixture,
  type OpenAPIOperation,
  type OpenAPIParameter,
  openapiErrors,
  operations,
  resolve,
  type SpecOperation,
} from './spec.js';

/**
 * An HTTP server built from spec/openapi.yaml. It routes by the spec's paths,
 * validates every request (path, query, headers, body) and every response
 * against the spec, and answers with the fixtures of the response schema unless
 * a test queued a response for the operation. Contract violations are collected
 * in `violations`; tests assert it stays empty.
 */

export interface RecordedRequest {
  operationId: string;
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingMessage['headers'];
  body: unknown;
}

export interface QueuedResponse {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** Milliseconds to wait before answering. */
  delay?: number;
  /** Close the connection without answering. */
  drop?: boolean;
  /** Skip the response check: stands for an answer from something in front of the API, such as a proxy. */
  outsideSpec?: boolean;
}

export const API_KEY = 'tpro_test0000000000000000000000000000000000000';

interface Route extends SpecOperation {
  pattern: RegExp;
  names: string[];
}

const routes: Route[] = operations.map((op) => {
  const names: string[] = [];
  const pattern = new RegExp(
    `^/v1${op.path.replace(/\{(\w+)\}/g, (_, name: string) => {
      names.push(name);
      return '([^/]+)';
    })}$`,
  );
  return { ...op, pattern, names };
});

function problem(status: number, code: string, detail: string, requestId: string) {
  return {
    type: `https://api.tesseractpro.io/problems/${code}`,
    title: detail,
    status,
    code,
    request_id: requestId,
  };
}

function schemaName(ref: string): string {
  return ref.slice(ref.lastIndexOf('/') + 1);
}

function successStatus(op: OpenAPIOperation): number {
  const status = Object.keys(op.responses).find((s) => s.startsWith('2'));
  if (!status) throw new Error(`${op.operationId} has no 2xx response`);
  return Number(status);
}

function coerce(raw: string, schema: Record<string, unknown>): unknown {
  const resolved = resolve<Record<string, unknown>>(schema);
  if (resolved.type === 'integer' || resolved.type === 'number') {
    return /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
  }
  if (resolved.type === 'array') return raw.split(',');
  return raw;
}

export class MockServer {
  readonly requests: RecordedRequest[] = [];
  readonly violations: string[] = [];
  readonly #queues = new Map<string, QueuedResponse[]>();
  #server = createServer((req, res) => {
    this.#handle(req, res).catch((error: unknown) => {
      this.violations.push(`mock server failure: ${String(error)}`);
      res.statusCode = 500;
      res.end();
    });
  });
  #requestCount = 0;

  static async start(): Promise<MockServer> {
    const mock = new MockServer();
    await new Promise<void>((done) => mock.#server.listen(0, '127.0.0.1', done));
    return mock;
  }

  get baseUrl(): string {
    const { port } = this.#server.address() as AddressInfo;
    return `http://127.0.0.1:${port}/v1`;
  }

  /** Answers the next requests of `operationId` with these responses, in order. */
  enqueue(operationId: string, ...responses: QueuedResponse[]): void {
    if (!routes.some((r) => r.operation.operationId === operationId))
      throw new Error(`unknown operation ${operationId}`);
    this.#queues.set(operationId, [...(this.#queues.get(operationId) ?? []), ...responses]);
  }

  /** A problem response of the spec's shape. */
  problem(status: number, code: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
    return { status, body: { ...problem(status, code, code, 'req_test'), ...extra }, headers };
  }

  reset(): void {
    this.requests.length = 0;
    this.violations.length = 0;
    this.#queues.clear();
  }

  close(): Promise<void> {
    this.#server.closeAllConnections();
    return new Promise((done) => this.#server.close(() => done()));
  }

  async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const requestId = `req_${++this.#requestCount}`;
    const url = new URL(req.url ?? '/', 'http://localhost');
    const method = (req.method ?? 'GET').toLowerCase();
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');

    const route = routes.find((r) => r.method === method && r.pattern.test(url.pathname));
    const match = route?.pattern.exec(url.pathname);
    if (!route || !match) {
      this.violations.push(`no operation for ${method.toUpperCase()} ${url.pathname}`);
      return this.#send(undefined, res, 404, problem(404, 'not-found', 'no route', requestId), {}, requestId);
    }
    const op = route.operation;
    const body = raw === '' ? undefined : JSON.parse(raw);
    this.requests.push({
      operationId: op.operationId,
      method,
      path: url.pathname,
      query: url.searchParams,
      headers: req.headers,
      body,
    });

    if (req.headers.authorization !== `Bearer ${API_KEY}`) {
      return this.#send(route, res, 401, problem(401, 'invalid-api-key', 'invalid key', requestId), {}, requestId);
    }
    const errors = this.#validateRequest(route, match, url.searchParams, req.headers, body);
    if (errors.length > 0) {
      this.violations.push(...errors.map((e) => `${op.operationId} request: ${e}`));
      return this.#send(route, res, 400, problem(400, 'invalid-request', errors.join('; '), requestId), {}, requestId);
    }

    const queued = this.#queues.get(op.operationId)?.shift();
    if (queued?.delay) await new Promise((done) => setTimeout(done, queued.delay));
    if (queued?.drop) {
      req.socket.destroy();
      return;
    }
    if (queued) {
      return this.#send(
        queued.outsideSpec ? undefined : route,
        res,
        queued.status,
        queued.body,
        queued.headers ?? {},
        requestId,
      );
    }

    const status = successStatus(op);
    const content = op.responses[String(status)]?.content?.['application/json'];
    const headers: Record<string, string> = {};
    if (
      ['getLayout', 'getChart', 'updateChart', 'getDrawing', 'updateDrawing', 'createDrawing'].includes(op.operationId)
    ) {
      headers.ETag = '"v1"';
    }
    return this.#send(
      route,
      res,
      status,
      content ? fixture(schemaName(content.schema.$ref)) : undefined,
      headers,
      requestId,
    );
  }

  #validateRequest(
    route: Route,
    match: RegExpExecArray,
    query: URLSearchParams,
    headers: IncomingMessage['headers'],
    body: unknown,
  ): string[] {
    const errors: string[] = [];
    const params = (route.operation.parameters ?? []).map((p) => resolve<OpenAPIParameter>(p));
    const known = new Set(params.filter((p) => p.in === 'query').map((p) => p.name));
    for (const name of query.keys()) if (!known.has(name)) errors.push(`unknown query parameter ${name}`);

    for (const param of params) {
      let raw: string | undefined;
      if (param.in === 'path') raw = decodeURIComponent(match[route.names.indexOf(param.name) + 1] ?? '');
      if (param.in === 'query') raw = query.get(param.name) ?? undefined;
      if (param.in === 'header') {
        const value = headers[param.name.toLowerCase()];
        raw = Array.isArray(value) ? value.join(',') : value;
      }
      if (raw === undefined) {
        if (param.required) errors.push(`missing ${param.in} parameter ${param.name}`);
        continue;
      }
      const pointer = typeof param.schema.$ref === 'string' ? param.schema.$ref : undefined;
      const value = coerce(raw, param.schema);
      const problems = pointer ? openapiErrors(pointer, value) : inlineErrors(param.schema, value);
      for (const p of problems) errors.push(`${param.in} parameter ${param.name}: ${p}`);
    }

    const content = route.operation.requestBody?.content['application/json'];
    if (content) {
      if (headers['content-type'] !== 'application/json') errors.push('content-type is not application/json');
      if (body === undefined) errors.push('missing body');
      else for (const p of openapiErrors(content.schema.$ref, body)) errors.push(`body: ${p}`);
    } else if (body !== undefined) {
      errors.push('unexpected body');
    }
    return errors;
  }

  #send(
    route: Route | undefined,
    res: ServerResponse,
    status: number,
    body: unknown,
    headers: Record<string, string>,
    requestId: string,
  ): void {
    if (route) {
      const declared = resolve(route.operation.responses[String(status)] ?? { $ref: '' });
      if (!route.operation.responses[String(status)]) {
        this.violations.push(`${route.operation.operationId} has no ${status} response in the spec`);
      } else {
        const content = declared.content?.['application/json'] ?? declared.content?.['application/problem+json'];
        if (content) {
          for (const p of openapiErrors(content.schema.$ref, body)) {
            this.violations.push(`${route.operation.operationId} ${status} response: ${p}`);
          }
        } else if (body !== undefined) {
          this.violations.push(`${route.operation.operationId} ${status} has no body in the spec`);
        }
      }
    }
    const isProblem = status >= 400;
    res.writeHead(status, {
      'Request-Id': requestId,
      'RateLimit-Limit': '600',
      'RateLimit-Remaining': String(600 - this.requests.length),
      'RateLimit-Reset': '60',
      ...(body === undefined ? {} : { 'Content-Type': isProblem ? 'application/problem+json' : 'application/json' }),
      ...headers,
    });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  }
}

const inlineValidators = new Map<string, (value: unknown) => string[]>();

// Inline parameter schemas (no $ref) are validated through a throwaway schema id.
function inlineErrors(schema: Record<string, unknown>, value: unknown): string[] {
  const key = JSON.stringify(schema);
  let fn = inlineValidators.get(key);
  if (!fn) {
    const pointer = findInline(schema);
    fn = (v) => openapiErrors(pointer, v);
    inlineValidators.set(key, fn);
  }
  return fn(value);
}

// Finds the JSON pointer of an inline parameter schema in the OpenAPI document.
function findInline(schema: Record<string, unknown>): string {
  for (const { path, method, operation } of operations) {
    const params = operation.parameters ?? [];
    for (let i = 0; i < params.length; i++) {
      if (params[i]?.schema === schema) {
        const segment = encodeURIComponent(path.replaceAll('~', '~0').replaceAll('/', '~1'));
        return `#/paths/${segment}/${method}/parameters/${i}/schema`;
      }
    }
  }
  for (const [name, param] of Object.entries(
    resolve<Record<string, OpenAPIParameter>>({ $ref: '#/components/parameters' }),
  )) {
    if (param.schema === schema) return `#/components/parameters/${name}/schema`;
  }
  throw new Error(`inline schema not found: ${JSON.stringify(schema)}`);
}
