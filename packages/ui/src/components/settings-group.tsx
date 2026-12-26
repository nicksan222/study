import { useId } from 'react';
import type { ReactNode } from 'react';

export function SettingsGroup({
  children,
  variant
}: {
  children: ReactNode;
  /** Many like rows: closer together, ruled apart, and skipped by rendering while off screen. */
  variant?: 'list';
}) {
  return (
    <div className="settings-group" data-variant={variant}>
      {children}
    </div>
  );
}

/** Label-value facts about one setting, such as a download's model, status and size. */
export function SettingsFacts({
  items
}: {
  items: readonly { label: string; value: ReactNode }[];
}) {
  return (
    <dl className="settings-facts">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function SettingsRow({
  title,
  description,
  icon,
  width,
  children
}: {
  title: string;
  description?: string;
  /** Decorative glyph that identifies the row's kind; it is hidden from assistive technology. */
  icon?: ReactNode;
  /** Free-text values, such as a name, need room for their typical length. */
  width?: 'wide';
  children: ReactNode;
}) {
  const id = useId();

  return (
    <div
      className="settings-row"
      data-has-control={children != null}
      data-has-icon={icon != null || undefined}
      role="group"
      aria-labelledby={id}
      aria-describedby={description ? `${id}-description` : undefined}
    >
      {icon != null && (
        <span className="settings-row-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <div className="settings-row-copy">
        <h4 id={id}>{title}</h4>
        {description && <p id={`${id}-description`}>{description}</p>}
      </div>
      {children != null && (
        <div className="settings-row-control" data-width={width}>
          {children}
        </div>
      )}
    </div>
  );
}
