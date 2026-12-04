import { test } from '@study/testing';

import {
  openStartDraft,
  dismissStartDraft,
  startDraftKey,
  startDrafts,
  startDraft
} from './start-drafts.queries';

test.unit.stable(
  'reuses one draft per subject and retains independent unassigned content',
  ({ expect }) => {
    openStartDraft('1');
    startDraft(startDraftKey('1')).set('Math notes');
    openStartDraft('2');
    startDraft(startDraftKey('2')).set('History notes');
    openStartDraft();
    openStartDraft('1');
    expect(startDrafts.get()).toEqual(['unassigned', '2', '1']);
    expect(startDraft(startDraftKey('1')).get()).toBe('Math notes');
    expect(startDraft(startDraftKey('2')).get()).toBe('History notes');
    dismissStartDraft('1');
    expect(startDraft(startDraftKey('1')).get()).toBe('');
    expect(startDraft(startDraftKey('2')).get()).toBe('History notes');
    expect(startDrafts.get()).toEqual(['unassigned', '2']);
  }
);
