import { LlmProvider } from '@study/contracts';
import type { ProjectId } from '@study/contracts';
import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import {
  cellDivisionPdf,
  cellDivisionTranscription,
  labReportPdf,
  lecturePdf,
  lectureTranscription
} from './fixtures/lecture-pdf.ts';
import { englishOffice, materialFormats } from './fixtures/material-formats.ts';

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

/** The vision model's structured reading of the mitosis diagram. */
const mitosisReading = JSON.stringify({
  pages: [
    {
      page: 1,
      blocks: [
        { kind: 'heading', text: 'From metaphase to anaphase' },
        {
          kind: 'paragraph',
          text: 'In metaphase the chromosomes line up at the centre of the cell. In anaphase the sister chromatids separate and move to opposite poles.'
        },
        { kind: 'heading', text: 'Figure' },
        {
          kind: 'paragraph',
          text: 'Two cells drawn side by side. Left, labelled Metaphase: chromosomes in a single column on the equator, spindle fibres reaching both poles. Right, labelled Anaphase: two columns of chromatids moving apart.'
        },
        { kind: 'heading', text: 'Labels' },
        { kind: 'paragraph', text: 'Biology 101 · Lecture 08 · Cell division' }
      ]
    }
  ]
});

type Rpc = test.browser.Context['rpc'];

async function fixture(format: keyof typeof materialFormats) {
  const path =
    format in englishOffice
      ? englishOffice[format as keyof typeof englishOffice]
      : materialFormats[format].path;

  return Bun.file(path).bytes();
}

async function addMaterial(rpc: Rpc, projectId: ProjectId, name: string, bytes: Uint8Array) {
  return rpc.runPromise(rpc.client['sources.createSource']({ projectId, name, bytes }));
}

