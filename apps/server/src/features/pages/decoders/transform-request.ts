/** @file Defines canonical persisted Page transform request and report codecs. */

import * as t from '@study/contracts';
import { Schema } from 'effect';

export const transformRequestCodec = Schema.fromJsonString(
  Schema.toCodecJson(t.storedTransformRequestSchema)
);

export const transformReportCodec = Schema.fromJsonString(
  Schema.toCodecJson(t.transformReportSchema)
);
