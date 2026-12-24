import { createChange, definePrimitive } from '@ui-sdk/core';
import type { ChangeSource } from '@ui-sdk/core';

import { createEscapeContainment } from '#ui/primitives/escape-containment.primitive.ts';
import { createReturnFocus } from '#ui/primitives/return-focus.primitive.ts';

export { usePart, usePrimitive } from '@ui-sdk/react/primitive';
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

interface SelectControlOptions {
  value: string;
  disabled?: boolean;
  onValueChange?: (value: string) => void;
}

interface ChangeCause {
  reason: string;
  event?: Event;
  source?: ChangeSource;
}

/** Wraps UI SDK's select, whose value and open state it owns, with Study's focus and Escape rules. */
export const selectControl = definePrimitive({
  name: 'select-control',
  options: { value: 'string', disabled: 'boolean', onValueChange: 'callback' },
  controlled: ['value'],
  state: (options: SelectControlOptions) => ({ value: options.value, open: false }),
  sync: (options) => ({ value: options.value }),
  api: (context) => {
    const change = createChange(context);
    const returnFocus = createReturnFocus(context, {
      target: () =>
        context.element('root')?.querySelector<HTMLElement>('[role="combobox"]') ?? undefined
    });

    function setOpen(open: boolean, cause: ChangeCause) {
      if (open) returnFocus.release();

      return change('open', open, { ...cause });
    }

    return {
      setOpen,
      setValue(value: string, cause: ChangeCause) {
        returnFocus.hold();

        return change('value', value, { ...cause });
      },
      returnFocus,
      escape: createEscapeContainment(context, {
        close: (event) => setOpen(false, { reason: 'escape-key', event })
      })
    };
  },
  slots: (slot) => ({
    root: slot({
      state: ({ value, open }) => ({ value, open }),
      on: {
        keydown: (event, { api }) => api.escape.keydown(event),
        focusout: (event, { api }) => api.returnFocus.focusout(event)
      }
    })
  }),
  // The select inside is the labelled control that agents find and set.
  agent: { shown: () => false }
});
