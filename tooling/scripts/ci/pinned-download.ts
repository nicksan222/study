/** The bytes at `url`, once their SHA-256 matches the pinned digest. */
export async function downloadPinned(
  { url, sha256 }: { url: string; sha256: string },
  download: (url: string) => Promise<Response> = (from) => fetch(from)
): Promise<Uint8Array<ArrayBuffer>> {
  const response = await download(url);

  if (!response.ok) throw new Error(`Could not download ${url}: ${response.status}`);

  const archive = new Uint8Array(await response.arrayBuffer());
  const digest = new Bun.CryptoHasher('sha256').update(archive).digest('hex');

  if (digest !== sha256) throw new Error(`${url} has digest ${digest}`);

  return archive;
}
