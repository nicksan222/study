/** The font configuration every capture uses in place of the host's. */
export const fontConfiguration = Bun.fileURLToPath(
  new URL('./capture-fonts.conf', import.meta.url)
);

/** One file of each font package the configuration draws on. */
const fonts = [
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/freefont/FreeSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
];

/**
 * The files captures need that this machine does not have: the fonts, and the rules the
 * configuration includes, which fontconfig skips without an error when they are absent.
 */
export async function missingCaptureFonts(required = fonts): Promise<string[]> {
  const xml = await Bun.file(fontConfiguration).text();
  const rules = [...xml.matchAll(/<include>(.*?)<\/include>/g)].map((match) => match[1] ?? '');
  const files = [...required, ...rules];
  const present = await Promise.all(files.map((file) => Bun.file(file).exists()));

  return files.filter((_, index) => !present[index]);
}
