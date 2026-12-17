/**
 * Tags the selected commit and opens its draft GitHub release with release-it, then hands
 * the new version to the rest of the release workflow. It refuses a commit that is not on
 * `main` and a repository without the updater's public key, before anything is tagged.
 *
 * Usage: `STUDY_UPDATE_PUBLIC_KEY=… bun tooling/scripts/release/tag.ts [1.2.3 | patch | minor | major]`
 */
import { optionalEnvironment } from '@study/env';
import { $ } from 'bun';
import type { Config } from 'release-it';
import release from 'release-it';

import { appendCommandFile, keyValueLines } from '../ci/actions';

/** An empty request leaves release-it's default, a patch bump. */
export function parseIncrement(request = ''): string | undefined {
  const increment = request.trim().replace(/^v/, '');

  if (!increment) return undefined;

  if (['patch', 'minor', 'major'].includes(increment) || /^\d+\.\d+\.\d+$/.test(increment))
    return increment;

  throw new Error(`Expected a version like 1.2.3, or patch, minor or major; got "${request}"`);
}

export function preflightProblems(checks: { publicKey?: string; onMain: boolean }): string[] {
  return [
    ...(checks.publicKey?.trim() ? [] : ['Set the STUDY_UPDATE_PUBLIC_KEY repository variable']),
    ...(checks.onMain ? [] : ['Release a commit that is on main'])
  ];
}

if (import.meta.main) {
  const increment = parseIncrement(Bun.argv[2]);
  const commit = optionalEnvironment('STUDY_RELEASE_COMMIT');

  if (!commit || !/^[0-9a-f]{40}$/.test(commit)) throw new Error('Expected the checked commit SHA');

  if (optionalEnvironment('HAS_SIGNING_KEY') !== 'true')
    throw new Error('Set TAURI_SIGNING_PRIVATE_KEY');

  const onMain = (await $`git merge-base --is-ancestor ${commit} HEAD`.nothrow()).exitCode === 0;
  const problems = preflightProblems({
    publicKey: optionalEnvironment('STUDY_UPDATE_PUBLIC_KEY'),
    onMain
  });

  if (problems.length) throw new Error(problems.join('\n'));

  // release-it reads `config` at runtime, but its published `Config` type omits it.
  const options: Config & { config: string } = {
    increment,
    config: 'tooling/scripts/release/release-it.json'
  };
  const { version } = await release(options);

  if (!version) throw new Error('release-it did not choose a version');

  const tag = `v${version}`;
  const draft = (
    await $`gh release view ${tag} --json databaseId,isDraft --jq 'select(.isDraft) | .databaseId'`.text()
  ).trim();

  if (!/^\d+$/.test(draft)) throw new Error('Expected a draft release');

  await appendCommandFile(
    optionalEnvironment('GITHUB_OUTPUT'),
    keyValueLines({ version, tag, draft })
  );
}
