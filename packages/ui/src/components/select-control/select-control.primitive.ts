import { createChange, definePrimitive } from '@ui-sdk/core';
import type { ChangeDetails, ChangeSource } from '@ui-sdk/core';
import type { SelectOpenChangeReason, SelectValueChangeReason } from '@ui-sdk/core/select';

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
  onValueChange?: (value: string, details: ChangeDetails<SelectValueChangeReason>) => void;
}

/** What the select inside reports, passed on so callers hear the original cause. */
interface ChangeCause<Reason extends string> {
  reason: Reason;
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
        context.element('root')?.querySelector<HTMLElement>('[data-slot="select-trigger"]') ??
        undefined
    });

    function setOpen(open: boolean, cause: ChangeCause<SelectOpenChangeReason>) {
      if (open) returnFocus.release();

      return change('open', open, { ...cause });
    }

    return {
      setOpen,
      setValue(value: string, cause: ChangeCause<SelectValueChangeReason>) {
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
