import { catalogs, text } from '@study/localization';
import { Appearance, Language } from '@study/server/api';

import { hideExtractionTime, materialFormats } from './fixtures/material-formats.ts';
import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.italian;

type Format = keyof typeof materialFormats;

const expectedStatus = {
  docx: 'complete',
  pptx: 'complete',
  xlsx: 'complete',
  pdf: 'waiting',
  md: 'complete',
  txt: 'complete',
  png: 'waiting',
  json: 'complete',
  csv: 'complete',
  zip: 'unsupported',
  bin: 'unsupported',
  mp3: 'unsupported',
  wav: 'unsupported',
  mp4: 'unsupported'
} satisfies Record<Format, 'complete' | 'waiting' | 'unsupported'>;

const sidebarStatus = {
  complete: 'UploadedMaterialsReady',
  waiting: 'SidebarAiSettings',
  unsupported: 'MaterialOriginalOnly'
} as const;

// Captures are whole-viewport device screenshots; the device and light theme suffix their names.
const viewportWidth = { desktop: 1440, phone: 390 } as const;

type Device = keyof typeof viewportWidth;

type CaptureContext = Pick<BrowserFixtures, 'page' | 'expect'>;

function mediaReady(element: Element) {
  return (
    element instanceof HTMLMediaElement &&
    element.readyState >= HTMLMediaElement.HAVE_METADATA &&
    element.paused &&
    element.currentTime === 0
  );
}

async function expectMedia(context: CaptureContext, format: 'png' | 'mp3' | 'wav' | 'mp4') {
  const { page, expect } = context;

  // Materials open on their original whenever Study can render it.
  if (format === 'png') {
    const image = page.getByRole('img', { name: materialFormats.png.name });

    await expect(image).toBeInViewport();
    await expect
      .poll(() => image.evaluate((image: HTMLImageElement) => image.naturalWidth))
      .toBeGreaterThan(0);

    return;
  }

  const player = page.locator(format === 'mp4' ? 'video[controls]' : 'audio[controls]');

  await expect(player).toHaveAttribute('aria-label', materialFormats[format].name);
  await expect(player).toBeInViewport();
  await expect.poll(() => player.evaluate(mediaReady)).toBe(true);
}

function readiness(context: CaptureContext) {
  const { page, expect } = context;
  const reader = page.locator('[data-materials-reader]');
  // The highlighter loads after the text, which stays plain until then.
  const coloured = reader.locator('.study-code-line span[style]').first();
  const heading = (name: string) => reader.getByRole('heading', { name, exact: true });
  const content = (value: string) => reader.getByText(value, { exact: true });
  const noPreview = (title: string) => {
    const message = reader.getByRole('region', { name: title });

    return expect(
      message.getByRole('button', { name: copy.ReaderOriginal, exact: true })
    ).toBeInViewport();
  };

  return {
    docx: async () => {
      await expect(heading('Osservare la mitosi')).toBeInViewport();
      await expect(reader.getByRole('cell', { name: '12', exact: true })).toBeVisible();
    },
    pptx: async () => {
      await expect(content('I cromosomi si allineano al centro della cellula.')).toBeInViewport();
      await expect(content('I cromatidi fratelli si separano.')).toBeVisible();
    },
    xlsx: async () => {
      await expect(heading('Conteggio')).toBeInViewport();
      await expect(reader.getByRole('cell', { name: 'Profase', exact: true })).toBeInViewport();
      await expect(heading('Preparati')).toBeVisible();
    },
    pdf: async () => {
      const viewer = reader.getByRole('region', { name: copy.PdfDocument });

      await expect(viewer.locator('canvas')).toBeInViewport();
      await expect(viewer.getByText('Prima della divisione', { exact: true })).toBeInViewport();
      await expect(
        reader.getByRole('status').filter({
          hasText: text('italian', 'PdfPagePosition', { page: 1, total: 3 })
        })
      ).toBeVisible();
    },
    md: async () => {
      await expect(reader.getByText('# La divisione cellulare', { exact: true })).toBeInViewport();
      await expect(reader.getByText('**metafase**')).toBeInViewport();
      await expect(coloured).toBeVisible();
    },
    txt: () =>
      expect(
        reader.getByText(/Cell Biology — Organelles and protein trafficking/)
      ).toBeInViewport(),
    png: () => expectMedia(context, 'png'),
    json: async () => {
      const original = reader.locator('pre');

      await expect(original).toContainText('"vetrino": "B-08"');
      await expect(original).toBeInViewport();
      await expect(coloured).toBeVisible();
    },
    csv: async () => {
      const grid = reader.getByRole('grid');

      await expect(grid.getByRole('gridcell', { name: 'Metafase', exact: true })).toBeInViewport();
      await expect(grid.getByRole('gridcell', { name: '12', exact: true })).toBeInViewport();
    },
    zip: () => noPreview(copy.MaterialNoPreviewArchiveTitle),
    bin: () => noPreview(copy.MaterialNoPreviewFileTitle),
    mp3: () => expectMedia(context, 'mp3'),
    wav: () => expectMedia(context, 'wav'),
    mp4: () => expectMedia(context, 'mp4')
  } satisfies Record<Format, () => Promise<void>>;
}

