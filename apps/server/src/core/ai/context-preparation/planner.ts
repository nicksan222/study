import { z } from 'zod';

import { StudyError } from '../../../api/errors.ts';
import {
  anchorSchema,
  blockIdSchema,
  documentSchema
} from '../../../sources/entities/document.entity.ts';
import type { Block, Document } from '../../../sources/entities/document.entity.ts';
import { validBlockTextRange } from '../../../sources/support/document.shared.ts';
import { stringify } from '../../workflows/schema-json.service.ts';

const positive = z.int().min(1).max(Number.MAX_SAFE_INTEGER);

const natural = z.int().min(0).max(Number.MAX_SAFE_INTEGER);

const sourcePlanLimitsSchema = z
  .object({
    maxPieceChars: positive,
    maxPassageChars: positive,
    maxPieceBytes: positive,
    maxPlanChars: positive,
    maxPlanBytes: positive,
    maxPieces: positive
  })
  .refine((limits) => limits.maxPassageChars <= limits.maxPieceChars);

export type SourcePlanLimits = z.infer<typeof sourcePlanLimitsSchema>;

export const defaultSourcePlanLimits: SourcePlanLimits = {
  maxPassageChars: 1000,
  maxPieceChars: 16_000,
  maxPieceBytes: 60_000,
  maxPlanChars: 1_000_000,
  maxPlanBytes: 8_000_000,
  maxPieces: 128
};

const sourceSelectionSchema = z.union([
  z.object({ mode: z.literal('complete') }),
  z.object({
    mode: z.literal('selected'),
    ranges: z.array(
      z.object({ documentKey: z.string(), blockId: blockIdSchema, start: natural, end: natural })
    )
  })
]);

export type SourceSelection = z.infer<typeof sourceSelectionSchema>;

type SelectedRange = Extract<SourceSelection, { mode: 'selected' }>['ranges'][number];

export interface SourceInput<Ref> {
  readonly key: string;
  readonly name: string;
  readonly reference: Ref;
  readonly document: Document;
}

function passageGroupSchema<Ref>(referenceSchema: z.ZodType<Ref>) {
  return z.object({
    index: natural,
    passages: z.array(
      z.object({
        marker: positive,
        documentKey: z.string(),
        name: z.string(),
        reference: referenceSchema,
        blockId: blockIdSchema,
        ordinal: natural,
        anchor: anchorSchema,
        start: natural,
        end: natural,
        text: z.string()
      })
    )
  });
}

