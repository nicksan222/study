import type { StudyError } from '../../api/errors.ts';

/** A value a read guarantees; a missing one is reported with the owning feature's error. */
export class ExpectedValue {
  constructor(private readonly missing: () => StudyError) {}

  /** Returns the value, or throws the owner's error when it is null or undefined. */
  of<T>(value: T | null | undefined): T {
    if (value === undefined || value === null) throw this.missing();

    return value;
  }
}
