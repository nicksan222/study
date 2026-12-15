/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Gives every app one place that says where its server runs.                         │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ apps other than landing configuring their build or backend anywhere but the two files    │
 * │ the shared preset reads, and other code choosing a backend for them.                     │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/<app>/vite.config.ts                                                           │
 * │   export default studyApp(import.meta.url);                                              │
 * │   export default studyApp(import.meta.url, { plugins: [pwa()] });  // app options        │
 * │   // apps/<app>/backend.ts                                                               │
 * │   export default remote('https://study.example');                                        │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   export default defineConfig({ ... });            // in apps/<app>/vite.config.ts       │
 * │   export default { link };                         // in apps/<app>/backend.ts           │
 * │   import { remote } from '@study/client/backend';  // outside apps/<app>/backend.ts      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { moduleEdges } from '../architecture-imports.ts';

/** Each module may be imported only by the file named here. */
const owners: Record<string, { file: RegExp; name: string }> = {
  '@study/client/vite': {
    file: /\/apps\/[^/]+\/vite\.config\.ts$/,
    name: 'apps/<app>/vite.config.ts'
  },
  '@study/client/backend': { file: /\/apps\/[^/]+\/backend\.ts$/, name: 'apps/<app>/backend.ts' },
  'study:backend': { file: /\/packages\/client\/src\/main\.tsx$/, name: 'the client entry' }
};

/** The local names a file imports from `source`. */
function importedNames(program: any, source: string): Set<string> {
  return new Set(
    program.body
      .filter((node: any) => node.type === 'ImportDeclaration' && node.source.value === source)
      .flatMap((node: any) => node.specifiers.map((specifier: any) => specifier.local.name))
  );
}

function defaultExport(program: any): any {
  return program.body.find((node: any) => node.type === 'ExportDefaultDeclaration')?.declaration;
}

function callsImport(node: any, names: Set<string>): boolean {
  return node?.type === 'CallExpression' && names.has(node.callee.name);
}

/** `import.meta.url`, the app's own location. */
function importMetaUrl(node: any): boolean {
  return (
    node?.type === 'MemberExpression' &&
    node.object.type === 'MetaProperty' &&
    node.property.name === 'url'
  );
}

/** `studyApp(import.meta.url)`, optionally followed by the app's own options object. */
function studyAppCall(program: any): boolean {
  const call = defaultExport(program);
  const [config, options = { type: 'ObjectExpression' }, ...rest] = call?.arguments ?? [];

  return (
    program.body.every(
      (node: any) => node.type === 'ImportDeclaration' || node.type === 'ExportDefaultDeclaration'
    ) &&
    callsImport(call, importedNames(program, '@study/client/vite')) &&
    importMetaUrl(config) &&
    options.type === 'ObjectExpression' &&
    rest.length === 0
  );
}

/** `remote(...)`, `worker(...)` or another backend imported from `@study/client/backend`. */
function backendCall(program: any): boolean {
  return callsImport(defaultExport(program), importedNames(program, '@study/client/backend'));
}

/** What each app file must contain, and what to say when it does not. */
const appFiles: Record<string, { valid: (program: any) => boolean; message: string }> = {
  'vite.config': {
    valid: studyAppCall,
    message:
      'An app’s vite.config.ts imports what it needs and exports `studyApp(import.meta.url, options?)`.'
  },
  backend: {
    valid: backendCall,
    message:
      'An app’s backend.ts default-exports a backend made by @study/client/backend, such as remote(origin).'
  }
};

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = context.filename.replaceAll('\\', '/');
    const name = /\/apps\/(?!landing\/)[^/]+\/(vite\.config|backend)\.ts$/.exec(path)?.[1];
    const file = name === undefined ? undefined : appFiles[name];
    const edges = moduleEdges(context, (node, source) => {
      const owner = source === null ? undefined : owners[source];

      if (owner && !owner.file.test(path))
        context.report({ node, message: `Only ${owner.name} imports ${source}.` });
    });

    return {
      ...edges,
      Program(program: any) {
        if (file && !file.valid(program)) context.report({ node: program, message: file.message });
      }
    };
  }
});
