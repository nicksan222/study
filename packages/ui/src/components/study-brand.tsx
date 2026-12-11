import mark from '#assets/logo/study-small.svg';

/** Compact lockup for the workspace and welcome dialog. */
export function StudyBrand({ name, compact = false }: { name: string; compact?: boolean }) {
  return (
    <span className="ui-brand">
      <img src={mark} width={26} height={26} alt={compact ? name : ''} />
      {!compact && name}
    </span>
  );
}
