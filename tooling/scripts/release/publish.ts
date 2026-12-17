/** Publish only the validated artifact set produced by release.sh assemble. */
import { requireEnvironment } from '@study/env';
import { $ } from 'bun';

export function verifyDraft(
  release: { draft: boolean; tag_name: string },
  tag: string,
  current: string,
  commit: string
): void {
  if (!release.draft || release.tag_name !== tag) throw new Error('Release draft changed');

  if (current !== commit) throw new Error('Release tag moved');
}

if (import.meta.main) {
  const {
    STUDY_RELEASE_TAG: tag,
    STUDY_RELEASE_COMMIT: commit,
    STUDY_RELEASE_DRAFT: id,
    GITHUB_REPOSITORY: repo
  } = requireEnvironment(
    'STUDY_RELEASE_TAG',
    'STUDY_RELEASE_COMMIT',
    'STUDY_RELEASE_DRAFT',
    'GITHUB_REPOSITORY'
  );

  const endpoint = `repos/${repo}/releases/${id}`;
  const current = (await $`gh api repos/${repo}/commits/${tag} --jq .sha`.text()).trim();

  verifyDraft(await $`gh api ${endpoint}`.json(), tag, current, commit);
  await $`gh release upload ${tag} target/release-output/* --clobber`;
  await $`gh api --method PATCH ${endpoint} -F draft=false -f make_latest=legacy`.quiet();
}
