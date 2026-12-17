import { ExpectedValue } from '#core/errors';

import * as featureErrors from '../errors.ts';

/** A material-feature row a read expected to find; its absence is a missing material resource. */
export const materialResource = new ExpectedValue(featureErrors.missingMaterialResource);
