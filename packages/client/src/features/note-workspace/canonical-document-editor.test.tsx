import { createBlock, contentSnapshotIdSchema, sourceIdSchema } from '@study/server/api';
import type { RichNoteEditorHandle, RichNoteSelection, StructuredEditorLabels } from '@study/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { useImperativeHandle } from 'react';
import type { ReactNode, Ref } from 'react';
import { vi } from 'vite-plus/test';

import { test } from '#client/test/scenarios.tsx';

import { blankDocument } from '../document-editing/test-support';
import {
  documentToEditor,
  editorToDocument
} from '../document-presentation/document-editor-content';
import type * as Module from './canonical-document-editor';

let CanonicalDocumentEditor: typeof Module.CanonicalDocumentEditor;

let urls: Record<string, string>;

let calls: (
  | { action: 'restore'; selection: RichNoteSelection }
  | { action: 'insert'; append: boolean }
)[];

const labels = new Proxy({} as StructuredEditorLabels, { get: (_, key) => String(key) });

test.beforeEach(async ({ moduleMocks }) => {
  urls = {};
  calls = [];
  moduleMocks.use(
    vi.doMock('#client/lib/workspace-preferences.queries.ts', () => ({
      useWorkspacePreferences: () => ({})
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/document-presentation/index.ts', () => ({
      documentToEditor,
      editorToDocument,
      useDocumentEditorImages: () => ({ urls }),
      useStructuredEditorLabels: () => labels
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/voice/index.ts', () => ({
      DictationButton: ({
        onCaptureStart,
        onTranscript
      }: {
        onCaptureStart: () => void;
        onTranscript: (text: string) => void;
      }) => (
        <>
          <button onClick={onCaptureStart}>Capture</button>
          <button onClick={() => onTranscript('Spoken')}>Finish</button>
        </>
      )
    }))
  );
  moduleMocks.use(
    vi.doMock('@study/ui', () => ({
      StructuredEditor: ({
        ref,
        toolbarEnd
      }: {
        ref: Ref<RichNoteEditorHandle>;
        toolbarEnd: ReactNode;
      }) => {
        useImperativeHandle(ref, () => ({
          selection: () => ({ kind: 'text', anchor: 3, head: 7 }),
          restoreSelection: (selection) => {
            calls.push({ action: 'restore', selection });
          },
          insertPlainText(_text, options) {
            calls.push({ action: 'insert', append: options?.append ?? false });
          }
        }));

        return toolbarEnd;
      }
    }))
  );
  CanonicalDocumentEditor = (await import('./canonical-document-editor')).CanonicalDocumentEditor;
});

for (const contentChanged of [false, true]) {
  test(`uses ${contentChanged ? 'document end after a content edit' : 'captured selection after preview resolution'}`, ({
    expect
  }) => {
    const document = {
      ...blankDocument(),
      blocks: [
        createBlock({
          type: 'paragraph',
          inlines: [{ type: 'text', text: 'Original content', marks: [] }]
        }),
        createBlock({
          type: 'image',
          sourceId: sourceIdSchema.parse(42n),
          revision: 1,
          alt: 'Preview'
        })
      ]
    };
    const props = {
      document,
      snapshotId: contentSnapshotIdSchema.parse(1n),
      targetKey: 1n,
      onChange() {}
    };
    const view = render(<CanonicalDocumentEditor {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Capture' }));
    urls = { '42:1': 'blob:resolved-preview' };
    view.rerender(
      <CanonicalDocumentEditor
        {...props}
        document={contentChanged ? { ...document, blocks: [] } : structuredClone(document)}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(calls).toEqual([
      ...(contentChanged
        ? []
        : [{ action: 'restore', selection: { kind: 'text', anchor: 3, head: 7 } }]),
      { action: 'insert', append: contentChanged },
      { action: 'insert', append: false }
    ]);
  });
}
