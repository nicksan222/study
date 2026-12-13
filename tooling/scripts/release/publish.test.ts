import { test } from '@study/tooling/testing/unit';

import { verifyDraft } from './publish';

test('publication refuses a published release, a reused draft or a moved tag', ({ expect }) => {
  const tag = 'v1.2.3';
  const draft = { draft: true, tag_name: tag };

  verifyDraft(draft, tag, 'checked', 'checked');
  expect(() => verifyDraft({ ...draft, draft: false }, tag, 'checked', 'checked')).toThrow(
    'Release draft changed'
  );
  expect(() => verifyDraft(draft, 'v1.2.4', 'checked', 'checked')).toThrow('Release draft changed');
  expect(() => verifyDraft(draft, tag, 'other', 'checked')).toThrow('Release tag moved');
});
