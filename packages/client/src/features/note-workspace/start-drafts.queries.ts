import { localCell, localFamily } from '#client/lib/local-state.ts';

/** App-lifetime local drafts survive navigation and connection recovery. */
export const startDraftKey = (project?: string) => project ?? 'unassigned';

export const startDrafts = localCell<string[]>([]);

export const startDraft = localFamily((_scope: string): string => '');

export function openStartDraft(project?: string) {
  const scope = startDraftKey(project);

  startDrafts.update((scopes) => (scopes.includes(scope) ? scopes : [scope, ...scopes]));
}

export function dismissStartDraft(project?: string) {
  const scope = startDraftKey(project);

  startDraft(scope).set('');
  startDrafts.update((scopes) => scopes.filter((item) => item !== scope));
}
