import { ExpectedValue } from '../../core/errors/expected-value.ts';
import * as featureErrors from '../errors.ts';

/** A learning row or value the surrounding read guarantees; its absence is an internal failure. */
export const learningRow = new ExpectedValue(featureErrors.internalFailure);
