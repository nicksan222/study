import { select } from '@ui-sdk/core/select';

import { partClasses } from '#ui/primitives/part-classes.style.ts';

export { PartAttributesProvider } from '#ui/primitives/part-classes.style.ts';

/** Rules live in `select-control.css`; the popup surface is shared with menus in `menu.css`. */
export const selectControlParts = partClasses(select, {
  trigger: 'study-select-trigger',
  value: 'study-select-value',
  content: 'study-select-popup',
  list: 'study-select-list',
  item: 'study-select-item',
  'item-text': 'study-select-value',
  'item-indicator': 'study-select-indicator',
  'scroll-up-arrow': 'study-select-scroll-arrow',
  'scroll-down-arrow': 'study-select-scroll-arrow'
});

export const SELECT_ICON_CLASS = 'study-select-icon';

/** Keeps the root out of layout, so the trigger sizes against the control's own container. */
export const SELECT_CONTROL_CLASS = 'study-select-control';
