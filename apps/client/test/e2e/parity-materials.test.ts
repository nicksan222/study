import { LlmProvider } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { hideExtractionTime, materialFormats } from './fixtures/material-formats.ts';

const copy = catalogs.english;

const encoder = new TextEncoder();

const glycolysis = `# Glycolysis

A ten-step pathway that splits one glucose into two **pyruvate** in the cytoplasm.

## Payoff phase

| Product | Made | Net |
| --- | --- | --- |
| ATP | 4 | 2 |
| NADH | 2 | 2 |
| Pyruvate | 2 | 2 |

\`\`\`
netATP = made - spent  # 4 - 2 = 2
\`\`\`

## To revise

- [x] Name the enzyme at step 3
- [ ] Explain why fermentation regenerates NAD⁺
`;

const glycolysisDraft = `# Glycolysis summary

Glycolysis takes place in the **cytoplasm** and does not require oxygen.

## To revise

- [x] Name the enzyme at step 3
- [ ] Explain why fermentation regenerates NAD⁺
`;

const cellCounts = `Phase,Slide A,Slide B,Slide C
Interphase,36,42,38
Prophase,18,16,20
Metaphase,12,14,9
Anaphase,7,5,8
Telophase,5,4,6
`;

const observations = `{
  "sample": "Onion root tip",
  "magnification": 400,
  "observations": [
    { "phase": "interphase", "cells": 36 },
    { "phase": "prophase", "cells": 18 },
    { "phase": "metaphase", "cells": 12 },
    { "phase": "anaphase", "cells": 7 },
    { "phase": "telophase", "cells": 5 }
  ]
}
`;

type Rpc = test.browser.Context['rpc'];

function fixture(format: keyof typeof materialFormats) {
  return Bun.file(materialFormats[format].path).bytes();
}

async function addMaterial(rpc: Rpc, projectId: ProjectId, name: string, bytes: Uint8Array) {
  return rpc.runPromise(rpc.client['sources.createSource']({ projectId, name, bytes }));
}

/** The boards' sidebar lists the same four Biology materials, newest first. */
async function biologyLibrary(rpc: Rpc, open?: { name: string; bytes: Uint8Array }) {
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));

  await addMaterial(rpc, project.id, 'Lab report scan.pdf', await fixture('pdf'));
  await addMaterial(rpc, project.id, 'Lecture 8 slides.pptx', await fixture('pptx'));
  const lecture = await addMaterial(rpc, project.id, 'Lecture 7.pdf', await fixture('pdf'));
  const summary = await addMaterial(
    rpc,
    project.id,
    'Glycolysis summary.md',
    encoder.encode(glycolysis)
  );
  const target = open ? await addMaterial(rpc, project.id, open.name, open.bytes) : undefined;

  return {
    project,
    summary,
    lecture,
    target,
    path: (id: { id: bigint }) => `/sources/${id.id}?project=${project.id}&fromUploads=1`
  };
}

