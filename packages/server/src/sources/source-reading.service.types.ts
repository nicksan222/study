/** A fetched page: its final address after redirects, bytes, media type and file name. */
export interface FetchedPage {
  readonly url: string;
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly name: string;
}

/** A document read as Markdown, with the title it declares, if any. */
export interface ReadDocument {
  readonly title: string | null;
  readonly markdown: string;
}
