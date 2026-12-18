/** The body of every cursor-paginated list. */
export interface PageBody<T> {
  data: T[];
  next_cursor: string | null;
}

/** One page of a list. `body` is the full response, with fields such as `market` of a candle page. */
export class Page<T, B extends PageBody<T> = PageBody<T>> {
  readonly data: T[];
  readonly nextCursor: string | null;
  readonly body: B;
  readonly #fetchPage: (cursor: string) => Promise<B>;

  constructor(body: B, fetchPage: (cursor: string) => Promise<B>) {
    this.body = body;
    this.data = body.data;
    this.nextCursor = body.next_cursor;
    this.#fetchPage = fetchPage;
  }

  hasNextPage(): boolean {
    return this.nextCursor !== null;
  }

  /** The next page, or `null` on the last page. */
  async getNextPage(): Promise<Page<T, B> | null> {
    if (this.nextCursor === null) return null;
    return new Page(await this.#fetchPage(this.nextCursor), this.#fetchPage);
  }
}

/**
 * The result of a list call. `await` it for the first page, or iterate it with
 * `for await` to get every item of every page; the next page is fetched when the
 * items of the current one are used up. Nothing is requested until either happens.
 */
export class PagePromise<T, B extends PageBody<T> = PageBody<T>> implements PromiseLike<Page<T, B>>, AsyncIterable<T> {
  readonly #fetchPage: (cursor: string | undefined) => Promise<B>;
  #first: Promise<Page<T, B>> | undefined;

  constructor(fetchPage: (cursor: string | undefined) => Promise<B>) {
    this.#fetchPage = fetchPage;
  }

  #firstPage(): Promise<Page<T, B>> {
    this.#first ??= this.#fetchPage(undefined).then((body) => new Page(body, (cursor) => this.#fetchPage(cursor)));
    return this.#first;
  }

  // biome-ignore lint/suspicious/noThenProperty: a PagePromise is awaitable by design.
  then<R1 = Page<T, B>, R2 = never>(
    onfulfilled?: ((page: Page<T, B>) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    return this.#firstPage().then(onfulfilled, onrejected);
  }

  catch<R = never>(onrejected?: ((reason: unknown) => R | PromiseLike<R>) | null): Promise<Page<T, B> | R> {
    return this.#firstPage().catch(onrejected);
  }

  /** Every page, starting with the first. */
  async *pages(): AsyncGenerator<Page<T, B>, void, undefined> {
    let page: Page<T, B> | null = await this.#firstPage();
    while (page) {
      yield page;
      page = await page.getNextPage();
    }
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<T, void, undefined> {
    for await (const page of this.pages()) yield* page.data;
  }
}
