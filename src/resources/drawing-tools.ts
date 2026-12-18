import type { RequestOptions, TesseractPro } from '../client.js';
import type { DrawingTool, DrawingToolList } from '../types.js';

/** Tools drawings can be made with. Scope `drawings:read`. */
export class DrawingTools {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** The built-in tools and the caller's tscript drawing tools (`listDrawingTools`). */
  async list(options?: RequestOptions): Promise<DrawingTool[]> {
    return (await this.#client.request<DrawingToolList>({ method: 'GET', path: '/drawing-tools', options })).data.data;
  }
}