/** The boards' sidebar lists the same four Biology materials, newest first. */
async function biologyLibrary(
  rpc: Rpc,
  open?: { name: string; bytes: Uint8Array },
  lectureBytes?: Uint8Array,
  originals: { scan?: Uint8Array; slides?: { name: string; bytes: Uint8Array } } = {}
) {
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));

  const scan = await addMaterial(
    rpc,
    project.id,
    'Lab report scan.pdf',
    originals.scan ?? (await fixture('pdf'))
  );
  const slides = await addMaterial(
    rpc,
    project.id,
    originals.slides?.name ?? 'Lecture 8 slides.pptx',
    originals.slides?.bytes ?? (await fixture('pptx'))
  );
  const lecture = await addMaterial(
    rpc,
    project.id,
    'Lecture 7.pdf',
    lectureBytes ?? (await fixture('pdf'))
  );
  const summary = await addMaterial(
    rpc,
    project.id,
    'Glycolysis summary.md',
    encoder.encode(glycolysis)
  );
  const target = open ? await addMaterial(rpc, project.id, open.name, open.bytes) : undefined;

  return {
    project,
    scan,
    slides,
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
    const contents = page.getByRole('textbox', { name: copy.MaterialFileContents });

    await page.goto(library.path(library.summary));
    await page.getByRole('button', { name: copy.MaterialEditFile, exact: true }).click();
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

test.browser.describe('Parity materials read by the model', () => {
  const model = 'gpt-6.1-sol';

  test.browser.use({
    chatGpt: { chatGptReleases: [{ model, text: lectureTranscription() }] }
  });

  test.browser.stable(
    'Parity materials PDF original',
    async ({ page, rpc, selectChatGptRelease, expect, expectScreenshot }) => {
      const llm = await rpc.runPromise(rpc.client['settings.llmSettings']({}));
      const chatGpt = { provider: LlmProvider.CHAT_GPT, model };

      await rpc.runPromise(
        rpc.client['settings.saveLlmSettings']({ ...llm, tiny: chatGpt, medium: chatGpt })
      );
      await selectChatGptRelease(model);
      const library = await biologyLibrary(rpc, undefined, lecturePdf());
      const reader = page.locator('[data-materials-reader]');
      const pdf = reader.getByRole('region', { name: copy.PdfDocument });
      const status = reader.locator('[data-material-extraction-status]');
      const stepper = reader.getByRole('group', { name: copy.PdfPages });
      const shown = async () => {
        await expect(stepper.getByText('Page 4 of 24', { exact: true })).toBeVisible();
        await expect(pdf.locator('canvas')).toBeVisible();
        await expect(
          pdf.getByText('The net yield is 2 ATP and 2 NADH per glucose.')
        ).toBeAttached();
      };

      await page.goto(library.path(library.lecture));
      await expect(status).toHaveAttribute('data-material-extraction-status', 'complete');

      for (let step = 1; step < 4; step++)
        await stepper.getByRole('button', { name: copy.PdfNextPage, exact: true }).click();

      await expectScreenshot('MaterialsPdf', { target: 'viewport', ready: shown });
      await expectScreenshot('MaterialsPdf', { target: 'viewport', theme: 'light', ready: shown });

      const text = page.getByRole('dialog', { name: copy.UploadedMaterialsText });
      const opened = async () => {
        await expect(text.getByText('Glycolysis', { exact: true })).toBeVisible();
        await expect(text.getByText('24 pages', { exact: true })).toBeVisible();
      };

      await status.getByRole('button', { name: copy.MaterialExtractedTextOpen }).click();
      await page.addStyleTag({
        content: '[role="dialog"] time { visibility: hidden !important; }'
      });
      await expectScreenshot('DialogAiContextPdf', {
        target: text,
        ready: async () => {
          await opened();
          await expect(text).not.toHaveAttribute('data-starting-style');
        }
      });
      await expectScreenshot('DialogAiContextPdfPhone', { target: 'viewport', ready: opened });
      await text.getByRole('button', { name: copy.MaterialExtractedTextDone }).click();
      await expect(text).toHaveCount(0);
      await expectScreenshot('MaterialsPdfTablet', { target: 'viewport', ready: shown });
      await expectScreenshot('MaterialsPdfPhone', { target: 'viewport', ready: shown });

      const details = page.getByRole('dialog', { name: copy.UploadedMaterialsDetails });

      await page.getByRole('button', { name: copy.UploadedMaterialsDetails, exact: true }).click();
      await expectScreenshot('MaterialsPdfDetailsMobile', {
        target: 'viewport',
        ready: () =>
          expect(
            details.getByText(copy.MaterialExtractionReadyForAi, { exact: true })
          ).toBeVisible()
      });
    }
  );
});

test.browser.stable(
  'Parity materials extracted table text',
  async ({ page, rpc, expect, expectScreenshot }) => {
    const library = await biologyLibrary(rpc, {
      name: 'Cell counts.csv',
      bytes: encoder.encode(cellCounts)
    });
    const status = page.locator('[data-materials-reader] [data-material-extraction-status]');
    const text = page.getByRole('dialog', { name: copy.UploadedMaterialsText });
    // The model reads delimited data as its comma-separated rows.
    const row = text.getByText('Interphase,36,42,38');

    await page.goto(library.path(library.target!));
    await expect(status).toHaveAttribute('data-material-extraction-status', 'complete');
    await status.getByRole('button', { name: copy.MaterialExtractedTextOpen }).click();
    await page.addStyleTag({ content: '[role="dialog"] time { visibility: hidden !important; }' });
    await expectScreenshot('DialogAiContextCsv', {
      target: text,
      ready: async () => {
        await expect(row).toBeVisible();
        await expect(text).not.toHaveAttribute('data-starting-style');
      }
    });
    await expectScreenshot('DialogAiContextCsvPhone', {
      target: 'viewport',
      ready: () => expect(row).toBeVisible()
    });
  }
);

test.browser.describe('Parity materials transcription states', () => {
  const model = 'gpt-6.1-sol';
  let slidesRead = Promise.withResolvers<void>();
  let slidesReleased = Promise.withResolvers<void>();

  // Requests are told the page count: the slides stay in progress and the scan has no readable text.
  const transcribe = async (request: string) => {
    const pages = Number(/Transcribe all (\d+) page/.exec(request)?.[1]);

    if (pages === 18) {
      slidesRead.resolve();
      await slidesReleased.promise;

      return cellDivisionTranscription();
    }

    return pages === 4 ? JSON.stringify({ pages: [] }) : lectureTranscription(pages);
  };

  test.browser.use({ chatGpt: { chatGptReleases: [{ model, text: transcribe }] } });

  test.browser.beforeEach(async ({ rpc, selectChatGptRelease }) => {
    slidesRead = Promise.withResolvers<void>();
    slidesReleased = Promise.withResolvers<void>();
    const llm = await rpc.runPromise(rpc.client['settings.llmSettings']({}));
    const chatGpt = { provider: LlmProvider.CHAT_GPT, model };

    await rpc.runPromise(
      rpc.client['settings.saveLlmSettings']({ ...llm, tiny: chatGpt, medium: chatGpt })
    );
    await selectChatGptRelease(model);
  });

  test.browser.afterEach(() => slidesReleased.resolve());

  test.browser.stable(
    'Parity materials extracting',
    async ({ page, rpc, expect, expectScreenshot }) => {
      const library = await biologyLibrary(rpc, undefined, undefined, {
        slides: { name: 'Lecture 8 slides.pdf', bytes: cellDivisionPdf() }
      });
      const reader = page.locator('[data-materials-reader]');
      const pdf = reader.getByRole('region', { name: copy.PdfDocument });
      const running = reader.locator('[data-material-extraction-status="running"]');
      const details = page.getByRole('button', {
        name: copy.UploadedMaterialsDetails,
        exact: true
      });
      const shown = async () => {
        await expect(pdf.locator('canvas')).toBeVisible();
        await expect(
          reader
            .getByRole('group', { name: copy.PdfPages })
            .getByText('Page 1 of 18', { exact: true })
        ).toBeVisible();
      };

      await slidesRead.promise;
      await page.goto(library.path(library.slides));
      await expect(running).toBeVisible();
      await expectScreenshot('MaterialsExtracting', {
        target: 'viewport',
        ready: async () => {
          await shown();
          await expect(running).toBeVisible();
        }
      });
      await expectScreenshot('MaterialsExtracting', {
        target: 'viewport',
        theme: 'light',
        ready: async () => {
          await shown();
          await expect(running).toBeVisible();
        }
      });
      // Narrow layouts move the running status into the details sheet.
      await expectScreenshot('MaterialsExtractingTablet', {
        target: 'viewport',
        ready: async () => {
          await shown();
          await expect(details).toBeVisible();
        }
      });
      await expectScreenshot('MaterialsExtractingPhone', {
        target: 'viewport',
        ready: async () => {
          await shown();
          await expect(details).toBeVisible();
        }
      });
    }
  );

  test.browser.stable(
    'Parity materials extraction failed',
    async ({ page, rpc, expect, expectScreenshot }) => {
      const library = await biologyLibrary(rpc, undefined, undefined, { scan: labReportPdf() });
      const reader = page.locator('[data-materials-reader]');
      const pdf = reader.getByRole('region', { name: copy.PdfDocument });
      const alert = reader.getByRole('alert', { name: copy.MaterialExtractionFailedTitle });

      await page.goto(library.path(library.scan));
      await expect(reader.locator('[data-material-extraction-status]')).toHaveAttribute(
        'data-material-extraction-status',
        'failed'
      );
      await expectScreenshot('MaterialsFailed', {
        target: 'viewport',
        ready: async () => {
          await expect(alert).toBeVisible();
          await expect(pdf.locator('canvas')).toBeVisible();
        }
      });
      await expectScreenshot('MaterialsFailed', {
        target: 'viewport',
        theme: 'light',
        ready: async () => {
          await expect(alert).toBeVisible();
          await expect(pdf.locator('canvas')).toBeVisible();
        }
      });
      await expectScreenshot('MaterialsFailedTablet', {
        target: 'viewport',
        ready: async () => {
          await expect(alert).toBeVisible();
          await expect(pdf.locator('canvas')).toBeVisible();
        }
      });
      await expectScreenshot('MaterialsFailedPhone', {
        target: 'viewport',
        ready: async () => {
          await expect(alert).toBeVisible();
          await expect(pdf.locator('canvas')).toBeVisible();
        }
      });
    }
  );
});

test.browser.stable('Parity materials empty', async ({ page, rpc, expect, expectScreenshot }) => {
  const project = await rpc.runPromise(rpc.client['projects.createProject']({ name: 'Biology' }));

  await page.goto(`/uploads?project=${project.id}`);
  const visible = page
    .getByRole('main')
    .getByRole('button', { name: copy.UploadedMaterialsAdd, exact: true });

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

test.browser.stable(
  'Parity materials loading',
  async ({ page, rpc, liveReads, expect, expectScreenshot }) => {
    const library = await biologyLibrary(rpc, undefined, lecturePdf());
    // The page's socket holds the query for the original's bytes until the boards are captured.
    const original = liveReads.withhold('sources.sourceExport');

    await page.goto(library.path(library.lecture));
    await original.requested;
    const opening = page
      .locator('[data-materials-reader]')
      .getByText(copy.MaterialOpening.replace('{name}', 'Lecture 7.pdf'), { exact: true });

    await expectScreenshot('MaterialsLoading', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('MaterialsLoading', {
      target: 'viewport',
      theme: 'light',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('MaterialsLoadingTablet', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    await expectScreenshot('MaterialsLoadingPhone', {
      target: 'viewport',
      ready: () => expect(opening).toBeVisible()
    });
    original.release();
    await expect(
      page.locator('[data-materials-reader]').getByRole('region', { name: copy.PdfDocument })
    ).toBeVisible();
  }
);

type Reader = ReturnType<test.browser.Context['page']['locator']>;

/** Each format board names its material and what the reader shows once that material is open. */
const formatScreens = [
  [
    'FormatImage',
    'Mitosis diagram.png',
    () => fixture('png'),
    (reader: Reader) => reader.getByRole('img', { name: 'Mitosis diagram.png' })
  ],
  ['FormatSlidesText', 'Cell division.pptx', () => fixture('pptx'), extractedText],
  ['FormatDocText', 'Lab handout.docx', () => fixture('docx'), extractedText],
  ['FormatSheetText', 'Cell counts.xlsx', () => fixture('xlsx'), extractedText],
  [
    'FormatCsv',
    'Cell counts.csv',
    async () => encoder.encode(cellCounts),
    (reader: Reader) => reader.getByRole('grid')
  ],
  [
    'FormatCode',
    'observations.json',
    async () => encoder.encode(observations),
    (reader: Reader) => reader.getByText('"sample": "Onion root tip"', { exact: false })
  ],
  // Transcription is unavailable, so the recording shows its player rather than a transcript.
  [
    'FormatAudioText',
    'Lecture 8 recording.mp3',
    () => fixture('mp3'),
    (reader: Reader) => reader.getByLabel('Lecture 8 recording.mp3', { exact: true })
  ],
  [
    'FormatVideo',
    'Cell division.mp4',
    () => fixture('mp4'),
    (reader: Reader) => reader.getByLabel('Cell division.mp4', { exact: true })
  ],
  [
    'FormatArchive',
    'Lab data.zip',
    () => fixture('zip'),
    (reader: Reader) => reader.getByRole('region', { name: copy.MaterialNoPreviewArchiveTitle })
  ]
] as const;

function extractedText(reader: Reader) {
  return reader.getByRole('document', { name: copy.NotePageEditor });
}

/** Opens a format board's material and returns what the board shows of it. */
async function openFormat(
  { page, rpc, expect }: Pick<test.browser.Context, 'page' | 'rpc' | 'expect'>,
  board: (typeof formatScreens)[number]
) {
  const [, name, bytes, shown] = board;
  const library = await biologyLibrary(rpc, { name, bytes: await bytes() });
  const reader = page.locator('[data-materials-reader]');

  await page.goto(library.path(library.target!));
  await expect(reader).toHaveAttribute('data-source-kind');

  return shown(reader);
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

      const image = page.getByRole('img', { name: 'Mitosis diagram.png' });
      const details = page.getByRole('button', {
        name: copy.UploadedMaterialsDetails,
        exact: true
      });

      await requested.promise;
      await page.goto(library.path(library.target!));
      await expect(status).toBeVisible();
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
      // Narrow layouts move the running status into the details sheet.
      const narrow = async () => {
        await expect(details).toBeVisible();
        await expect(image).toBeVisible();
      };

      await expectScreenshot('FormatImageReadingTablet', { target: 'viewport', ready: narrow });
      await expectScreenshot('FormatImageReadingPhone', { target: 'viewport', ready: narrow });
      reply.resolve(mitosisReading);
    }
  );

  test.browser.stable(
    'Parity materials image extracted text',
    async ({ page, rpc, selectChatGptRelease, expect, expectScreenshot }) => {
      const llm = await rpc.runPromise(rpc.client['settings.llmSettings']({}));

      await rpc.runPromise(
        rpc.client['settings.saveLlmSettings']({
          ...llm,
          medium: { provider: LlmProvider.CHAT_GPT, model }
        })
      );
      await selectChatGptRelease(model);
      // This reading needs no held reply, so the model answers as soon as it is asked.
      reply.resolve(mitosisReading);
      const library = await biologyLibrary(rpc, {
        name: 'Mitosis diagram.png',
        bytes: await fixture('png')
      });
      const complete = page.locator(
        '[data-materials-reader] [data-material-extraction-status="complete"]'
      );
      const text = page.getByRole('dialog', { name: copy.UploadedMaterialsText });
      const heading = text.getByText('From metaphase to anaphase', { exact: true });

      await page.goto(library.path(library.target!));
      await complete.getByRole('button', { name: copy.MaterialExtractedTextOpen }).click();
      await page.addStyleTag({
        content: '[role="dialog"] time { visibility: hidden !important; }'
      });
      await expectScreenshot('DialogAiContextImage', {
        target: text,
        ready: async () => {
          await expect(heading).toBeVisible();
          await expect(text).not.toHaveAttribute('data-starting-style');
        }
      });
      await expectScreenshot('DialogAiContextImagePhone', {
        target: 'viewport',
        ready: () => expect(heading).toBeVisible()
      });
    }
  );
});
