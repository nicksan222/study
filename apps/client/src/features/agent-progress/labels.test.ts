import { test } from 'vite-plus/test';

import { workflowLabel } from './labels';

test('labels versioned workflow identities from the runtime', ({ expect }) => {
  expect(workflowLabel('notes.reply')).toBe('workspace.task.conversation-reply');
  expect(workflowLabel('pages.transform')).toBe('workspace.task.document-transform');
  expect(workflowLabel('unknown/v1')).toBe('workspace.task.other');
});
