import { useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';

import './file-drop-zone.css';

/**
 * One file from a picker, a drop or the keyboard. The zone is a button, so it keeps native
 * focus and activation; dragging files over it highlights it, and only the first file is taken.
 */
export function FileDropZone({
  accept,
  label,
  hint,
  icon,
  disabled = false,
  onFile
}: {
  /** The file input's `accept` list, such as `.md,.txt`. */
  accept: string;
  label: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  return (
    <>
      <button
        type="button"
        className="ui-file-drop-zone"
        disabled={disabled}
        data-dragging={dragging ? '' : undefined}
        onClick={() => input.current?.click()}
        onDragEnter={(event) => {
          if (disabled || !carriesFiles(event)) return;

          event.preventDefault();
          setDragging(true);
        }}
        onDragOver={(event) => {
          if (disabled || !carriesFiles(event)) return;

          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          setDragging(false);

          if (disabled || !carriesFiles(event)) return;

          event.preventDefault();
          const file = event.dataTransfer.files[0];

          if (file) onFile(file);
        }}
      >
        {icon && (
          <span className="ui-file-drop-zone-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <span className="ui-file-drop-zone-label">{label}</span>
        {hint && <span className="ui-file-drop-zone-hint">{hint}</span>}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];

          event.currentTarget.value = '';

          if (file) onFile(file);
        }}
      />
    </>
  );
}
