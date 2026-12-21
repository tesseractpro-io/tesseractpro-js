import type { RequestOptions, TesseractPro } from '../client.js';
import type { DocBook, DocHit, DocHitList, DocPage, GetDocParams, SearchDocsParams } from '../types.js';

/**
 * The Tesseract Pro documentation: the user manual (`manual`), the TScript
 * handbook (`tscript`) and the API documentation (`api`), in the user's
 * language where a page is translated. Any scope.
 */
export class Docs {
  readonly #client: TesseractPro;

  constructor(client: TesseractPro) {
    this.#client = client;
  }

  /** The pages that match `query`, the best first (`searchDocs`). */
  async search(
    query: string,
    params: Omit<SearchDocsParams, 'query'> = {},
    options?: RequestOptions,
  ): Promise<DocHit[]> {
    return (
      await this.#client.request<DocHitList>({
        method: 'GET',
        path: '/docs/search',
        query: { query, ...params },
        options,
      })
    ).data.data;
  }

  /** A page of a book as Markdown; the book's start page without `path` (`getDoc`). */
  async get(book: DocBook, params: GetDocParams = {}, options?: RequestOptions): Promise<DocPage> {
    return (
      await this.#client.request<DocPage>({
        method: 'GET',
        path: `/docs/${encodeURIComponent(book)}/page`,
        query: params,
        options,
      })
    ).data;
  }
}
