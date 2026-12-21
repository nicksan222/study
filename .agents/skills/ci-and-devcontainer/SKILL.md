---
name: ci-and-devcontainer
description: Use when changing Rust toolchain setup, Linux GUI dependencies, CI, or the development container.
---

# CI and development environment

- One devcontainer installs every tool. Add system dependencies to `.devcontainer/Dockerfile`,
  never inside recipes: GTK3, WebKitGTK 4.1, libsoup3, dbus, ALSA, compiler/linker and the
  optional sway/noVNC desktop. Keep it installed, but never auto-start it or its viewer.
  Bun is pinned for Vite/Tauri, the server, tests, development scripts and landing.
- Root frontend dependencies use `bun install --frozen-lockfile` and the committed `bun.lock`. Landing
  uses Bun and its own lock. Vite+ supplies the local `vp` CLI, Oxfmt, Oxlint, Vite and
  frontend Vitest; keep its Vite alias and Vitest override aligned with the installed bundle.
  Root `vite.config.ts` owns format/lint policy for server, frontend, tests and tooling.
  Run Vite+ and its Vitest workers with `bun --bun vp`; type checking stays with `tsc`.
  No browser/network install occurs during tests.
- Workflow steps longer than one command are Bun TypeScript scripts in `tooling/scripts/ci`
  and `tooling/scripts/release`, each with an adjacent `*.test.ts`. Preserve the existing
  platform packaging scripts and preflight checks that run before Bun is installed.
  Pass `${{ }}` values through `env`, write outputs with `ci/actions.ts`, and list every
  script in `tooling/fallow.jsonc` entries.
- Keep `.github/actions/setup`'s apt dependencies (`tooling/scripts/ci/setup-runner.ts`) and Bun pins aligned with Dockerfile.
  Rust comes from `rust-toolchain.toml`. Preserve `--locked` and `target/devcontainer`.
- `tooling/scripts/development/prerequisites.ts` checks and installs what `bun run check` needs
  outside the lockfiles. Add a check there when a lane gains a system tool, and keep its
  cargo-deny digests in step with the `mise.toml` pin.
- `bun run check` includes Rust formatting, Clippy, dependencies, tests/doctests/docs, repository-wide Vite+ format/lint, frontend
  type/tests/build, generated database drift, tooling tests, server checks, and the
  landing Bun check. CI runs equivalent gates; `Test and build` is the required aggregate.
- Run `bun run web:e2e` in the devcontainer for the Playwright browser journeys. They use
  the built client with isolated SQLite and oRPC. Use the Desktop E2E workflow for
  native WebView coverage.
- Use local web in the browser for roughly 99% of app work. Check localhost:5173 first;
  only start `bun dev` if Study is not already working locally. Reuse running servers.
  Forward port 5173 without opening tabs. Reserve `bun run run` and native desktop helpers
  for Tauri-specific behavior. noVNC starts only through explicit `bun run desktop-attach`;
  forward port 5900 manually when needed. Never stop another agent's server or desktop
  without coordination.
- Keep the committed website captures. The Playwright visual-reference workflow in
  `.github/CONTRIBUTING.md` covers browser journey screenshots.
- Every deployment lives in `.github/workflows/ci.yml`: checks first, then, on a push to main,
  the deployment jobs in sequence (tag, Vercel, Pages, desktop bundles, publish). Desktop E2E,
  Devcontainer and Dependabot auto-merge stay separate workflows. Release tags
  the commit (its own `v*` tag, else release-it's next minor) and creates a draft. It uses Tauri bundling and tauri-action on native Linux/macOS/Windows runners.
  `apps/desktop/src-tauri/tauri.conf.json` owns packaging; `createUpdaterArtifacts` produces
  signed updater assets. Platform jobs retain isolated artifacts; `tooling/scripts/release` verifies
  every signature and the four-platform set, preserves stable website download names, and
  writes the updater feed once. The macOS runner inspects the built app signature for the
  configured audio-input entitlement and its microphone privacy description. A single
  publisher clears the draft only after validation. Secrets are
  `TAURI_SIGNING_PRIVATE_KEY`, optional password, and Apple signing/notarization credentials;
  `STUDY_UPDATE_PUBLIC_KEY` is public configuration. Never bake secrets into the image.
- Preserve the mounted host Claude/Codex/GitHub credentials and Herdr setup.
  `tooling/scripts/devcontainer/post-create.ts` configures those logins at runtime.
  `.agents/team` remains one project-wide team. Claude skills link to `.agents/skills`
  and `CLAUDE.md` imports `AGENTS.md`.
- Update .github/CONTRIBUTING.md whenever build, run, check or release steps change.
