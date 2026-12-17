/**
 * Prepares a Dependabot pull request for auto-merge. Dependabot updates npm's lockfile, so a
 * root workspace manifest change regenerates `bun.lock` and pushes it to the pull request
 * branch. Pushes made with `GITHUB_TOKEN` start no `pull_request` workflows, so the script
 * dispatches CI itself, then enables auto-merge for the exact head it checked.
 *
 * Usage: `BASE_SHA=… HEAD_REF=… PR_URL=… GH_TOKEN=… bun tooling/scripts/ci/dependabot-merge.ts`
 */
/* oxlint-disable study/environment -- CI runs this before `bun install`, so @study/env is not available yet. */
import { $ } from 'bun';

const rootManifest =
  /^(package(-lock)?\.json|apps\/desktop\/package\.json|packages\/[^/]+\/package\.json|tooling\/package\.json)$/;

/** Manifests resolved by the root `bun.lock`; the landing site keeps its own lockfile. */
export function changesRootWorkspace(paths: readonly string[]): boolean {
  return paths.some((path) => rootManifest.test(path));
}

/** Header that authenticates a single `git push` without storing the token in git config. */
export function basicAuthHeader(token: string): string {
  return `AUTHORIZATION: basic ${btoa(`x-access-token:${token}`)}`;
}

export async function retry<T>(attempts: number, delayMs: number, run: () => Promise<T>) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= attempts) throw error;

      await Bun.sleep(delayMs);
    }
  }
}

function required(name: string): string {
  const value = Bun.env[name];

  if (!value) throw new Error(`Set ${name}`);

  return value;
}

if (import.meta.main) {
  const [baseSha, headRef, prUrl, token] = ['BASE_SHA', 'HEAD_REF', 'PR_URL', 'GH_TOKEN'].map(
    required
  ) as [string, string, string, string];

  // Start Bun in the trusted checkout so it loads that project's configuration.
  process.chdir('../pr');
  let headSha = (await $`git rev-parse HEAD`.text()).trim();
  const changed = (await $`git diff --name-only ${baseSha} HEAD`.text()).split('\n');
  const rootChanged = changesRootWorkspace(changed);

  if (rootChanged) {
    // Import npm's resolutions, including lockfile-only security updates.
    await $`rm -f bun.lock`;
    await $`bun install --lockfile-only --ignore-scripts`;
  }

  if ((await $`git diff --quiet -- bun.lock`.nothrow()).exitCode !== 0) {
    const branch = `refs/heads/${headRef}`;
    const author = [
      '-c',
      'user.name=github-actions[bot]',
      '-c',
      'user.email=41898282+github-actions[bot]@users.noreply.github.com'
    ];

    await $`git add -- bun.lock`;
    await $`git ${author} commit -m ${'Sync Bun lockfile'}`;
    await $`git -c ${`http.extraheader=${basicAuthHeader(token)}`} push ${`--force-with-lease=${branch}:${headSha}`} origin ${`HEAD:${branch}`}`;
    headSha = (await $`git rev-parse HEAD`.text()).trim();
  }

  // Also dispatch on reruns after a previous run already pushed the lockfile.
  if (rootChanged) await retry(3, 5_000, () => $`gh workflow run ci.yml --ref ${headRef}`);

  await $`gh pr merge ${prUrl} --auto --squash --match-head-commit ${headSha}`;
}
