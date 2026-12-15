import { ExpectedValue } from '../../core/errors/expected-value.ts';
import * as featureErrors from '../errors.ts';

/** Page store rows that a read relies on; a missing row is a missing Page resource. */
export const pageResource = new ExpectedValue(featureErrors.pageResourceNotFound);
