import { MAX_EXPORT_BYTES } from '../../api/exports.ts';

/** Rules for exported material version files. */
export class MaterialVersionFileValidation {
  private constructor() {}

  /** An exported file never exceeds the export size limit. */
  static withinExportLimit(bytes: { length: number }): boolean {
    return bytes.length <= MAX_EXPORT_BYTES;
  }
}
