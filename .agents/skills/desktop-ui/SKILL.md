---
name: desktop-ui
description: Use when adding, moving or reviewing desktop React pages, shared UI controls, view state, interactions or styling in Study.
---

# Desktop UI

- Production pages live in `apps/client/src/routes`; the React shell lives in `apps/client` and is shared by browser and desktop.
  Shared presentation primitives are `packages/ui` (`@study/ui`), adapted from local Latch.
  Reuse them for both native and browser consumers; do not build a second component set.
- The native shell is `apps/desktop/src-tauri`: only native capabilities and transport.
  Business behavior belongs in `apps/server`; typed oRPC contracts live in `packages/contracts`.
- React consumers use `orpc` from `apps/client/src/lib/api` with the TanStack Query hooks.
  Application composition supplies the shared transport and query cache.
- Access native capabilities through `apps/client/src/lib/host.ts`; shared components
  use this host boundary instead of importing Tauri APIs or detecting the native host.
- All user-visible copy comes from `@study/localization` in English and Italian; run
  `bun gen` when changing the database schema and check drift with `bun gen:check`.
- The shared change stream invalidates queries by their declared scopes. Local drafts use
  React state, and native asynchronous operations stay behind the host boundary.
- Run focused frontend checks and package tests. Run `bun run web:e2e` for browser journeys
  against the NestJS application.
- For native-only file dialogs, microphone and updater, verify the Tauri app with the
  `see-the-app` skill. Browser tests cover shared production components, not native plugins.