export interface SourcePassage<Ref> {
  readonly marker: number;
  readonly documentKey: string;
  readonly name: string;
  readonly reference: Ref;
  readonly blockId: Block['id'];
  readonly ordinal: number;
  readonly anchor: Block['anchor'];
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export interface SourcePassageGroup<Ref> {
  readonly index: number;
  readonly passages: readonly SourcePassage<Ref>[];
}

export interface SourcePassagePlan<Ref> {
  readonly version: 1;
  readonly limits: SourcePlanLimits;
  readonly selection: SourceSelection;
  readonly pieces: readonly SourcePassageGroup<Ref>[];
}

/** A plan's schema, checking every bound again so a stored plan is trusted only when still valid. */
export function sourcePassagePlanSchema<Ref>(
  referenceSchema: z.ZodType<Ref>
): z.ZodType<SourcePassagePlan<Ref>> {
  return z
    .object({
      version: z.literal(1),
      limits: sourcePlanLimitsSchema,
      selection: sourceSelectionSchema,
      pieces: z.array(passageGroupSchema(referenceSchema))
    })
    .refine((plan) => validPlan(plan)) as z.ZodType<SourcePassagePlan<Ref>>;
}

function validPlan<Ref>(plan: SourcePassagePlan<Ref>): boolean {
  const { limits, pieces } = plan;

  if (!pieces.length || pieces.length > limits.maxPieces) return false;

  let chars = 0;
  let marker = 1;

  for (const [index, piece] of pieces.entries()) {
    if (!validPiece(piece, index, marker, limits)) return false;

    marker += piece.passages.length;
    chars += piece.passages.reduce((sum, passage) => sum + passage.text.length, 0);
  }

  return chars <= limits.maxPlanChars && serializedBytes(plan) <= limits.maxPlanBytes;
}

function validPiece<Ref>(
  piece: SourcePassageGroup<Ref>,
  index: number,
  marker: number,
  limits: SourcePlanLimits
): boolean {
  if (piece.index !== index || !piece.passages.length) return false;

  if (serializedBytes(piece) > limits.maxPieceBytes) return false;

  if (piece.passages.reduce((sum, passage) => sum + passage.text.length, 0) > limits.maxPieceChars)
    return false;

  return piece.passages.every(
    (passage, offset) =>
      passage.marker === marker + offset &&
      passage.end - passage.start === passage.text.length &&
      passage.text.length <= limits.maxPassageChars
  );
}

/** UTF-8 bytes of a value's JSON, with bigints as decimal strings. */
export function serializedBytes(value: unknown): number {
  return new TextEncoder().encode(stringify(value)).byteLength;
}

/** Runs `operation`, keeping a `StudyError` and wrapping any other failure as `invalid_input`. */
export function attempt<A>(operation: () => A, message: string): A {
  try {
    return operation();
  } catch (cause) {
    if (cause instanceof StudyError) throw cause;

    throw new StudyError('invalid_input', message, { cause });
  }
}

function invalid(message: string): never {
  throw new StudyError('invalid_input', message);
}

function exhausted(): never {
  throw new StudyError('not_enough', 'Context preparation scope exceeds the declared budget');
}

function safeEnd(text: string, start: number, end: number): number {
  if (
    end < text.length &&
    end > start &&
    /[\uD800-\uDBFF]/.test(text[end - 1]!) &&
    /[\uDC00-\uDFFF]/.test(text[end]!)
  )
    return end - 1;

  return end;
}

/** Splits documents into ordered, numbered passages grouped into pieces within `limits`. */
export function planSourcePassages<Ref>(options: {
  readonly documents: readonly SourceInput<Ref>[];
  readonly referenceSchema: z.ZodType<Ref>;
  readonly limits?: SourcePlanLimits;
  readonly selection: SourceSelection;
}): SourcePassagePlan<Ref> {
  return attempt(() => {
    const limits = sourcePlanLimitsSchema.parse(options.limits ?? defaultSourcePlanLimits);
    const selection = sourceSelectionSchema.parse(options.selection);

    validateDocuments(options.documents, options.referenceSchema);

    const selected = validateSelection(selection, options.documents);
    const builder = createPieceBuilder<Ref>(limits);

    for (const input of options.documents) {
      input.document.blocks.forEach((block, ordinal) => {
        const ranges = selected
          ? selected
              .filter((range) => range.documentKey === input.key && range.blockId === block.id)
              .sort((a, b) => a.start - b.start)
          : [{ start: 0, end: block.text.length }];

        for (const range of ranges) builder.add(input, block, ordinal, range);
      });
    }

    const pieces = builder.finish();

    if (!pieces.length) invalid('Context preparation scope is empty');

    const plan: SourcePassagePlan<Ref> = { version: 1, limits, selection, pieces };

    if (serializedBytes(plan) > limits.maxPlanBytes) exhausted();

    return sourcePassagePlanSchema(options.referenceSchema).parse(plan);
  }, 'Context preparation plan is invalid');
}

/** UTF-16 ranges of at most `maxChars` that never separate a surrogate pair. */
export function splitTextRanges(
  text: string,
  maxChars: number
): readonly { start: number; end: number }[] {
  if (!Number.isSafeInteger(maxChars) || maxChars < 1)
    invalid('Text range limit must be a positive safe integer');

  const ranges: { start: number; end: number }[] = [];
  let start = 0;

  do {
    const end = safeEnd(text, start, Math.min(text.length, start + maxChars));

    if (start < text.length && end === start) exhausted();

    ranges.push({ start, end });
    start = end;
  } while (start < text.length);

  return ranges;
}

function createPieceBuilder<Ref>(limits: SourcePlanLimits) {
  const pieces: { index: number; passages: SourcePassage<Ref>[] }[] = [];
  let current: { index: number; passages: SourcePassage<Ref>[] } = { index: 0, passages: [] };
  let chars = 0;
  let pieceChars = 0;
  let marker = 1;

  const flush = () => {
    if (!current.passages.length) return;

    pieces.push(current);

    if (pieces.length > limits.maxPieces) exhausted();

    current = { index: pieces.length, passages: [] };
    pieceChars = 0;
  };

  const append = (
    input: SourceInput<Ref>,
    block: Block,
    ordinal: number,
    range: { start: number; end: number }
  ) => {
    let start = range.start;
    let empty = start === range.end;

    while (start < range.end || empty) {
      if (pieceChars === limits.maxPieceChars) flush();

      const passage = (end: number): SourcePassage<Ref> => ({
        marker,
        documentKey: input.key,
        name: input.name,
        reference: input.reference,
        blockId: block.id,
        ordinal,
        anchor: block.anchor,
        start,
        end,
        text: block.text.slice(start, end)
      });
      let end = safeEnd(
        block.text,
        start,
        Math.min(range.end, start + limits.maxPieceChars - pieceChars)
      );
      const fits = (offset: number) =>
        serializedBytes({ ...current, passages: [...current.passages, passage(offset)] }) <=
        limits.maxPieceBytes;

      if ((end === start && !empty) || !fits(end)) {
        if (current.passages.length) {
          flush();
          continue;
        }

        end = fitEmptyPiece(block.text, start, end, empty, fits);
      }

      const part = passage(end);

      current.passages.push(part);
      marker++;
      chars += part.text.length;
      pieceChars += part.text.length;

      if (chars > limits.maxPlanChars) exhausted();

      start = end;
      empty = false;
    }
  };

  return {
    add(
      input: SourceInput<Ref>,
      block: Block,
      ordinal: number,
      range: { start: number; end: number }
    ) {
      if (chars + range.end - range.start > limits.maxPlanChars) exhausted();

      const text = block.text.slice(range.start, range.end);

      for (const part of splitTextRanges(text, limits.maxPassageChars))
        append(input, block, ordinal, {
          start: range.start + part.start,
          end: range.start + part.end
        });
    },
    finish() {
      flush();

      return pieces;
    }
  };
}

function fitTextEnd(
  text: string,
  start: number,
  end: number,
  fits: (end: number) => boolean
): number {
  const boundaries = [start];
  let offset = start;

  // A prefix ending inside a pair serializes as an escaped surrogate, so only code points count.
  for (const point of text.slice(start, end)) {
    offset += point.length;
    boundaries.push(offset);
  }

  let low = 0;
  let high = boundaries.length - 1;

  while (low < high) {
    const mid = Math.ceil((low + high) / 2);

    if (fits(boundaries[mid]!)) low = mid;
    else high = mid - 1;
  }

  return boundaries[low]!;
}

function fitEmptyPiece(
  text: string,
  start: number,
  end: number,
  empty: boolean,
  fits: (end: number) => boolean
): number {
  const fitted = safeEnd(text, start, fitTextEnd(text, start, end, fits));

  if ((!empty && fitted === start) || !fits(fitted)) exhausted();

  return fitted;
}

function validateDocuments<Ref>(
  documents: readonly SourceInput<Ref>[],
  referenceSchema: z.ZodType<Ref>
): void {
  if (!documents.length) invalid('Context preparation requires input');

  const keys = new Set<string>();

  for (const input of documents) {
    if (!input.key || keys.has(input.key)) invalid('Document keys must be unique and nonempty');

    keys.add(input.key);
    documentSchema.parse(input.document);
    referenceSchema.parse(input.reference);
  }
}

function validateSelection<Ref>(
  selection: SourceSelection,
  documents: readonly SourceInput<Ref>[]
): readonly SelectedRange[] | null {
  if (selection.mode === 'complete') return null;

  if (!selection.ranges.length) invalid('Selected processing requires explicit ranges');

  const ranges = [...selection.ranges];

  for (const [index, range] of ranges.entries()) {
    const input = documents.find((document) => document.key === range.documentKey);

    if (!input || !(range.end > range.start && validBlockTextRange(input.document, range)))
      invalid('Selected range is invalid');

    if (ranges.slice(0, index).some((prior) => rangesOverlap(prior, range)))
      invalid('Selected ranges overlap');
  }

  return ranges;
}

function rangesOverlap(prior: SelectedRange, range: SelectedRange): boolean {
  return (
    prior.documentKey === range.documentKey &&
    prior.blockId === range.blockId &&
    prior.start < range.end &&
    range.start < prior.end
  );
}
