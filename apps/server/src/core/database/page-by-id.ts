/** Reads a bounded page and fetches one extra row to establish its continuation. */
export function pageById<Item extends { readonly id: unknown }>(
  limit: number,
  read: (size: number) => Item[]
) {
  const page = read(limit + 1);
  const items = page.slice(0, limit);

  return { items, next: page.length > limit ? (items.at(-1)?.id as Item['id']) : null };
}
