import { test } from '@study/tooling/testing/unit';

const schematicsCli = Bun.fileURLToPath(
  new URL('../../node_modules/@angular-devkit/schematics-cli/bin/schematics.js', import.meta.url)
);

const preload = Bun.fileURLToPath(new URL('nest-typescript.preload.ts', import.meta.url));

const collection = Bun.fileURLToPath(new URL('collection.json', import.meta.url));

test.for([
  {
    owner: 'lookup',
    module: 'lookup.module.ts',
    existingSpecifier: './zebra.service.ts',
    existingImportFirst: false
  },
  {
    owner: 'lookup/context',
    module: 'note-context.module.ts',
    existingSpecifier: './search.service.ts',
    existingImportFirst: true
  }
])(
  'registers a tool in $owner around complete multiline relative imports',
  async (fixture, { assert, temporaryDirectory, spawnTestProcess }) => {
    const { path: workspace } = await temporaryDirectory();
    const folder = `${workspace}/src/${fixture.owner}`;
    const module = `${folder}/${fixture.module}`;
    const packageImport = "import { Module } from '@nestjs/common';";
    const relativeImport = `import {\n  SearchService,\n  type SearchOptions\n} from '${fixture.existingSpecifier}';`;

    await Bun.write(
      module,
      `${packageImport}\n\n${relativeImport}\n\n@Module({ providers: [SearchService] })\nexport class LookupModule {}\n`
    );

    const child = spawnTestProcess(
      [
        process.execPath,
        '--preload',
        preload,
        schematicsCli,
        `${collection}:tool`,
        `${fixture.owner}/find`
      ],
      { cwd: workspace, stderr: 'pipe' }
    );
    const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);

    assert.strictEqual(exitCode, 0, stderr);

    const toolImport = "import { FindTool } from './tools/find.tool.ts';";
    const expectedImports = fixture.existingImportFirst
      ? [relativeImport, toolImport]
      : [toolImport, relativeImport];
    const updatedModule = await Bun.file(module).text();

    assert.deepEqual(updatedModule.split('\n\n').slice(0, 2), [
      packageImport,
      expectedImports.join('\n')
    ]);
    assert.include(updatedModule, 'providers: [SearchService, FindTool]');
    assert.include(await Bun.file(`${folder}/tools/find.tool.ts`).text(), 'export class FindTool');
  }
);

test.for([
  { sourceRoot: 'src', parent: 'app.module.ts', skipImport: false },
  { sourceRoot: 'features', parent: 'app.module.ts', skipImport: true },
  { sourceRoot: 'features', parent: 'main.ts', skipImport: false },
  { sourceRoot: 'features', parent: '', skipImport: false },
  { sourceRoot: 'features', parent: '', skipImport: true }
])(
  'generates resource under $sourceRoot with parent "$parent" and skip-import $skipImport',
  async ({ sourceRoot, parent, skipImport }, { assert, temporaryDirectory, spawnTestProcess }) => {
    const { path: workspace } = await temporaryDirectory();
    const source = `${workspace}/${sourceRoot}`;
    const packageImport = "import { Module } from '@nestjs/common';";
    const sourceImport = "import { SourceModule } from './source/source.module.ts';";
    const app = `${packageImport}\n\n${sourceImport}\n\n@Module({ imports: [SourceModule] })\nexport class AppModule {}\n`;
    const appFile = Bun.file(`${source}/${parent}`);

    await Bun.write(`${workspace}/package.json`, '{"type":"module"}');

    if (parent) await Bun.write(appFile, app);

    const child = spawnTestProcess(
      [
        process.execPath,
        '--preload',
        preload,
        schematicsCli,
        `${collection}:resource`,
        'alphabet',
        `--source-root=${sourceRoot}`,
        `--skip-import=${skipImport}`
      ],
      { cwd: workspace, stdout: 'pipe', stderr: 'pipe' }
    );
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text()
    ]);

    assert.strictEqual(exitCode, 0, stderr);

    const featureModule = await Bun.file(`${source}/alphabet/alphabet.module.ts`).text();

    assert.deepEqual(featureModule.split('\n\n').slice(0, 2), [
      packageImport,
      [
        "import { AlphabetController } from './alphabet.controller.ts';",
        "import { AlphabetRepository } from './alphabet.repository.ts';",
        "import { AlphabetService } from './alphabet.service.ts';"
      ].join('\n')
    ]);
    assert.include(featureModule, 'providers: [AlphabetService, AlphabetRepository]');
    assert.include(featureModule, 'controllers: [AlphabetController]');

    assert.strictEqual(
      (stdout + stderr).includes('No module found to register "alphabet" in'),
      !parent && !skipImport
    );

    assert.strictEqual(
      await Bun.file(`${source}/alphabet/index.ts`).text(),
      "export { AlphabetModule } from './alphabet.module.ts';\n" +
        "export { AlphabetService } from './alphabet.service.ts';\n"
    );
    assert.deepEqual((await Bun.file(`${workspace}/package.json`).json()).imports, {
      '#alphabet': `./${sourceRoot}/alphabet/index.ts`
    });

    if (parent) {
      const expected = skipImport
        ? app
        : app
            .replace(sourceImport, `import { AlphabetModule } from '#alphabet';\n${sourceImport}`)
            .replace('imports: [SourceModule]', 'imports: [SourceModule, AlphabetModule]');

      assert.strictEqual(await appFile.text(), expected);
    }
  }
);
