import { cva } from 'class-variance-authority';
import type { VariantProps } from 'class-variance-authority';
// Adapted from shadcn/ui (MIT). See ../vendor/shadcn/LICENSE.
import * as React from 'react';

import { cn } from '../utils';

const bubbleVariants = cva(
  'group/bubble relative flex w-fit max-w-[80%] min-w-0 flex-col gap-1 group-data-[align=end]/message:self-end data-[align=end]:self-end data-[variant=ghost]:max-w-full',
  {
    variants: {
      variant: {
        muted: '*:data-[slot=bubble-content]:bg-muted',
        ghost:
          'border-none *:data-[slot=bubble-content]:rounded-none *:data-[slot=bubble-content]:bg-transparent *:data-[slot=bubble-content]:p-0'
      }
    }
  }
);

function Bubble({
  variant,
  align = 'start',
  className,
  ...props
}: React.ComponentProps<'div'> & {
  variant: NonNullable<VariantProps<typeof bubbleVariants>['variant']>;
  align?: 'start' | 'end';
}) {
  return (
    <div
      data-slot="bubble"
      data-variant={variant}
      data-align={align}
      className={cn(bubbleVariants({ variant }), className)}
      {...props}
    />
  );
}

function BubbleContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="bubble-content"
      className={cn(
        'w-fit max-w-full min-w-0 overflow-hidden rounded-xl border border-transparent px-3 py-2 text-sm leading-relaxed wrap-break-word group-data-[align=end]/bubble:self-end',
        className
      )}
      {...props}
    />
  );
}

export { Bubble, BubbleContent };
