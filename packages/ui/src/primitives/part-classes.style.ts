import type { PartAttributes, Primitive, SlotName } from '@ui-sdk/core';

import { cn } from '../utils.ts';

export { PartAttributesProvider } from '@ui-sdk/react/primitive';

/**
 * Assigns class names to a UI SDK primitive's parts by slot. Spread the result on
 * `PartAttributesProvider` around the primitive's root.
 */
export function partClasses<P extends Primitive>(
  primitive: P,
  classes: Partial<Record<SlotName<P>, string>>
): { primitive: P; attributes: PartAttributes<P> } {
  return {
    primitive,
    attributes: (slot, { className, ...props }) => ({
      ...props,
      className: cn(classes[slot], typeof className === 'string' && className)
    })
  };
}
