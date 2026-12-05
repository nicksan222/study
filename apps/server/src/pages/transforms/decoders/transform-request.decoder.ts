import { parseStored, stringify } from '#core/workflows/schema-json.service';

import {
  storedTransformRequestSchema,
  transformReportSchema
} from '../../entities/page-transform.entity.ts';
import type {
  StoredTransformRequest,
  TransformReport
} from '../../entities/page-transform.entity.ts';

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
