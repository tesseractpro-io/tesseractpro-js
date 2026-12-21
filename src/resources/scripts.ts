import type { CreateOptions, RequestOptions, TesseractPro, WriteOptions } from '../client.js';
import { PagePromise } from '../pagination.js';
import type {
  ListScriptsParams,
  Script,
  ScriptCheck,
  ScriptCheckRequest,
  ScriptCreate,
  ScriptPage,
  ScriptSummary,
  ScriptUpdate,
  WithETag,
} from '../types.js';
import { withETag } from './etag.js';

/** Your TScript scripts. Scopes `scripts:read` and `scripts:write`. */
export class Scripts {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** Your scripts, the most recently changed first (`listScripts`). */
  list(
    params: Omit<ListScriptsParams, 'cursor'> = {},
    options?: RequestOptions,
  ): PagePromise<ScriptSummary, ScriptPage> {
    return new PagePromise(
      async (cursor) =>
        (
          await this.#client.request<ScriptPage>({
            method: 'GET',
            path: '/scripts',
            query: { ...params, cursor },
            options,
          })
        ).data,
    );
  }

  /** One of your scripts with its source and inputs (`getScript`). */
  async get(scriptId: string, options?: RequestOptions): Promise<WithETag<Script>> {
    return withETag(await this.#client.request<Script>({ method: 'GET', path: scriptPath(scriptId), options }));
  }

  /** Saves a new script as the script editor does (`createScript`). Scope `scripts:write`. */
  async create(body: ScriptCreate, options?: CreateOptions): Promise<WithETag<Script>> {
    return withETag(await this.#client.request<Script>({ method: 'POST', path: '/scripts', body, options }));
  }

  /**
   * Changes the name, description or source of one of your scripts
   * (`updateScript`). With `ifMatch`, only while it is unchanged. Scope `scripts:write`.
   */
  async update(scriptId: string, body: ScriptUpdate, options?: WriteOptions): Promise<WithETag<Script>> {
    return withETag(await this.#client.request<Script>({ method: 'PATCH', path: scriptPath(scriptId), body, options }));
  }

  /**
   * Checks a script as the app's script editor does, without running or saving
   * it: every error, warning and note with its line and column (`checkScript`).
   */
  async check(source: string, options?: RequestOptions): Promise<ScriptCheck> {
    const body: ScriptCheckRequest = { source };
    return (await this.#client.request<ScriptCheck>({ method: 'POST', path: '/scripts/check', body, options })).data;
  }
}

function scriptPath(scriptId: string): string {
  return `/scripts/${encodeURIComponent(scriptId)}`;
}
