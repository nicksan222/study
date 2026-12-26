import { Select } from '@base-ui/react/select';
import { SelectedIcon, ScrollOptionsDownIcon, ScrollOptionsUpIcon } from '@study/icons';
import type { FocusEvent, Ref } from 'react';
import { useEffect, useImperativeHandle, useRef } from 'react';

interface SelectControlProps {
  /** Lets another control send focus to the trigger. */
  ref?: Ref<HTMLButtonElement | null>;
  label: string;
  value: string;
  options: readonly {
    value: string;
    label: string;
    /** Tells options apart in the list; the closed control shows the label alone. */
    detail?: string;
    disabled?: boolean;
  }[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
  optionText?: 'truncate' | 'wrap';
}

interface ReturnFocus {
  trigger: HTMLButtonElement | null;
  popup: HTMLDivElement | null;
  open: boolean;
  pending: FocusOptions | null;
}

/** Focuses the trigger once it can take focus, unless focus has since moved elsewhere. */
function restoreTriggerFocus(state: ReturnFocus) {
  const { trigger, pending } = state;

  if (!trigger || !pending || state.open) return;

  const active = trigger.ownerDocument.activeElement;

  if (active === trigger) return;

  if (active && active !== trigger.ownerDocument.body && !state.popup?.contains(active)) {
    state.pending = null;

    return;
  }

  if (!trigger.disabled) trigger.focus(pending);
}

/**
 * Returns focus to the trigger after a selection closes the popup.
 *
 * Callers commonly disable the select while the chosen value saves. The browser cannot focus a
 * disabled trigger and drops focus that is already on it, so the popup's own return would land on
 * the trigger or the page depending on which happens first. The restore waits until the trigger is
 * enabled again and shows the focus ring only after keyboard selection.
 */
function useTriggerReturnFocus(ref?: Ref<HTMLButtonElement | null>) {
  const state = useRef<ReturnFocus>({ trigger: null, popup: null, open: false, pending: null });

  useImperativeHandle<HTMLButtonElement | null, HTMLButtonElement | null>(
    ref,
    () => state.current.trigger,
    []
  );

  useEffect(() => {
    const current = state.current;

    if (!current.trigger) return;

    const observer = new MutationObserver(() => restoreTriggerFocus(current));

    observer.observe(current.trigger, { attributes: true, attributeFilter: ['disabled'] });

    return () => observer.disconnect();
  }, []);

  return {
    trigger: (element: HTMLButtonElement | null) => {
      state.current.trigger = element;
    },
    popup: (element: HTMLDivElement | null) => {
      state.current.popup = element;
    },
    onOpenChange: (open: boolean) => {
      state.current.open = open;

      if (open) state.current.pending = null;
    },
    finalFocus: (closeType: string) => {
      const current = state.current;

      current.pending = { preventScroll: true, focusVisible: closeType === 'keyboard' };
      queueMicrotask(() => restoreTriggerFocus(current));

      return false;
    },
    /** Leaving the enabled trigger ends the restore; losing focus to disablement keeps it. */
    onTriggerBlur: (event: FocusEvent<HTMLButtonElement>) => {
      if (!event.currentTarget.disabled) state.current.pending = null;
    }
  };
}

/** Renders a labelled keyboard select with optional wrapping for portalled option text. */
export function SelectControl({
  ref,
  label,
  value,
  options,
  onValueChange,
  disabled,
  optionText = 'truncate'
}: SelectControlProps) {
  const focus = useTriggerReturnFocus(ref);

  return (
    <Select.Root
      value={value}
      items={options}
      disabled={disabled}
      onOpenChange={focus.onOpenChange}
      onValueChange={(nextValue) => {
        if (nextValue !== null) onValueChange(nextValue);
      }}
    >
      <Select.Trigger
        ref={focus.trigger}
        aria-label={label}
        className="study-select-trigger"
        onBlur={focus.onTriggerBlur}
      >
        <Select.Value className="study-select-value" />
        <Select.Icon className="study-select-icon">
          <ScrollOptionsDownIcon aria-hidden="true" size={14} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          className="study-menu-positioner"
          align="start"
          alignItemWithTrigger={false}
          sideOffset={4}
        >
          <Select.Popup
            ref={focus.popup}
            finalFocus={focus.finalFocus}
            data-study-ui-portal=""
            className="study-select-popup"
            data-option-text={optionText}
          >
            <Select.ScrollUpArrow className="study-select-scroll-arrow" aria-hidden="true">
              <ScrollOptionsUpIcon size={16} />
            </Select.ScrollUpArrow>
            <Select.List aria-label={label} className="study-select-list">
              {options.map((option) => (
                <Select.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  className="study-select-item"
                >
                  <Select.ItemText className="study-select-value">{option.label}</Select.ItemText>
                  {option.detail && <span className="study-select-detail">{option.detail}</span>}
                  <Select.ItemIndicator className="study-select-indicator">
                    <SelectedIcon size={16} aria-hidden="true" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
            <Select.ScrollDownArrow className="study-select-scroll-arrow" aria-hidden="true">
              <ScrollOptionsDownIcon size={16} />
            </Select.ScrollDownArrow>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
