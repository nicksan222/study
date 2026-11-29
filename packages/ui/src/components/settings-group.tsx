import { useId } from 'react';
import type { ReactNode } from 'react';

export function SettingsGroup({ children }: { children: ReactNode }) {
  return <div className="settings-group">{children}</div>;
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
  children
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const id = useId();

  return (
    <div
      className="settings-row"
      data-has-control={children != null}
      role="group"
      aria-labelledby={id}
      aria-describedby={description ? `${id}-description` : undefined}
    >
      <div className="settings-row-copy">
        <h4 id={id}>{title}</h4>
        {description && <p id={`${id}-description`}>{description}</p>}
      </div>
      {children != null && <div className="settings-row-control">{children}</div>}
    </div>
  );
}
