/** @file Serializes exact learning versions using bounded canonical export representations. */

import type { z } from 'zod';

import { stringify } from '#core/workflows/schema-json.service';

import { MAX_EXPORT_BYTES } from '../../../api/exports.ts';
import type { exportOmissionSchema } from '../../../api/exports.ts';
import type { MaterialCitation } from '../../entities/material-citation.entity.ts';
import { materialAidExportSchema } from '../../entities/material-version-file.entity.ts';
import type {
  learningExportFormatSchema,
  MaterialVersionFile
} from '../../entities/material-version-file.entity.ts';
import type { MaterialVersionDetailDto } from '../../entities/material.entity.ts';
import * as featureErrors from '../../errors.ts';
import { exportBudget } from './export-budget.codec.ts';

type ExportOmission = z.infer<typeof exportOmissionSchema>;

type LearningExportFormat = z.infer<typeof learningExportFormatSchema>;

const encoder = new TextEncoder();

/** Quotes a CSV cell and neutralizes values a spreadsheet would evaluate as a formula. */
function csvCell(value: string): string {
  return `"${/^(?:\s*[=+@-]|[\t\r\n])/.test(value) ? "'" : ''}${value.replaceAll('"', '""')}"`;
}

function serializeCsv(rows: readonly string[][], provenance: readonly string[]): string {
  let body = '';
  let remaining = MAX_EXPORT_BYTES;

  for (const [index, row] of rows.entries()) {
    const metadata = index === 0 ? ['versionId', 'inputs', 'citations'] : provenance;
    const line = `${[...row, ...metadata].map(csvCell).join(',')}\r\n`;

    remaining -= encoder.encode(line).length;

    if (remaining < 0) throw featureErrors.invalidInput('Export exceeds byte limit');

    body += line;
  }

  return body;
}

function csvRows(version: MaterialVersionDetailDto): string[][] {
  const content = version.content;

  if (content.kind === 'flashcards')
    return [
      ['cardId', 'front', 'back'],
      ...content.cards.map((card) => [String(card.cardId), card.front, card.back])
    ];

  if (content.kind === 'quiz')
    return [
      ['questionId', 'kind', 'prompt', 'explanation', 'answer'],
      ...content.questions.map((question) => [
        String(question.id),
        question.kind,
        question.prompt,
        question.explanation,
        'referenceAnswer' in question
          ? question.referenceAnswer
          : stringify(
              question.kind === 'ordering'
                ? question.items
                : question.kind === 'matching'
                  ? question.pairs
                  : question.choices
            )
      ])
    ];

  throw featureErrors.unsupported('CSV requires flashcards or quiz content');
}

/** Exports exact canonical material content within the shared byte budget. */
export function serializeMaterialVersion(
  version: MaterialVersionDetailDto,
  format: LearningExportFormat,
  citations: readonly MaterialCitation[] = []
): MaterialVersionFile {
  exportBudget().consume({ version, citations });
  const omissions: ExportOmission[] = [];
  let body: string;

  if (format === 'aid_json') {
    if (version.kind !== 'quiz' && version.kind !== 'flashcards')
      throw featureErrors.unsupported('Typed aid export requires an aid');

    // Parsing keeps exactly the fields the published contract declares.
    body = stringify(materialAidExportSchema.parse({ schemaVersion: 1, version, citations }));
  } else {
    omissions.push({ code: 'csv_structure' });
    body = serializeCsv(csvRows(version), [
      String(version.id),
      stringify(version.inputs),
      stringify(citations)
    ]);
  }

  const bytes = encoder.encode(body);

  if (bytes.length > MAX_EXPORT_BYTES)
    throw featureErrors.invalidInput('Export exceeds byte limit');

  return {
    versionId: version.id,
    format,
    filename: `material-${version.id}.${format === 'csv' ? 'csv' : 'json'}`,
    mediaType: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json',
    bytes,
    omissions
  };
}
