import { test } from '@study/testing';

import { workflowLabel } from './labels';

test.unit.stable('labels versioned workflow identities from the runtime', ({ expect }) => {
  expect(workflowLabel('notes.reply')).toBe('workspace.task.conversation-reply');
  expect(workflowLabel('pages.transform')).toBe('workspace.task.document-transform');
  expect(workflowLabel('unknown/v1')).toBe('workspace.task.other');
});
