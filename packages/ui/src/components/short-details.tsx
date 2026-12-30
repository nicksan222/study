import type { ComponentProps, ReactNode } from 'react';

import { Button } from './button.tsx';

type ShortDetailsProps = Readonly<{
  title: string;
  /** Where a short stands in a series, such as "Part 2 of 4". */
  part: string | undefined;
  /** What is worth saying about its video or its series. */
  note: string | undefined;
  children: ReactNode;
}>;

export function ShortDetails({ title, part, note, children }: ShortDetailsProps) {
  return (
    <>
      <div className="ui-short-summary">
        <h2 className="ui-short-title">{title}</h2>
        {part !== undefined && <p className="ui-short-part">{part}</p>}
        {note !== undefined && (
          <p className="ui-short-part ui-short-note" role="status">
            {note}
          </p>
        )}
      </div>
      <div className="ui-short-actions">{children}</div>
    </>
  );
}

type ShortActionProps = Readonly<{ icon: ReactNode; label: string }> &
  Omit<ComponentProps<typeof Button>, 'children'>;

/** An action beside a short's title: its icon stands alone where there is little room. */
export function ShortAction({ icon, label, ...button }: ShortActionProps) {
  return (
    <Button variant="outline" {...button}>
      {icon}
      <span className="ui-short-action-label">{label}</span>
    </Button>
  );
}

/** Stands in the frame while there is no video to play. */
export function ShortsNotice({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="ui-shorts-notice">{children}</div>;
}

/** Titled passages about a short, for its dialog. */
export function ShortAbout({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="ui-short-about">{children}</div>;
}
