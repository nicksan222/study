import { SelectedIcon, ScrollOptionsDownIcon, ScrollOptionsUpIcon } from '@study/icons';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectList,
  SelectScrollDownArrow,
  SelectScrollUpArrow,
  SelectTrigger,
  SelectValue,
  useSelectControl
} from './select-control.primitive.ts';
import {
  PartAttributesProvider,
  SELECT_ICON_CLASS,
  selectControlParts
} from './select-control.style.ts';

interface SelectControlProps {
  label: string;
  value: string;
  options: readonly { value: string; label: string; disabled?: boolean }[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
  optionText?: 'truncate' | 'wrap';
}

/** Renders a labelled keyboard select with optional wrapping for option text. */
export function SelectControl({
  label,
  value,
  options,
  onValueChange,
  disabled,
  optionText = 'truncate'
}: SelectControlProps) {
  const { rootProps, triggerProps, contentProps } = useSelectControl();

  return (
    <PartAttributesProvider {...selectControlParts}>
      <Select
        {...rootProps}
        value={value}
        disabled={disabled}
        onValueChange={(nextValue) => {
          if (nextValue !== null) onValueChange(nextValue);
        }}
      >
        <SelectTrigger {...triggerProps} aria-label={label}>
          <SelectValue />
          <span className={SELECT_ICON_CLASS}>
            <ScrollOptionsDownIcon aria-hidden="true" size={14} />
          </span>
        </SelectTrigger>
        <SelectContent
          {...contentProps}
          align="start"
          sideOffset={4}
          data-study-ui-portal=""
          data-option-text={optionText}
        >
          <SelectScrollUpArrow>
            <ScrollOptionsUpIcon size={16} />
          </SelectScrollUpArrow>
          <SelectList>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
                <SelectItemText>{option.label}</SelectItemText>
                <SelectItemIndicator>
                  <SelectedIcon size={16} aria-hidden="true" />
                </SelectItemIndicator>
              </SelectItem>
            ))}
          </SelectList>
          <SelectScrollDownArrow>
            <ScrollOptionsDownIcon size={16} />
          </SelectScrollDownArrow>
        </SelectContent>
      </Select>
    </PartAttributesProvider>
  );
}