test.browser.stable(
  'Parity materials markdown preview',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const library = await biologyLibrary(rpc);
    const reader = page.locator('[data-materials-reader]');

    await page.goto(library.path(library.summary));
    const visible = reader.getByRole('heading', { name: 'Glycolysis', exact: true });

    await expectScreenshot('Materials', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('Materials', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials inline editor',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const library = await biologyLibrary(rpc);
    const reader = page.locator('[data-materials-reader]');
    const contents = page.getByRole('textbox', { name: copy.MaterialFileContents });

    await page.goto(library.path(library.summary));
    await reader.getByRole('button', { name: copy.MaterialEditFile, exact: true }).click();
    await contents.fill(glycolysisDraft);
    const visible = page.getByText(copy.MaterialUnsavedRevision);

    await expectScreenshot('MaterialEdit', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialEdit', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialEditTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialEditPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials version history',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const library = await biologyLibrary(rpc);
    const history = page.getByRole('dialog', { name: copy.ReaderHistory });

    await page.goto(library.path(library.summary));
    await page.getByRole('button', { name: copy.ReaderHistory, exact: true }).click();
    await expectScreenshot('DialogVersionHistory', {
      target: history,
      ready: () => expect(history.getByText(copy.ReaderCurrent, { exact: true })).toBeVisible()
    });
    await expectScreenshot('DialogVersionHistory', {
      target: history,
      theme: 'light',
      ready: () => expect(history.getByText(copy.ReaderCurrent, { exact: true })).toBeVisible()
    });
    await expectScreenshot('DialogVersionHistoryPhone', {
      target: 'viewport',
      ready: () => expect(history.getByText(copy.ReaderCurrent, { exact: true })).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials PDF original',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const library = await biologyLibrary(rpc);
    const reader = page.locator('[data-materials-reader]');
    const pdf = reader.getByRole('region', { name: copy.PdfDocument }).locator('canvas').first();

    await page.goto(library.path(library.lecture));
    await reader.getByRole('button', { name: copy.UploadedMaterialsOriginal, exact: true }).click();
    const visible = pdf;

    await expectScreenshot('MaterialsPdf', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsPdf', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsPdfTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsPdfPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await reader.getByRole('button', { name: copy.UploadedMaterialsDetails, exact: true }).click();
    await expectScreenshot('MaterialsPdfDetailsMobile', {
      target: 'viewport',
      ready: () =>
        expect(reader.getByRole('region', { name: copy.MaterialFileInformation })).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials extracted table text',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const library = await biologyLibrary(rpc, {
      name: 'Cell counts.csv',
      bytes: encoder.encode(cellCounts)
    });
    const reader = page.locator('[data-materials-reader]');
    const text = reader.getByRole('button', { name: copy.UploadedMaterialsText, exact: true });

    await page.goto(library.path(library.target!));
    await text.click();
    await expectScreenshot('DialogAiContextCsv', {
      target: 'viewport',
      ready: () => expect(text).toHaveAttribute('aria-pressed', 'true')
    });
    await expectScreenshot('DialogAiContextCsvPhone', {
      target: 'viewport',
      ready: () => expect(text).toHaveAttribute('aria-pressed', 'true')
    });
  }
);

test.browser.stable(
  'Parity materials extracting',
  async ({ page, app, rpc, sourcePeer, expect, expectScreenshot }) => {
    const library = await biologyLibrary(rpc);
    const reader = page.locator('[data-materials-reader]');
    const status = reader.locator('[data-material-extraction-status]');
    const reading = sourcePeer.next('Slide 7 · Anaphase', { hold: true });

    await app.workers.stop();
    const slides = await rpc.runPromise(
      rpc.client['sources.addLink']({
        name: 'Lecture 8 slides.pptx',
        projectId: library.project.id,
        url: sourcePeer.url
      })
    );

    await page.goto(library.path(slides));
    await app.workers.start();
    await reading.called;
    await page.addStyleTag({ content: hideExtractionTime(copy.MaterialExtractionHeading) });
    const visible = status.and(page.locator('[data-material-extraction-status="running"]'));

    await expectScreenshot('MaterialsExtracting', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsExtracting', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsExtractingTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsExtractingPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });

    reading.release();
  }
);

test.browser.stable(
  'Parity materials extraction failed',
  async ({ page, rpc, sourcePeer, expect, expectScreenshot }) => {
    const library = await biologyLibrary(rpc);
    const status = page.locator('[data-materials-reader] [data-material-extraction-status]');
    const first = sourcePeer.next('Lab report');
    const scan = await rpc.runPromise(
      rpc.client['sources.addLink']({
        name: 'Lab report scan.pdf',
        projectId: library.project.id,
        url: sourcePeer.url
      })
    );

    await first.called;
    await page.goto(library.path(scan));
    await expect(status).toHaveAttribute('data-material-extraction-status', 'complete');
    const failure = sourcePeer.next('Unavailable', { status: 503 });

    await rpc.runPromise(
      rpc.client['sources.requestSourceProcessing']({ id: scan.id, expectedRevision: 1 })
    );
    await failure.called;
    await expect(status).toHaveAttribute('data-material-extraction-status', 'failed', {
      timeout: 15_000
    });
    const visible = status.and(page.locator('[data-material-extraction-status="failed"]'));

    await expectScreenshot('MaterialsFailed', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsFailed', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsFailedTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('MaterialsFailedPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable('Parity materials empty', async ({ page, rpc, expect, expectScreenshot }) => {
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));

  await page.goto(`/uploads?project=${project.id}`);
  const visible = page.getByRole('main').getByText(copy.UploadedMaterialsChoose, { exact: true });

  await expectScreenshot('MaterialsEmpty', {
    target: 'viewport',
    ready: () => expect(visible).toBeVisible()
  });
  await expectScreenshot('MaterialsEmpty', {
    target: 'viewport',
    theme: 'light',
    ready: () => expect(visible).toBeVisible()
  });
  await expectScreenshot('MaterialsEmptyTablet', {
    target: 'viewport',
    ready: () => expect(visible).toBeVisible()
  });
  await expectScreenshot('MaterialsEmptyPhone', {
    target: 'viewport',
    ready: () => expect(visible).toBeVisible()
  });
});

const formatScreens = [
  ['FormatImage', 'Mitosis diagram.png', () => fixture('png'), 'preview'],
  ['FormatSlidesText', 'Cell division.pptx', () => fixture('pptx'), 'text'],
  ['FormatDocText', 'Lab handout.docx', () => fixture('docx'), 'text'],
  ['FormatSheetText', 'Cell counts.xlsx', () => fixture('xlsx'), 'text'],
  ['FormatCsv', 'Cell counts.csv', async () => encoder.encode(cellCounts), 'preview'],
  ['FormatCode', 'observations.json', async () => encoder.encode(observations), 'preview'],
  ['FormatAudioText', 'Lecture 8 recording.mp3', () => fixture('mp3'), 'preview'],
  ['FormatVideo', 'Cell division.mp4', () => fixture('mp4'), 'preview'],
  ['FormatArchive', 'Lab data.zip', () => fixture('zip'), 'file']
] as const;

/** Opens a format board's material in the reader view the board shows. */
async function openFormat(
  { page, rpc, expect }: Pick<test.browser.Context, 'page' | 'rpc' | 'expect'>,
  board: (typeof formatScreens)[number]
) {
  const [, name, bytes, view] = board;
  const library = await biologyLibrary(rpc, { name, bytes: await bytes() });
  const reader = page.locator('[data-materials-reader]');
  const original = reader.getByRole('button', {
    name: copy.UploadedMaterialsOriginal,
    exact: true
  });
  const text = reader.getByRole('button', { name: copy.UploadedMaterialsText, exact: true });

  await page.goto(library.path(library.target!));
  await expect(reader).toHaveAttribute('data-source-kind');

  if (view === 'file') return reader.getByRole('region', { name: copy.MaterialFileInformation });

  const selected = view === 'text' ? text : original;
  const control = (await selected.count()) ? selected : text;

  await control.click();

  return control.and(page.locator('[aria-pressed="true"]'));
}

test.browser.stable(
  'Parity materials image original',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const visible = await openFormat({ page, rpc, expect }, formatScreens[0]);

    await expectScreenshot('FormatImage', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatImage', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatImageTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatImagePhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials slides extracted text',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const visible = await openFormat({ page, rpc, expect }, formatScreens[1]);

    await expectScreenshot('FormatSlidesText', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatSlidesText', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatSlidesTextTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatSlidesTextPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials document extracted text',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const visible = await openFormat({ page, rpc, expect }, formatScreens[2]);

    await expectScreenshot('FormatDocText', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatDocText', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatDocTextTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatDocTextPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials spreadsheet extracted text',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const visible = await openFormat({ page, rpc, expect }, formatScreens[3]);

    await expectScreenshot('FormatSheetText', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatSheetText', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatSheetTextTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatSheetTextPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials CSV preview',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const visible = await openFormat({ page, rpc, expect }, formatScreens[4]);

    await expectScreenshot('FormatCsv', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatCsv', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatCsvTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatCsvPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials code preview',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const visible = await openFormat({ page, rpc, expect }, formatScreens[5]);

    await expectScreenshot('FormatCode', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatCode', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatCodeTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatCodePhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials audio transcript',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const visible = await openFormat({ page, rpc, expect }, formatScreens[6]);

    await expectScreenshot('FormatAudioText', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatAudioText', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatAudioTextTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatAudioTextPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials video original',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const visible = await openFormat({ page, rpc, expect }, formatScreens[7]);

    await expectScreenshot('FormatVideo', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatVideo', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatVideoTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatVideoPhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.stable(
  'Parity materials archive original only',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const visible = await openFormat({ page, rpc, expect }, formatScreens[8]);

    await expectScreenshot('FormatArchive', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatArchive', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatArchiveTablet', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
    await expectScreenshot('FormatArchivePhone', {
      target: 'viewport',
      ready: () => expect(visible).toBeVisible()
    });
  }
);

test.browser.describe('Parity materials image reading', () => {
  const model = 'gpt-6.1-sol';
  const reply = Promise.withResolvers<string>();
  const requested = Promise.withResolvers<void>();

  test.browser.use({
    chatGpt: {
      chatGptReleases: [
        {
          model,
          async text() {
            requested.resolve();

            return reply.promise;
          }
        }
      ]
    }
  });

  test.browser.stable(
    'Parity materials image extraction in progress',
    async ({ page, rpc, selectChatGptRelease, expect, expectScreenshot }) => {
      const llm = await rpc.runPromise(rpc.client['settings.llmSettings']({}));

      await rpc.runPromise(
        rpc.client['settings.saveLlmSettings']({
          ...llm,
          medium: { provider: LlmProvider.CHAT_GPT, model }
        })
      );
      await selectChatGptRelease(model);
      const library = await biologyLibrary(rpc, {
        name: 'Mitosis diagram.png',
        bytes: await fixture('png')
      });
      const status = page.locator(
        '[data-materials-reader] [data-material-extraction-status="running"]'
      );

      await requested.promise;
      await page.goto(library.path(library.target!));
      await page.addStyleTag({ content: hideExtractionTime(copy.MaterialExtractionHeading) });
      const visible = status;

      await expectScreenshot('FormatImageReading', {
        target: 'viewport',
        ready: () => expect(visible).toBeVisible()
      });
      await expectScreenshot('FormatImageReading', {
        target: 'viewport',
        theme: 'light',
        ready: () => expect(visible).toBeVisible()
      });
      await expectScreenshot('FormatImageReadingTablet', {
        target: 'viewport',
        ready: () => expect(visible).toBeVisible()
      });
      await expectScreenshot('FormatImageReadingPhone', {
        target: 'viewport',
        ready: () => expect(visible).toBeVisible()
      });
      reply.resolve('Prophase, metaphase, anaphase and telophase.');
    }
  );
});
