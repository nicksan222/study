import type { ReactNode } from 'react';

type ShortDetailsProps = Readonly<{
  title: string;
  /** Where a short stands in a series, such as "Part 2 of 4". */
  part?: string | undefined;
  children?: ReactNode;
}>;

export function ShortDetails({ title, part, children }: ShortDetailsProps) {
  return (
    <>
      <div>
        <h2 className="ui-short-title">{title}</h2>
        {part !== undefined && <p className="ui-short-part">{part}</p>}
      </div>
      <div className="ui-short-actions">{children}</div>
    </>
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
