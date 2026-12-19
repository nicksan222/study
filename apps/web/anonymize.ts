const id = /(?<=\/)[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}(?=\/|$)/giu;

/**
 * `href` with every library id in its path collapsed to `[id]` and its query and fragment
 * dropped, so reports group pages by route and never carry a learner's ids or search text.
 */
export function anonymize(href: string): string {
  const url = new URL(href);

  url.pathname = url.pathname.replace(id, '[id]');
  url.search = '';
  url.hash = '';

  return url.href;
}
