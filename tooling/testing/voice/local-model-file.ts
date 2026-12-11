/** Resolves the exact registered download URL against prepared or already installed files. */
export function localModelPaths(
  model: {
    readonly id: string;
    readonly assets: readonly { readonly url: string; readonly filename: string }[];
  },
  url: string,
  directory: string
) {
  const asset = model.assets.find((candidate) => candidate.url === url);

  if (!asset) return undefined;

  return [`${directory}/${model.id}/ready/${asset.filename}`, `${directory}/${asset.filename}`];
}
