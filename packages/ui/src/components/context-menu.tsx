import { ContextMenu as Primitive } from '@base-ui/react/context-menu';
import { DisclosureIcon, SelectedIcon } from '@study/icons';

import { cn } from '../utils.ts';
import { MenuItem, MenuSeparator } from './menu';

export const ContextMenu: typeof Primitive.Root = Primitive.Root;

export function ContextMenuTrigger({
  fill = false,
  className,
  ...props
}: Primitive.Trigger.Props & { fill?: boolean }) {
  return (
    <Primitive.Trigger
      className={(state) =>
        cn(fill && 'h-full', typeof className === 'function' ? className(state) : className)
      }
      {...props}
    />
  );
}

export const ContextMenuItem = MenuItem;

export const ContextMenuSeparator = MenuSeparator;

export function ContextMenuPopup({ className, children, ...props }: Primitive.Popup.Props) {
  return (
    <Primitive.Portal>
      <Primitive.Positioner className="study-menu-positioner" sideOffset={4}>
        <Primitive.Popup
          data-study-ui-portal=""
          className={cn('study-menu-popup', className)}
          {...props}
        >
          <div className="study-menu-scroll">{children}</div>
        </Primitive.Popup>
      </Primitive.Positioner>
    </Primitive.Portal>
  );
}

/** Groups related items, optionally under a `ContextMenuGroupLabel`. */
export const ContextMenuGroup: typeof Primitive.Group = Primitive.Group;

export function ContextMenuGroupLabel({ className, ...props }: Primitive.GroupLabel.Props) {
  return <Primitive.GroupLabel className={cn('study-menu-label', className)} {...props} />;
}

/** Nests a submenu: a `ContextMenuSubmenuTrigger` and a `ContextMenuSubmenuPopup`. */
export const ContextMenuSubmenu: typeof Primitive.SubmenuRoot = Primitive.SubmenuRoot;

export function ContextMenuSubmenuTrigger({
  className,
  children,
  ...props
}: Primitive.SubmenuTrigger.Props) {
  return (
    <Primitive.SubmenuTrigger
      className={cn('study-menu-item', className)}
      data-slot="menu-submenu-trigger"
      {...props}
    >
      {children}
      <DisclosureIcon aria-hidden="true" className="study-menu-submenu-icon" />
    </Primitive.SubmenuTrigger>
  );
}

export function ContextMenuSubmenuPopup({
  className,
  children,
  ...props
}: Primitive.Popup.Props) {
  return (
    <Primitive.Portal>
      <Primitive.Positioner className="study-menu-positioner" alignOffset={-5} sideOffset={0}>
        <Primitive.Popup
          data-study-ui-portal=""
          className={cn('study-menu-popup', className)}
          {...props}
        >
          <div className="study-menu-scroll">{children}</div>
        </Primitive.Popup>
      </Primitive.Positioner>
    </Primitive.Portal>
  );
}

export function ContextMenuCheckboxItem({
  className,
  children,
  ...props
}: Primitive.CheckboxItem.Props) {
  return (
    <Primitive.CheckboxItem className={cn('study-menu-item', className)} data-inset {...props}>
      <Primitive.CheckboxItemIndicator className="study-menu-indicator">
        <SelectedIcon aria-hidden="true" />
      </Primitive.CheckboxItemIndicator>
      {children}
    </Primitive.CheckboxItem>
  );
}

export const ContextMenuRadioGroup: typeof Primitive.RadioGroup = Primitive.RadioGroup;

export function ContextMenuRadioItem({
  className,
  children,
  ...props
}: Primitive.RadioItem.Props) {
  return (
    <Primitive.RadioItem className={cn('study-menu-item', className)} data-inset {...props}>
      <Primitive.RadioItemIndicator className="study-menu-indicator">
        <SelectedIcon aria-hidden="true" />
      </Primitive.RadioItemIndicator>
      {children}
    </Primitive.RadioItem>
  );
}

export type ItemDeletionActions = {
  onDeleteItem: () => void;
  onDeleteVersion: () => void;
  open: boolean;
  disabled?: boolean;
  versionDisabled?: boolean;
};
