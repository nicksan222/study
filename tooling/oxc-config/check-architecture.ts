import { buildStoragePolicy } from './build-storage-policy.ts';
import { featureOf } from './plugin/application-layout.ts';
import { dependencyIdentity, workspaceArchitecture } from './workspace-architecture.ts';
import type { WorkspaceManifest } from './workspace-architecture.ts';

const root = new URL('../../', import.meta.url);

const manifests: Record<string, WorkspaceManifest> = {};

for (const directory of ['apps', 'packages']) {
  for await (const path of new Bun.Glob('*/package.json').scan({
    cwd: Bun.fileURLToPath(new URL(`${directory}/`, root))
  })) {
    manifests[`${directory}/${path.slice(0, -'/package.json'.length)}`] = await Bun.file(
      new URL(`${directory}/${path}`, root)
    ).json();
  }
}

const manifest = await Bun.file(new URL('package.json', root)).json();

manifests['.'] = manifest;
manifests.tooling = await Bun.file(new URL('tooling/package.json', root)).json();

const issues = workspaceArchitecture(manifests);

const serverSource = new URL('packages/server/src/', root);

for await (const path of new Bun.Glob('*/*.module.ts').scan({
  cwd: Bun.fileURLToPath(serverSource)
})) {
  const feature = featureOf(path);

  if (feature && !(await Bun.file(new URL(`${feature}/errors.ts`, serverSource)).exists()))
    issues.push(
      `Server feature ${feature} must have an errors.ts file. Generate new features with nest generate resource.`
    );
}

const cargo = Bun.TOML.parse(await Bun.file(new URL('.cargo/config.toml', root)).text()) as {
  build?: { 'target-dir'?: unknown };
};

issues.push(
  ...buildStoragePolicy({
    scripts: manifest.scripts,
    cargoTarget: cargo.build?.['target-dir'],
    dockerIgnore: await Bun.file(new URL('.devcontainer/Dockerfile.dockerignore', root)).text()
  })
);

const lock = Bun.JSON5.parse(await Bun.file(new URL('bun.lock', root)).text()) as {
  packages: Record<string, readonly unknown[]>;
};

issues.push(...dependencyIdentity(lock.packages));

if (issues.length) {
  console.error(`Architecture violations in ${Bun.fileURLToPath(root)}:`);

  for (const issue of issues) console.error(`- ${issue}`);

  process.exitCode = 1;
}
