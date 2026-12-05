import { storedTransformRequestSchema, transformReportSchema } from '@study/contracts';
import type { StoredTransformRequest, TransformReport } from '@study/contracts';

import { parseStored, stringify } from '../../../core/workflows/schema-json.service.ts';

export function decodeTransformRequest(text: string): StoredTransformRequest {
  return parseStored(storedTransformRequestSchema, text);
}

export function encodeTransformRequest(value: StoredTransformRequest): string {
  return stringify(storedTransformRequestSchema.parse(value));
}

export function decodeTransformReport(text: string): TransformReport {
  return parseStored(transformReportSchema, text);
}

export function encodeTransformReport(value: TransformReport): string {
  return stringify(transformReportSchema.parse(value));
}
