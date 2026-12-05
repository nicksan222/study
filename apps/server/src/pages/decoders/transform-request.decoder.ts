import { storedTransformRequestSchema, transformReportSchema } from '@study/contracts';
import type { StoredTransformRequest, TransformReport } from '@study/contracts';

import {
  parseStored as decodeStored,
  stringify as encodeStored
} from '../../core/workflows/schema-json.service.ts';

export function decodeTransformRequest(text: string): StoredTransformRequest {
  return decodeStored(storedTransformRequestSchema, text);
}

export function encodeTransformRequest(value: StoredTransformRequest): string {
  return encodeStored(storedTransformRequestSchema.parse(value));
}

export function decodeTransformReport(text: string): TransformReport {
  return decodeStored(transformReportSchema, text);
}

export function encodeTransformReport(value: TransformReport): string {
  return encodeStored(transformReportSchema.parse(value));
}
