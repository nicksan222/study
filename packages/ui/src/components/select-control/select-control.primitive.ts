import { createSelectController } from '@ui-sdk/react/select';
import { useState } from 'react';

import { createEscapeContainment } from '#ui/primitives/escape-containment.primitive.ts';
import { createReturnFocus } from '#ui/primitives/return-focus.primitive.ts';

export {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectList,
  SelectScrollDownArrow,
  SelectScrollUpArrow,
  SelectTrigger,
  SelectValue
} from '@ui-sdk/react/select';

function createSelectControl() {
  const controller = createSelectController();
  const focus = createReturnFocus();
  const escape = createEscapeContainment(controller);

  return {
    rootProps: { controller, onOpenChange: focus.onOpenChange },
    triggerProps: { ...focus.triggerProps, ...escape.triggerProps },
    contentProps: { ...focus.contentProps, ...escape.contentProps }
  };
}

/** Select behavior with Study's focus return and Escape handling, as props for each part. */
export function useSelectControl() {
  const [control] = useState(createSelectControl);

  return control;
}
