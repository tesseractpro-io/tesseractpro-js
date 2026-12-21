import type { RequestOptions, TesseractPro } from '../client.js';
import { PagePromise } from '../pagination.js';
import type { Indicator, IndicatorPage, ListIndicatorsParams } from '../types.js';

/** The indicators you can put on a chart. Scope `layouts:read`. */
export class IndicatorCatalog {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /**
   * The built-in indicators, your own scripts and those shared with you, with
   * `query` only the ones that hold each of its words (`listIndicators`).
   */
  list(
    params: Omit<ListIndicatorsParams, 'cursor'> = {},
    options?: RequestOptions,
  ): PagePromise<Indicator, IndicatorPage> {
    return new PagePromise(
      async (cursor) =>
        (
          await this.#client.request<IndicatorPage>({
            method: 'GET',
            path: '/indicators',
            query: { ...params, cursor },
            options,
          })
        ).data,
    );
  }
}
