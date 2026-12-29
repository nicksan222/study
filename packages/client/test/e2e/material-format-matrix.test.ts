import { catalogs } from '@study/localization';

import { materialFormats } from './fixtures/material-formats.ts';
import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

type Format = keyof typeof materialFormats;

const formats = Object.keys(materialFormats) as Format[];

// An Euler circuit follows every directed pairing with a single click per edge.
function transitionOrder() {
  const destinations = new Map(formats.map((from) => [from, formats.filter((to) => from !== to)]));
  const remaining: Format[] = ['docx'];
  const circuit: Format[] = [];

  while (remaining.length) {
    const current = remaining.at(-1)!;
    const next = destinations.get(current)!.pop();

    if (next) remaining.push(next);
    else circuit.push(remaining.pop()!);
  }

  return circuit.reverse();
}

function materialViews(reader: ReturnType<BrowserFixtures['page']['locator']>) {
  const preview = reader.getByRole('region', { name: copy.MaterialPreview });
  const pdf = reader.getByRole('region', { name: copy.PdfDocument });

  return {
    docx: reader.getByRole('heading', { name: 'Domanda di laboratorio', exact: true }),
    pptx: reader.getByText('I cromatidi fratelli si separano.', { exact: true }),
    xlsx: reader.getByRole('heading', { name: 'Conteggio', exact: true }),
    pdf: pdf.locator('canvas'),
    md: reader.getByRole('heading', { name: 'La divisione cellulare', exact: true }),
    txt: reader.getByText('Cell Biology — Organelles and protein trafficking', { exact: true }),
    png: reader.getByRole('img', { name: materialFormats.png.name, exact: true }),
    json: reader.locator('pre').getByText(/"vetrino": "B-08"/),
    csv: preview.getByRole('grid').getByRole('gridcell', { name: 'Vetrino A', exact: true }),
    zip: reader.getByRole('region', { name: copy.MaterialNoPreviewArchiveTitle }),
    bin: reader.getByRole('region', { name: copy.MaterialNoPreviewFileTitle }),
    mp3: reader.locator(`audio[aria-label="${materialFormats.mp3.name}"]`),
    wav: reader.locator(`audio[aria-label="${materialFormats.wav.name}"]`),
    mp4: reader.locator(`video[aria-label="${materialFormats.mp4.name}"]`)
  };
}

const circuit = transitionOrder();

const midpoint = Math.floor(circuit.length / 2);

async function switchMaterials(
  { page, rpc, expect }: Pick<BrowserFixtures, 'page' | 'rpc' | 'expect'>,
  order: Format[]
) {
  const subject = await rpc.client.projects.create({ name: 'Cell biology laboratory' });
  const sidebar = page.getByRole('navigation', { name: copy.UploadedMaterials });
  const reader = page.locator('[data-materials-reader]');
  const selection = sidebar.locator('a[aria-current="page"]');
  const views = materialViews(reader);
  const links = new Map(
    formats.map((format) => [
      format,
      sidebar.getByRole('link', { name: materialFormats[format].name, exact: true })
    ])
  );
  // Materials open on their one view; the reader offers no alternate view to leave behind.
  // Wrapping long lines changes how code is laid out, not which view is open.
  const toggles = reader
    .getByRole('button')
    .and(reader.locator('[aria-pressed]'))
    .and(reader.locator(`:not([aria-label="${copy.MaterialWrapLines}"])`));

  await page.goto(`/projects/${subject.id}/uploads`);
  const picker = page.locator('input[type="file"]');
  const upload = page.getByRole('button', { name: copy.UploadedMaterialsAdd, exact: true });

  await picker.setInputFiles(
    await Promise.all(
      Object.values(materialFormats).map(async ({ name, mimeType, path }) => ({
        name,
        mimeType,
        buffer: Buffer.from(await Bun.file(path).arrayBuffer())
      }))
    )
  );

  for (const format of formats) await expect(links.get(format)!).toBeVisible();

  await expect(upload).toBeEnabled();
  await expect(sidebar.getByRole('link')).toHaveCount(formats.length);

  const hrefs = new Map(
    await Promise.all(
      formats.map(
        async (format) => [format, await links.get(format)!.getAttribute('href')] as const
      )
    )
  );

  async function verify(format: Format) {
    const { name } = materialFormats[format];

    await Promise.all([
      expect(selection).toContainText([name]),
      expect(page).toHaveURL(new URL(hrefs.get(format)!, page.url()).href),
      expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible(),
      expect(views[format]).toBeVisible(),
      expect(toggles).toHaveCount(0)
    ]);
    await expect(selection).toHaveCount(1);
  }

  const visited = new Set<Format>();

  for (const [index, format] of order.entries()) {
    const link = links.get(format)!;
    const before = order[index - 1];

    await link.click();
    await verify(format);

    if (before) await expect(views[before]).toHaveCount(0);

    if (!visited.has(format)) {
      visited.add(format);
      await link.click();
      await verify(format);
    }
  }

  return { sidebar, links, views, verify };
}

// Both journeys visit the midpoint so the transition across the cut remains covered.
test('Switch among fourteen material formats in one subject', async ({
  page,
  rpc,
  expect,
  expectScreenshot
}) => {
  const { sidebar, links, views, verify } = await switchMaterials(
    { page, rpc, expect },
    circuit.slice(0, midpoint + 1)
  );

  await links.get('docx')!.click();
  await verify('docx');
  await page.reload();
  await verify('docx');
  await expectScreenshot('mixed-subject', {
    reveal: links.get('docx')!,
    ready: async () => {
      await expect(sidebar.getByRole('link')).toHaveCount(formats.length);
      await expect(sidebar.getByText(copy.NotePending, { exact: true })).toHaveCount(0);

      for (const format of ['pdf', 'png'] as const)
        await expect(
          links.get(format)!.getByText(copy.UploadedMaterialsWaiting, { exact: true })
        ).toBeVisible();

      await expect(views.docx).toBeVisible();
    }
  });
});

test('Keep the selected material visible when switching formats on mobile', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  setDevice
}) => {
  const { sidebar, links, verify } = await switchMaterials(
    { page, rpc, expect },
    circuit.slice(midpoint)
  );

  for (const format of formats) {
    await links.get(format)!.click();
    await verify(format);
  }

  await page.setViewportSize({ width: 1120, height: 454 });
  const lastMaterial = sidebar.getByRole('link').last();
  const deepLink = await lastMaterial.getAttribute('href');

  await page.goto(new URL(deepLink!, page.url()).href);
  await expect(lastMaterial).toHaveAttribute('aria-current', 'page');
  await expect(lastMaterial).toBeInViewport({ ratio: 0.95 });

  await setDevice('phone');
  await page.getByRole('button', { name: copy.UploadedMaterialsBack }).click();
  await expectScreenshot('material-list', {
    ready: () => expect(lastMaterial).toBeInViewport({ ratio: 0.95 })
  });
});
