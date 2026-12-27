import { useRef, useState } from 'react';
import type { DragEvent, ReactNode, RefObject } from 'react';

import './file-drop-zone.css';

interface DropZoneProps {
  label: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
}

/** A file and where it sits, starting with the chosen folder's own name. */
export interface FolderFile {
  path: string;
  file: File;
}

/**
 * One file from a picker, a drop or the keyboard. The zone is a button, so it keeps native
 * focus and activation; dragging files over it highlights it, and only the first file is taken.
 */
export function FileDropZone({
  accept,
  onFile,
  ...zone
}: DropZoneProps & {
  /** The file input's `accept` list, such as `.md,.txt`. */
  accept: string;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);

  return (
    <>
      <DropZone
        {...zone}
        input={input}
        onDrop={(transfer) => {
          const file = transfer.files[0];

          if (file) onFile(file);
        }}
      />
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

/** One whole folder, picked or dropped. Hidden files and folders are left out. */
export function FolderDropZone({
  onFolder,
  ...zone
}: DropZoneProps & { onFolder: (files: Promise<FolderFile[]>) => void }) {
  const input = useRef<HTMLInputElement>(null);

  return (
    <>
      <DropZone
        {...zone}
        input={input}
        onDrop={(transfer) => {
          // The transfer is emptied after this event, so its entry is taken before reading.
          const entry = transfer.items[0]?.webkitGetAsEntry();

          if (entry?.isDirectory) onFolder(entryFiles(entry, entry.name));
        }}
      />
      <input
        ref={(element) => {
          input.current = element;
          element?.setAttribute('webkitdirectory', '');
        }}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])]
            .map((file) => ({ path: file.webkitRelativePath, file }))
            .filter(({ path }) => !path.split('/').slice(1).some(isHidden));

          event.currentTarget.value = '';

          if (files.length) onFolder(Promise.resolve(files));
        }}
      />
    </>
  );
}

function DropZone({
  label,
  hint,
  icon,
  disabled = false,
  input,
  onDrop
}: DropZoneProps & {
  input: RefObject<HTMLInputElement | null>;
  onDrop: (transfer: DataTransfer) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

  return (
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
        onDrop(event.dataTransfer);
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
  );
}

const isHidden = (name: string) => name.startsWith('.');

async function entryFiles(entry: FileSystemEntry, path: string): Promise<FolderFile[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject)
    );

    return [{ path, file }];
  }

  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const files: FolderFile[] = [];

  // A reader hands out its entries in batches and ends with an empty one.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject)
    );

    if (!batch.length) return files;

    const children = batch.filter((child) => !isHidden(child.name));

    files.push(
      ...(
        await Promise.all(children.map((child) => entryFiles(child, `${path}/${child.name}`)))
      ).flat()
    );
  }
}
