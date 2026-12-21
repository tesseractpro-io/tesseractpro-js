import type { RequestOptions, TesseractPro } from '../client.js';
import type { ScriptCheck, ScriptCheckRequest } from '../types.js';

/** TScript scripts. Scope `scripts:read`. */
export class Scripts {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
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
