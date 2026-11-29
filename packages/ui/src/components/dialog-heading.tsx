import type { ReactNode } from 'react';

import { cn } from '../utils';
import { DialogHeader, DialogTitle, DialogDescription } from './dialog';

/**
 * Dialog title and optional help stay connected to the popup's accessible name and description.
 * `details` is a page's details sheet: compact on wide layouts, and on phones a grab handle
 * above a small title row that shares its line with the close button.
 */
export function DialogHeading({
  title,
  description,
  density
}: {
  title: ReactNode;
  description?: ReactNode;
  density?: 'compact' | 'details';
}) {
  const compact = density !== undefined;
  const details = density === 'details';

  return (
    <DialogHeader
      className={cn(
        compact && 'gap-1 py-4 pr-12',
        details && 'max-sm:gap-0 max-sm:pt-2 max-sm:pb-2 max-sm:pr-14'
      )}
    >
      {details && (
        <span
          aria-hidden="true"
          data-slot="dialog-grab-handle"
          className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-border sm:hidden"
        />
      )}
      <DialogTitle
        className={cn(
          compact && 'text-base leading-6',
          details &&
            'max-sm:flex max-sm:min-h-8 max-sm:items-center max-sm:text-sm max-sm:leading-5'
        )}
      >
        {title}
      </DialogTitle>
      {description && (
        <DialogDescription className={cn(compact && 'text-xs leading-4')}>
          {description}
        </DialogDescription>
      )}
    </DialogHeader>
  );
}
