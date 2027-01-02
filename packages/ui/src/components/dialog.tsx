import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { CloseIcon } from '@study/icons';
import { createContext, use, useLayoutEffect, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { cn } from '../utils.ts';
import { Button } from './button.tsx';
import { leavesEscapeToTopDialog, openLayer } from './dialog-layers.ts';
import type { DialogLayer } from './dialog-layers.ts';
import {
  DIALOG_BACKDROP_CLASS,
  DIALOG_MOBILE_SHEET_CLASS,
  DIALOG_POPUP_CLASS
} from './dialog-styles.ts';
import { observeVisualViewport } from './visual-viewport';

const ControlledOpenContext = createContext<boolean | undefined>(undefined);

const LayerContext = createContext<DialogLayer | null>(null);

function RetainedWhileClosed({ open, children }: { open: boolean; children: ReactNode }) {
  const controlledOpen = use(ControlledOpenContext);
  const isOpen = open && controlledOpen !== false;
  const [retained, setRetained] = useState(children);
  const layer = use(LayerContext);

  useLayoutEffect(() => (isOpen && layer ? openLayer(layer) : undefined), [isOpen, layer]);

  if (isOpen && retained !== children) {
    setRetained(children);
  }

  return isOpen ? children : retained;
}

function renderRetainedPopup(props: ComponentProps<'div'>, state: { open: boolean }) {
  return (
    <div {...props}>
      <RetainedWhileClosed open={state.open}>{props.children}</RetainedWhileClosed>
    </div>
  );
}

function Dialog<Payload>({ onOpenChange, ...props }: DialogPrimitive.Root.Props<Payload>) {
  const parent = use(LayerContext);
  const [layer] = useState<DialogLayer>(() => ({ parent }));

  return (
    <LayerContext value={layer}>
      <ControlledOpenContext value={props.open}>
        <DialogPrimitive.Root
          {...props}
          onOpenChange={(open, details) => {
            if (!leavesEscapeToTopDialog(layer, details)) onOpenChange?.(open, details);
          }}
        />
      </ControlledOpenContext>
    </LayerContext>
  );
}

const DialogClose = DialogPrimitive.Close;

const DialogTrigger = DialogPrimitive.Trigger;

/** Desktop widths of the designed dialogs; phones present every size as a full-width sheet. */
const popupSizes = {
  sm: 'max-w-[27.5rem]',
  default: 'max-w-[30rem]',
  lg: 'max-w-[35rem]',
  xl: 'max-w-[45rem]',
  wide: 'max-w-[60rem]'
} as const;

const popupClasses = {
  default: '',
  identity: 'ui-identity-dialog',
  'notebook-editor': 'notebook-editor-dialog',
  'workspace-context': 'note-context-dialog',
  'practice-generation': 'study-generation-dialog',
  'practice-details': 'study-practice-details-dialog'
} as const;

/** Keep the mobile composer inside the visible viewport when the keyboard opens. */
function fitVisibleViewport(element: HTMLDivElement | null): (() => void) | undefined {
  if (!element) return;

  return observeVisualViewport(element.ownerDocument.documentElement, (viewport, zoom) => {
    element.style.setProperty('--practice-viewport-height', `${viewport.height / zoom}px`);
    element.style.setProperty('--practice-viewport-top', `${viewport.offsetTop / zoom}px`);
    element.style.setProperty('--practice-viewport-width', `${viewport.width / zoom}px`);
    element.style.setProperty('--practice-viewport-left', `${viewport.offsetLeft / zoom}px`);
  });
}

/** The corner close button; phone sheets pull it toward the edge, or beside a grab handle's title. */
function DialogCornerClose({ label, sheet }: { label: string; sheet: boolean }) {
  return (
    <DialogPrimitive.Close
      aria-label={label}
      className={cn(
        'absolute end-3 top-4',
        sheet && 'max-sm:end-1 max-sm:top-2',
        'max-sm:group-has-[[data-slot=dialog-grab-handle]]/dialog:end-4 max-sm:group-has-[[data-slot=dialog-grab-handle]]/dialog:top-[1.375rem]'
      )}
      render={<Button size="icon-sm" variant="ghost" />}
    >
      <CloseIcon />
    </DialogPrimitive.Close>
  );
}

/** Composes the portal surface with the chosen size, backdrop and dismissal control. */
function DialogPopup({
  className,
  viewportClassName,
  backdropClassName,
  children,
  showCloseButton = true,
  keepMounted = false,
  closeLabel,
  bottomStickOnMobile = true,
  variant = 'default',
  size = 'default',
  ...props
}: DialogPrimitive.Popup.Props & {
  viewportClassName?: string;
  backdropClassName?: string;
  showCloseButton?: boolean;
  keepMounted?: boolean;
  closeLabel: string;
  bottomStickOnMobile?: boolean;
  size?: keyof typeof popupSizes;
  variant?: keyof typeof popupClasses;
}) {
  const practiceViewport = variant === 'practice-generation';

  return (
    <DialogPrimitive.Portal keepMounted={keepMounted}>
      <DialogPrimitive.Backdrop
        forceRender
        className={cn(
          DIALOG_BACKDROP_CLASS,
          variant === 'notebook-editor' && 'notebook-editor-backdrop',
          backdropClassName
        )}
        data-slot="dialog-backdrop"
      />
      <DialogPrimitive.Viewport
        ref={practiceViewport ? fitVisibleViewport : undefined}
        className={cn(
          'fixed inset-0 z-50 grid grid-rows-[1fr_auto_1fr] justify-items-center p-4',
          bottomStickOnMobile && 'max-sm:grid-rows-[1fr_auto] max-sm:p-0 max-sm:pt-12',
          practiceViewport && 'study-practice-dialog-viewport',
          viewportClassName
        )}
        data-slot="dialog-viewport"
      >
        <DialogPrimitive.Popup
          data-study-ui-portal=""
          className={cn(
            DIALOG_POPUP_CLASS,
            'group/dialog row-start-2 max-h-full text-popover-foreground',
            popupSizes[size],
            popupClasses[variant],
            bottomStickOnMobile && DIALOG_MOBILE_SHEET_CLASS,
            className
          )}
          data-slot="dialog-popup"
          render={renderRetainedPopup}
          {...props}
        >
          {children}
          {showCloseButton && <DialogCornerClose label={closeLabel} sheet={bottomStickOnMobile} />}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPrimitive.Portal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 p-6 pb-4 max-sm:px-4 max-sm:pt-4 in-[[data-slot=dialog-popup]:has([data-slot=dialog-panel])]:pb-3',
        className
      )}
      data-slot="dialog-header"
      {...props}
    />
  );
}

/** Scrollable dialog content keeps shared padding and leaves its heading visible. */
function DialogBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      {...props}
      className={cn(
        'min-h-0 space-y-3 overflow-y-auto px-6 pb-6 max-sm:px-4 max-sm:pb-4',
        className
      )}
    />
  );
}

function DialogFooter({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<'div'> & {
  variant?: 'default' | 'bare';
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap justify-end gap-2 px-6 max-sm:px-4 sm:rounded-b-[calc(var(--radius-2xl)-1px)]',
        variant === 'default' && 'border-t bg-muted/60 py-3.5',
        variant === 'bare' && 'py-4',
        className
      )}
      data-slot="dialog-footer"
      {...props}
    />
  );
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      className={cn('wrap-anywhere font-semibold text-lg leading-6', className)}
      data-slot="dialog-title"
      {...props}
    />
  );
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      className={cn('text-sm leading-5 text-muted-foreground', className)}
      data-slot="dialog-description"
      {...props}
    />
  );
}

export {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogFooter,
  DialogBody,
  DialogTitle,
  DialogDescription,
  DialogClose,
  DialogTrigger
};
