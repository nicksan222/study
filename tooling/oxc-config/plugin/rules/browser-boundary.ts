/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keeps native host APIs behind the shared client host boundary.                     │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Browser code (client, UI, theme, contracts and the server client entrypoint) importing   │
 * │ Tauri APIs outside apps/client/src/lib/host.ts, or using non-literal module paths that   │
 * │ Fallow's browser zones cannot resolve. Fallow owns the server and database zone edges;   │
 * │ workflow-boundary owns workflow engine imports.                                          │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/client/src/lib/host.ts                                                         │
 * │   import { invoke } from '@tauri-apps/api/core';                                         │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // apps/client/src/pages/settings/updates.tsx                                          │
 * │   import { isTauri } from '@tauri-apps/api/core';                                        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { moduleEdges } from '../architecture-imports.ts';

const browser =
  /\/(?:apps\/client|packages\/ui|packages\/theme|packages\/contracts)\/src\/|\/apps\/server\/src\/client\//;

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');

    if (!browser.test(filename)) return {};

    const host = filename.endsWith('/apps/client/src/lib/host.ts');

    return moduleEdges(context, (node, source) => {
      if (!source)
        context.report({ node, message: 'Browser boundaries require literal module paths.' });
      else if (!host && /^@tauri-apps(?:\/|$)/.test(source))
        context.report({ node, message: 'Native APIs belong in the shared client host boundary.' });
    });
  }
});
