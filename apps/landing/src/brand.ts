// Build icons and localized social cards from the shared brand assets and homepage artwork.
import satori from 'satori';
import sharp from 'sharp';

import interRegular from '#brand/fonts/Inter-Regular.ttf?inline';
import interSemiBold from '#brand/fonts/Inter-SemiBold.ttf?inline';
import full from '#brand/logo/study.svg?raw';

import notebook from './assets/study-notebook.webp?inline';
import { t } from './i18n/strings';
import type { Lang } from './i18n/strings';

export { default as small } from '#brand/logo/study-small.svg?raw';

/** A PNG for an endpoint to answer with. */
const png = (bytes: Uint8Array) =>
  new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/png' } });

/** The full mark as a PNG `size` pixels square, for home screens, which round the corners
 * themselves: the tile's color fills its own rounded corners. */
export async function mark(size: number): Promise<Response> {
  const tile = full.match(/<rect[^>]*fill="(#[0-9a-f]{6})"/i)?.[1];

  if (!tile) throw new Error('the logo master no longer starts with its tile');

  return png(
    await sharp(Buffer.from(full), { density: 72 * (size / 64) })
      .resize(size, size)
      .flatten({ background: tile })
      .png()
      .toBuffer()
  );
}

/** The bytes behind a `data:` URL that Vite inlined. */
const bytes = (url: string) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');

/** Render the homepage identity into a social card. */
export async function preview(lang: Lang): Promise<Response> {
  const paper = '#f0eee6';
  const illustration = await sharp(bytes(notebook))
    .resize({ width: 650 })
    .removeAlpha()
    .toColourspace('srgb')
    .linear([240 / 255, 238 / 255, 230 / 255], [0, 0, 0])
    .png()
    .toBuffer();

  const node = (type: string, style: object, children?: unknown, extra: object = {}) => ({
    type,
    props: { style, children, ...extra }
  });
  const tree = node(
    'div',
    {
      display: 'flex',
      width: 1200,
      height: 630,
      background: paper,
      position: 'relative',
      fontFamily: 'Inter',
      color: '#1f1e1d'
    },
    [
      node(
        'img',
        {
          position: 'absolute',
          left: 525,
          top: 100,
          width: 650
        },
        undefined,
        {
          src: `data:image/png;base64,${illustration.toString('base64')}`
        }
      ),
      node(
        'div',
        {
          display: 'flex',
          flexDirection: 'column',
          position: 'absolute',
          left: 80,
          top: 96,
          width: 520
        },
        [
          node('div', { display: 'flex', alignItems: 'center', gap: 20 }, [
            node('img', { width: 64, height: 64 }, undefined, {
              src: `data:image/svg+xml;base64,${Buffer.from(full).toString('base64')}`
            }),
            node('div', { fontSize: 40, fontWeight: 600 }, 'Study')
          ]),
          node(
            'div',
            {
              display: 'flex',
              flexDirection: 'column',
              marginTop: 44,
              fontSize: 64,
              fontWeight: 600,
              lineHeight: 1.08,
              letterSpacing: -1.5
            },
            t(lang).home.title.map((line) => node('span', {}, line))
          )
        ]
      )
    ]
  );
  const svg = await satori(tree as never, {
    width: 1200,
    height: 630,
    fonts: [
      { name: 'Inter', data: bytes(interRegular), weight: 400 },
      { name: 'Inter', data: bytes(interSemiBold), weight: 600 }
    ]
  });

  return png(await sharp(Buffer.from(svg)).png().toBuffer());
}