test('Material formats render on desktop and phone', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  setDevice
}) => {
  const project = await rpc.client.projects.create({ name: 'Biologia cellulare' });
  const settings = await rpc.client.settings.appSettings({});
  const formats = Object.keys(materialFormats) as Format[];
  const sources = new Map<Format, string>();

  for (const format of formats) {
    const { name, path } = materialFormats[format];
    const source = await rpc.client.sources.create({
      projectId: project.id,
      name,
      bytes: await Bun.file(path).bytes()
    });

    sources.set(format, `/projects/${project.id}/sources/${source.id}?fromUploads=1`);
  }

  const reader = page.locator('[data-materials-reader]');
  const html = page.locator('html');
  const ready = readiness({ page, expect });

  const setup = async (device: Device, appearance: Appearance) => {
    await rpc.client.settings.saveAppSettings({
      ...settings,
      appearance,
      language: Language.ITALIAN
    });
    await setDevice(device);
    await page.goto(sources.get('docx')!);
  };

  // Sidebar rows show every material's status, so captures wait until all extractions settle.
  const settled = async () => {
    const materials = page.getByRole('navigation', { name: copy.UploadedMaterials });

    for (const format of formats)
      await expect(
        materials.getByRole('link', { name: materialFormats[format].name, exact: true })
      ).toHaveAccessibleDescription(
        new RegExp(` · ${copy[sidebarStatus[expectedStatus[format]]]} · `)
      );
  };

  const show = async (format: Format, device: Device, appearance: Appearance) => {
    await expect(html).toHaveAttribute('lang', 'it');
    await expect(html).toHaveJSProperty('scrollWidth', viewportWidth[device]);

    if (appearance === Appearance.DARK) await expect(html).toHaveClass(/\bdark\b/);
    else await expect(html).not.toHaveClass(/\bdark\b/);

    await ready[format]();

    // Phones keep the extraction status in the details sheet instead of beside the material.
    if (device === 'desktop')
      await expect(reader.locator('[data-material-extraction-status]').first()).toHaveAttribute(
        'data-material-extraction-status',
        expectedStatus[format]
      );

    return page.getByRole('heading', {
      level: 1,
      name: materialFormats[format].name,
      exact: true
    });
  };

  const open = (format: Format) => page.goto(sources.get(format)!);
  const hidden = hideExtractionTime(copy.MaterialExtractionHeading);

  // Keep the selected file in the same position while comparing the reader across formats.
  const selectedUpload = page
    .getByRole('navigation', { name: copy.UploadedMaterials })
    .locator('a[aria-current="page"]');

  await setup('desktop', Appearance.DARK);
  await settled();
  await expectScreenshot('docx', {
    center: selectedUpload,
    ready: async () => expect(await show('docx', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('pptx');
  await expectScreenshot('pptx', {
    center: selectedUpload,
    ready: async () => expect(await show('pptx', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('xlsx');
  await expectScreenshot('xlsx', {
    center: selectedUpload,
    ready: async () => expect(await show('xlsx', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('pdf');
  await expectScreenshot('pdf', {
    center: selectedUpload,
    ready: async () => expect(await show('pdf', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('md');
  await expectScreenshot('md', {
    center: selectedUpload,
    ready: async () => expect(await show('md', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('txt');
  await expectScreenshot('txt', {
    center: selectedUpload,
    ready: async () => expect(await show('txt', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('png');
  await expectScreenshot('png', {
    center: selectedUpload,
    ready: async () => expect(await show('png', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('json');
  await expectScreenshot('json', {
    center: selectedUpload,
    ready: async () => expect(await show('json', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('csv');
  await expectScreenshot('csv', {
    center: selectedUpload,
    ready: async () => expect(await show('csv', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('zip');
  await expectScreenshot('zip', {
    center: selectedUpload,
    style: hidden,
    ready: async () => expect(await show('zip', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('bin');
  await expectScreenshot('bin', {
    center: selectedUpload,
    style: hidden,
    ready: async () => expect(await show('bin', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('mp3');
  await expectScreenshot('mp3', {
    center: selectedUpload,
    ready: async () => expect(await show('mp3', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('wav');
  await expectScreenshot('wav', {
    center: selectedUpload,
    ready: async () => expect(await show('wav', 'desktop', Appearance.DARK)).toBeInViewport()
  });
  await open('mp4');
  await expectScreenshot('mp4', {
    center: selectedUpload,
    ready: async () => expect(await show('mp4', 'desktop', Appearance.DARK)).toBeInViewport()
  });

  await setup('phone', Appearance.LIGHT);
  await expectScreenshot('docx', {
    ready: async () => expect(await show('docx', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('pptx');
  await expectScreenshot('pptx', {
    ready: async () => expect(await show('pptx', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('xlsx');
  await expectScreenshot('xlsx', {
    ready: async () => expect(await show('xlsx', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('pdf');
  await expectScreenshot('pdf', {
    ready: async () => expect(await show('pdf', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('md');
  await expectScreenshot('md', {
    ready: async () => expect(await show('md', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('txt');
  await expectScreenshot('txt', {
    ready: async () => expect(await show('txt', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('png');
  await expectScreenshot('png', {
    ready: async () => expect(await show('png', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('json');
  await expectScreenshot('json', {
    ready: async () => expect(await show('json', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('csv');
  await expectScreenshot('csv', {
    ready: async () => expect(await show('csv', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('zip');
  await expectScreenshot('zip', {
    style: hidden,
    ready: async () => expect(await show('zip', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('bin');
  await expectScreenshot('bin', {
    style: hidden,
    ready: async () => expect(await show('bin', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('mp3');
  await expectScreenshot('mp3', {
    ready: async () => expect(await show('mp3', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('wav');
  await expectScreenshot('wav', {
    ready: async () => expect(await show('wav', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
  await open('mp4');
  await expectScreenshot('mp4', {
    ready: async () => expect(await show('mp4', 'phone', Appearance.LIGHT)).toBeInViewport()
  });
});
