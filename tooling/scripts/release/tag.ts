/**
 * Chooses the version of a commit that passed CI on `main`, opens its draft GitHub release
 * and hands the version to the rest of the release workflow. A `v1.2.3` tag already on the
 * commit sets the version; without one, release-it tags the next minor version. It refuses a
 * commit that is not on `main` and a repository without the updater's public key, before
 * anything is tagged.
 *
 * Usage: `STUDY_RELEASE_COMMIT=<sha> STUDY_UPDATE_PUBLIC_KEY=… bun tooling/scripts/release/tag.ts`
 */
import { optionalEnvironment } from '@study/env';
import { $ } from 'bun';
import type { Config } from 'release-it';
import release from 'release-it';

import { appendCommandFile, keyValueLines } from '../ci/actions';

/** The highest `v1.2.3` tag among a commit's tags, as its version; other tags are ignored. */
export function taggedVersion(tags: readonly string[]): string | undefined {
  const versions = tags
    .map((tag) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim()))
    .filter((match) => match !== null)
    .map((match) => match.slice(1).map(Number));

  versions.sort((a, b) => b[0]! - a[0]! || b[1]! - a[1]! || b[2]! - a[2]!);

  return versions[0]?.join('.');
}

/** Opens or reuses the draft release of a tag that already exists. */
async function draftForTag(tag: string): Promise<string> {
  const existing = await $`gh release view ${tag} --json databaseId,isDraft`.nothrow().quiet();

  if (existing.exitCode !== 0) {
    await $`gh release create ${tag} --draft --verify-tag --generate-notes --title ${tag}`.quiet();

    return draftForTag(tag);
  }

  const { databaseId, isDraft } = existing.json() as { databaseId: number; isDraft: boolean };

  if (!isDraft) throw new Error(`${tag} is already published`);

  return String(databaseId);
}

export function preflightProblems(checks: { publicKey?: string; onMain: boolean }): string[] {
  return [
    ...(checks.publicKey?.trim() ? [] : ['Set the STUDY_UPDATE_PUBLIC_KEY repository variable']),
    ...(checks.onMain ? [] : ['Release a commit that is on main'])
  ];
}

if (import.meta.main) {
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

  // A re-run finds the tag its first attempt created, so it reuses that draft.
  let version = taggedVersion((await $`git tag --points-at ${commit}`.text()).split('\n'));

  if (!version) {
    // release-it reads `config` at runtime, but its published `Config` type omits it.
    const options: Config & { config: string } = {
      config: 'tooling/scripts/release/release-it.json'
    };

    version = (await release(options)).version ?? undefined;
  }

  if (!version) throw new Error('release-it did not choose a version');

  const tag = `v${version}`;
  const draft = await draftForTag(tag);

  if (!/^\d+$/.test(draft)) throw new Error('Expected a draft release');

  await appendCommandFile(
    optionalEnvironment('GITHUB_OUTPUT'),
    keyValueLines({ version, tag, draft })
  );
}
