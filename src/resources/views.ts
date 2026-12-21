import type { RequestOptions, TesseractPro } from '../client.js';
import type { View, ViewList, ViewRange } from '../types.js';

/**
 * The charts open in the app: one view per browser tab, window or phone.
 * `'current'` names the view the user interacted with last. Scope
 * `layouts:read`; `setRange` needs `layouts:write`.
 */
export class Views {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** Every open view, the current one first (`listViews`). */
  async list(options?: RequestOptions): Promise<ViewList> {
    return (await this.#client.request<ViewList>({ method: 'GET', path: '/views', options })).data;
  }

  /** One view, or the current one with `'current'` (`getView`). */
  async get(viewId: string, options?: RequestOptions): Promise<View> {
    return (await this.#client.request<View>({ method: 'GET', path: viewPath(viewId), options })).data;
  }

  /**
   * Zooms and scrolls the view's chart, live in that tab only (`setChartView`):
   * `{ span: '2W' }` shows the last two weeks. Returns the view as the tab
   * reports it afterwards, or as it was when the tab did not confirm in time.
   */
  async setRange(viewId: string, body: ViewRange, options?: RequestOptions): Promise<View> {
    return (await this.#client.request<View>({ method: 'PUT', path: `${viewPath(viewId)}/range`, body, options })).data;
  }
}

function viewPath(viewId: string): string {
  return `/views/${encodeURIComponent(viewId)}`;
}
