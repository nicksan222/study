# Contributing

Thank you for helping with Study.

## The rules

- **Read [AGENTS.md](../AGENTS.md) first.** Its architecture rules and commands apply to
  everyone. Use its package map to find the code that owns the behavior.
- **One branch per change.** Open a pull request to `main`; nothing goes to `main` directly.
- Dependabot pull requests targeting `main` use squash auto-merge after the required
  `Test and build` check passes on the current base.
- **Run `bun run check` before you push.** Turbo owns the verification graph for local
  checks and CI: Rust formatting/Clippy/dependencies/tests/doctests/docs, repository-wide
  Vite+ format/lint, Fallow, TypeScript checks, package tests, web build and browser E2E,
  generated database drift, real integrations, the packaged-runtime smoke test, and landing
  checks/build. Docker is required for real integrations. The
  account runs 20 jobs at once, shared with Desktop E2E and CodeQL, so short checks share a
  job and the slowest browser shard decides how long a run takes. The required `Test and build` check fails if any job fails,
  is cancelled, is skipped or is missing; `tooling/scripts/ci/required-lanes.ts` lists
  those lanes and writes the run summary.
- **Workflow logic lives in tested Bun scripts.** Steps longer than one command run a
  TypeScript file from `tooling/scripts/ci` or `tooling/scripts/release` with an adjacent
  `*.test.ts`. Workflow expressions reach scripts through `env`, never inside `run:`.
- **CI runs the server and tooling Vitest suites in one job each and the client's in two**,
  with a worker for each of the runner's four cores. The database tests follow the server's, the shared
  package and speech tests follow the tooling's, and code hygiene, typechecking and the landing site
  share one job; each check runs even when an earlier one in its job fails. Browser journeys
  use six Playwright shards with three workers each, directly on the Ubuntu 24.04 runner with
  the Chromium build and fonts of the devcontainer (`.github/actions/setup-browser`). More
  shards start more jobs than the account runs at once, and the wait costs what they save. The web app runs its own suite in
  `apps/web/test` in one more job, with the server in the page's worker.
  The shared package suites each run once. Server fixtures use `/dev/shm` for RAM-backed
  temporary files on Linux CI, retaining WAL, locks, backup and restart behavior. Local
  tests use the normal temporary directory; each test still owns its database. The speech
  steps prepare and verify a cached set of pinned speech assets before running the
  real recognition matrix. That matrix uses disk-backed temporary files on CI.
- **Every visible word comes from `@study/localization`, in English and Italian.** If you
  can't write the Italian, say so in the pull request.
- **Report a vulnerability privately**, as [SECURITY.md](SECURITY.md) says, never in an
  issue.

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Set up

### In the devcontainer

The devcontainer (`.devcontainer/`) installs every tool. Its Dockerfile-specific ignore
file admits only tool setup inputs; dependencies and build outputs stay outside the image
build context. The Devcontainer workflow verifies the allowlist against Docker’s real
ignore matcher with `bash tooling/scripts/devcontainer/test-build-context.sh`. Open the folder in VS Code and
reopen it in the container, or use the devcontainer CLI:

```sh
devcontainer up --workspace-folder .
devcontainer exec --workspace-folder . bash
```

`bun run landing-check` checks and builds the website in both languages, checks that the
guide's screenshots match their end-to-end baselines and builds the guide in `apps/docs`, so
rendering failures are caught by pull-request CI before deployment. `bun run docs-site`
serves the guide at `http://localhost:3000/docs/`.

The devcontainer installs root and landing dependencies from their committed locks. To
refresh them, run `bun install --frozen-lockfile` and `bun install --cwd apps/landing --frozen-lockfile`, then
run `bun run check`. Browser screenshots use the devcontainer's lockfile-pinned Playwright
Chromium. Setup installs it before tests. The system Chromium remains for desktop tools.

### Native Linux setup

On Debian or Ubuntu, install [mise](https://mise.jdx.dev/getting-started.html) and run
these commands from the repository root:

```sh
mise trust
mise run setup
mise exec -- bun run check
```

Setup uses sudo for system packages, then installs the project toolchain, both locked
dependency sets, and the pinned Playwright Chromium. `bun run check` first verifies its
prerequisites: it syncs `node_modules` with `bun.lock`, then checks the Rust toolchain, the pinned cargo-deny, shellcheck,
minisign, the Linux WebKitGTK libraries, the locked Playwright Chromium, the Git LFS screenshot baselines and a running Docker daemon, and names any that are
missing. `bun run check:setup` installs the missing ones the way CI does and, as root in a
container, starts an installed Docker daemon. The provider integration suite builds its image
from Debian and GitHub downloads, so it needs a Docker daemon with network access. For Linux release packaging, use
`PATCHELF="$PWD/target/mise/bin/patchelf"`. The devcontainer installs the same dependencies during
its image build and workspace setup.

The first build takes a while. Use `cargo clean` when you explicitly want to remove native build artifacts;
development commands do not prune the Cargo cache automatically. Direct Cargo commands,
editors and package scripts all default to `target/devcontainer`, including `cargo clean`. Desktop IPC tests use `swaymsg` from the `sway` package.
The Devcontainer workflow can also be run manually in GitHub Actions to build and start the
image independently of its path filters.

### Everyday commands

Use the local web app in a browser for routine development and UI verification. First
check `http://localhost:5173` and reuse it if Study is already working. Only otherwise
run `bun dev` from the repository root inside the devcontainer to start the web app and
NestJS server; `bun dev <app>` serves another app's client, such as `bun dev desktop`.
Vite updates frontend modules. Restart the launcher to load backend source changes. The
native Vite config loader avoids temporary bundled-config restart loops. Development data lives in `target/web/study.sqlite`; set
`STUDY_DATABASE` to use another database.

The devcontainer forwards web port 5173 without opening a browser. Native desktop and
noVNC packages stay installed but do not start automatically. Reserve `bun run run` or
`bun run desktop` for Tauri-specific checks; neither starts noVNC. To explicitly use the
remote native viewer, run `bun run desktop-attach` and manually forward container port 5900.
Routine browser work needs none of these native helpers.

The root package scripts expose the project commands; `bun run` lists all tasks. Client Vite, router and TypeScript
configs live in `packages/client`; shared TypeScript settings live in `tooling/typescript`.
Rust lint and dependency policy live in `tooling/rust`; `.cargo/config.toml` points Clippy
there for both recipes and direct Cargo invocations. Root package scripts select the shared client
workspace and server TypeScript config. Vite+ (`vp`) owns web development, builds,
Vitest for unit, server and tooling tests, formatting (Oxfmt), and linting (Oxlint).
Playwright Test runs browser journeys under Bun. Root `vite.config.ts` imports the
shared policies from `tooling/oxc-config`; these apply to server, frontend, tests and tooling.
Run `bun run format` to format, `bun run format:check` to check formatting, and `bun run lint`
for the combined format/lint gate with warnings denied.
The Vite+ pipeline uses syntax-only lint analysis, React stability rules and package-manifest
sorting; dedicated TypeScript checks and Study's architecture rules remain required. Database test fixtures lazily copy an empty database migrated once per test module, then
open it through the regular `Db.open` path. Each test still owns a private file with WAL,
foreign keys and recursive triggers.
Server tests use the Bun
runtime (`bun run server:test`) with one result per test. Passing server test files hide
stdout, stderr and fixture diagnostics; a failing file prints its captured output alongside
assertion details. Console events are file-scoped, so diagnostics include the whole failing
file. Fixture phases still identify setup, body operations and cleanup. The inherited test
timeout is three minutes; the crash-recovery lifecycle test has a one-minute timeout, and
automatic resource/database cleanup hooks have a thirty-second timeout. These bounds fail
tests; they do not cancel arbitrary promises or guarantee a blocked event loop can recover.
The CI server test step fails after ten minutes; frontend tests keep the verbose Vitest
reporter and show console output only for failing tests. TypeScript checks keep `tsc`.
Run `bun run fallow:check` for the pinned Fallow quality gate.
It checks the full repository for dead code, code health and duplication and fails on
any reported issue. Local `bun run check` and the required CI `Test and build` job both
run it; there is no baseline or new-issues-only mode. `tooling/fallow.jsonc` enforces maximum
cyclomatic complexity of 10 and cognitive complexity of 15. Functions longer than
60 lines are reported as advisory refactoring targets. CRAP enforcement is disabled
until measured coverage is configured. Clone detection starts
at 50 tokens and 5 lines, and every detected clone fails the gate. The config documents one content-sensitive
exception for an independent feature-owned SQL join; changing its content or copy count
requires review again. These checks
supplement the existing architecture lint and TypeScript checks.

Voice browser journeys use `microphoneEnabled: true` and the scoped `microphone` fixture
with Chromium's fake audio input. Start capture with
`microphone.start(scope, { segments: { final: text } })`. The returned
`recording.segments.final` exposes `requested`, `deliver()` and `aborted` for deterministic
processing, recovery and cancellation screenshots. This replaces native inference while retaining the real app, SQLite, model
installation checks and RPC. Human audio fixtures and their CC-BY-4.0 attribution live in
`tooling/testing/fixtures/voice`.

The native speech integration runs the same shared cases for every registered recognizer
through the real worker, service and HTTP RPC. Registering a model automatically adds it to
the matrix. A model must support at least one language in the shared recording corpus.

```bash
export STUDY_VOICE_MODELS_DIR=/absolute/path/to/prepared/voice/models
bun run voice:fixtures
bun run voice:test
```

The preparation command downloads and verifies the assets pinned by the registry. The suite
uses those local files and makes no remote requests. For an existing Study installation,
point `STUDY_VOICE_MODELS_DIR` at the directory containing its installed model files.

To include the upstream Parakeet frame-boundary regression, download the two WAV
attachments from [transcribe.cpp issue 252](https://github.com/handy-computer/transcribe.cpp/issues/252)
to a directory outside the repository and set `STUDY_VOICE_REGRESSION_DIRECTORY` to that
directory for the same command. These checks compare complete transcripts at the
reported 5.04 s and 10.56 s lengths and with the last sample removed. The attachments
are not redistributed because their report grants no explicit redistribution license.

Run `bun gen` from the workspace root to generate database migrations and desktop routes.
Run `bun gen:check` to check generated database outputs
without changing the database schema. The equivalent package scripts are `bun run gen` and
`bun run gen:check`.
Desktop inspection recipes call `swaymsg` and `jq` directly. The scripts in
`tooling/scripts/desktop/` manage the virtual desktop; `lifecycle.ts` owns private D-Bus
startup, reuse and shutdown, plus bounded process waiting. Desktop commands need no
JavaScript package or Cargo build.

| Command                         | What it does                                                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `bun run desktop-status`        | Inspect the native window and log path without restarting.                                                              |
| `bun run desktop-wait`          | Wait for the native window.                                                                                             |
| `bun run check`                 | Local verification graph. Run `bun run voice:fixtures` and `bun run voice:test` separately for the native voice matrix. |
| `bun run check-crate <package>` | `bun run check` for one package.                                                                                        |
| `bun run`                       | Every other command.                                                                                                    |

## Where data lives

- The desktop app’s OS application data directory contains `study.sqlite` and `diagnostics.log`.
- Explicitly installed dictation assets live beside the selected database in `<database>.voice/ready`.
  Removing Voice deletes those downloadable assets; drafts and settings remain in SQLite.

The Linux native development launcher selects `target/dev-data`. The browser development
database defaults to `target/web/study.sqlite`. The `seed` script replaces the selected browser
development database. Stop Study and point `STUDY_DATABASE` at a disposable path before running it.

## Captures of the app

Use the browser inspection and visual-reference workflows for current UI changes.

## The agent team

The devcontainer mounts your AI logins and ships an optional team of agents for
maintainers: lead, developer, PM, QA, student, reviewer and pushback.

| Command                                     | What it does                                                 |
| ------------------------------------------- | ------------------------------------------------------------ |
| `bun run agents-doctor`                     | Check tools and subscription login, without a model request. |
| `bun run agents`                            | Open the team, keeping existing conversations.               |
| `bun run agents lead developer --no-attach` | Start only some roles.                                       |
| `bun run agents-reset`                      | Start fresh conversations and clear the task checkpoint.     |
| `bun run agents-stop`                       | Stop the team.                                               |
| `bun run agents-usage --hours 24`           | Local token counts, not remaining allowance.                 |

Give the lead the task. It splits the change into small slices, each built and reviewed on
its own; QA and `bun run check` run once on the result. On demand it starts `scenario` (seeded
test states), `upgrade-reviewer` (does an existing install still work?) and `pr-maker`
(commits, pushes and opens the pull request, never merges), and `site` keeps the website in
`apps/landing/` in step with the app, in English and Italian. These four share one slot.

Models and roles live in `.agents/team/fleet.toml`, the working agreement in
`.agents/team/team.md`, and each role's checklist in `.agents/team/roles/`. The handoff is
kept in `target/agents/<session>/task.md`. Publishing needs an HTTPS GitHub remote and a
login with push access; host credentials are forwarded at container start, never baked into
the image.

## Deployment and releases

GitHub Actions decides what ships, in one workflow: every deployment is a job in
`.github/workflows/ci.yml`, after its checks. Desktop E2E, Devcontainer and Dependabot
auto-merge run as their own workflows and do not gate deployment. On a push to `main`, once every check and
**Test and build** pass, the same run continues with its deployment jobs, one after another:

1. tags the commit and opens a draft release;
2. deploys the website and web app to Vercel production (usestudy.app) with the Vercel CLI;
3. builds the desktop app on every platform and inspects the macOS WebView build;
4. publishes the release.

A failed step stops everything after it, and a red `main` deploys and releases nothing.
Runs on `main` queue rather than cancel each other. Vercel builds pull-request previews only;
`vercel.json` turns off its own deployments of `main`. A preview's web app fills each
new library with the sample coursework of `bun run seed`, recorded as statements while it builds
(`apps/web/sample-library.ts`); a library opened before keeps its content, so clear the site's
data to start again. The Vercel job needs a
`VERCEL_TOKEN` repository secret, an access token for the team that owns the project.

The version lives only in the Git tag. A `v1.2.3` tag already on the commit sets the version:
push it before CI finishes (`git tag v2.0.0 <sha> && git push origin v2.0.0`). Without one,
[release-it](https://github.com/release-it/release-it) (configured in
`tooling/scripts/release/release-it.json`) takes the next minor version after the latest
`v*` tag, creates the annotated `v<version>` tag on the commit and pushes it. Either way the
workflow opens a draft GitHub release with generated notes. No version-bump commit is made.
Preview the next version locally with `bun run release --dry-run`. The workflow chooses the
version in `tooling/scripts/release/tag.ts`, and `tooling/scripts/release/publish.ts`
publishes the draft.

Use **Re-run failed jobs** on the same run to reuse a draft after a build failure.
The publisher checks the draft identity and tag before uploading the complete set.

The release builds Tauri packages on Linux x64/ARM64, macOS Apple
Silicon and Windows x64. Each build retains its signed bundles as an isolated Actions
artifact. `tooling/scripts/release/release.sh` then verifies every updater with Minisign, checks
all four platform/version/file digests, preserves the website's stable download names,
and writes `latest.json` once. A single publisher uploads the complete set and clears the
draft only after that validation. Published releases are immutable to retries.
Releases are never deleted automatically.

Generate a signing key using `bun --bun tauri signer generate -w /secure/location/study.key`.
Keep a secure backup; never commit it. Set the repository variable `STUDY_UPDATE_PUBLIC_KEY`
to the base64 encoded public key printed by Tauri (not raw Minisign text), secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to the private key/password, and allow Actions to
write release contents. The release preflight merges that same public key and endpoint into
Tauri's effective bundler configuration; the app reads the embedded configuration.
The release helper returns an absolute native configuration path on every platform so
Tauri can resolve it after changing to the desktop package directory.
Preserve the signing key pair across releases so installed clients can verify updates.
Repositories that already store this identity in `CARGO_PACKAGER_SIGN_PRIVATE_KEY` can
keep using it with its optional `CARGO_PACKAGER_SIGN_PRIVATE_KEY_PASSWORD`. When both
keys exist, the release uses the Tauri key and its matching password.
GitHub selects Latest using its semantic-version policy so a slower older build does not become the update.

Signed desktop builds check at startup and hourly, and offer a persistent notification
with an **Install and restart** action. Downloads require that action; Tauri verifies
the signature before installing. The native menu and the connection error screen can
check for updates while the private server is unavailable. Failures offer retry. The private server shuts down
before restart (and before the Windows installer exits). Browser, debug and unsigned
builds skip the updater. Linux in-app updates require the AppImage distribution.
Tauri’s pre-build hook stages Bun, the private server’s source, locked production
dependencies, the macOS SQLite library and Drizzle migrations under `target/desktop-runtime`. The same resources
ship in both installers and updates. Every platform smoke-tests Tauri’s copied runtime
from `target/devcontainer/<target>/release` in an isolated directory with a fresh database,
then restarts against that database without depending on a system Bun installation.
Before publishing, a macOS 27 runner installs Study from the built disk image into a
temporary directory and requires the WebView to receive a healthy live RPC snapshot
with an isolated database.
On macOS, startup validation selects the bundled SQLite library before opening a
connection. Local development and runtime staging resolve SQLite through Homebrew, so
install it with `brew install sqlite`. Use `bun run desktop:runtime` to stage the private
server runtime independently. Release size reports use the same Cargo output directory.
Linux CI and the devcontainer use the pinned Patchelf 0.19.3 from
`tooling/scripts/devcontainer/install-patchelf.sh`; older ELF rewriters corrupt Bun’s ARM64 symbol-version pointers.

For local bundles without signing credentials, use `bun run package linux-x86_64 --unsigned`.
This explicitly disables updater artifacts and signing for that build.

For notarized macOS packages, also set `APPLE_SIGNING_IDENTITY`, `APPLE_CERTIFICATE`
(base64 P12), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`.
The macOS build verifies the produced app's signed audio-input entitlement and microphone
privacy description before its artifacts can reach publication. The entitlement lives beside
Tauri's configuration and is retained in the effective signed configuration. Without Apple
credentials, packaging uses ad-hoc signing so that entitlement is still embedded; a supplied
certificate can provide its own identity. Distribution signing and notarization use the
Apple credentials above.
Windows installers need separate platform signing credentials if desired. Intel Macs are
not part of the current release target set.

`bun run package linux-x86_64` (or `linux-aarch64`, `macos-aarch64`, `windows-x86_64`) invokes
Tauri on a matching native runner; signed builds require the same updater key environment as CI. Output lives beneath the Cargo target directory's
platform `release/bundle` directory. CI uses the same Tauri config at
`apps/desktop/src-tauri/tauri.conf.json`.

## License

Unless you explicitly state otherwise, any contribution you intentionally submit for
inclusion in Study, as defined in the Apache-2.0 license, is dual licensed under
[Apache 2.0](LICENSE-APACHE) or [MIT](LICENSE-MIT), without any additional terms or
conditions.

## Application architecture

The NestJS application in `packages/server` runs on Bun. Each feature has a module,
controller, service and private repository under `src/<feature>`. Shared infrastructure
lives in `src/core`; Drizzle schema, migrations and connection code live in
`src/core/database`. Run `bun gen` after changing the schema, `bun gen:check` to check
generated files, and `bun run --filter @study/server test:database` for focused database
coverage.

Server features own their oRPC contracts and Zod schemas. The `@study/server/api` entry point exposes those definitions to consumers. The shared desktop and
browser client uses TanStack Query and oRPC utilities from `packages/client/src/lib/api`.
Run `bun --bun nest generate resource <feature>` from `packages/server` to generate and
register a feature with a Nest module wiring test. Define the
procedures in the feature's oRPC contract and bind them from its controller.
`nest generate agent`, `nest generate tool` and `nest generate workflow` register a provider
in its owning module. For a nested module, include its path, such as `notes/context/<name>`.

Feature specs live beside the code under test and use Vitest. Use
`Test.createTestingModule()` to exercise provider wiring and
`createTestApp()` from `packages/server/test/testing` for RPC specs that exercise
the application over loopback HTTP with isolated SQLite. Place these specs
beside their controllers as `*.controller.spec.ts` and call procedures
through `app.client`. Run one RPC spec from the repository root with, for example,
`bun --bun vp test run --config vite.config.ts --project server packages/server/src/notes/notes.controller.spec.ts`.
Database suites import `test` from their local `database.fixture.ts`.
`bun run server:test` runs the server suites; `bun run quality:test` runs the tooling
and shared runner suites. Lifecycle hooks close connections before removing test
files.

Run `bun run integrations:e2e` with Docker available to run the real provider tests.
The launcher prepares one shared disposable environment and invokes Vitest once.
Ordinary `*.integration.test.ts` files under `tooling/testing/integrations/providers`
report the behavior being checked, with native assertion failures, exit codes and JUnit
results. Every provider's tests are discovered on every run; no matrix or shard is used.

Each test owns fresh application processes, profiles, vaults, a database and RPC server.
Provider software and its pinned install remain in the shared
`tooling/testing/integrations/Dockerfile`. Release downloads use bounded retries and
verify checksums. The test environment has no network and mounts no host vault,
credentials, dependencies or profile.

The Bun launcher uses the Docker CLI directly. It collects native JUnit reports and
failure logs, stops and removes the container and removes its image on success, failure
and handled interruption. Setup output stays in
`tooling/test-results/integrations/setup.log`; normal console output shows the tests.
Provider logs are retained for failed tests. CI uploads `tooling/test-results/`,
including `vitest/integrations.xml`. The launcher preserves the test exit code and fails
if environment setup, report collection or cleanup fails.

Adding a provider requires its executable in `providers.json`, ordinary
`providers/<provider>/*.integration.test.ts` files and a matching installation stage in
the shared image. Oxlint enforces the shared installation and test coverage. Keep
infrastructure lifecycle tests in the normal server suite, separate from provider behavior.
The provider's `driver.ts` writes content through the app and returns the folder it exports;
`electron.ts` starts desktop apps and `provider-import.ts` runs the import and reads it back.

Obsidian and Logseq export from their desktop apps, and Markdown folders come from the Joplin
command line. Logseq has no Linux arm64 build of its file-based release, so its test is
skipped on arm64 and runs in CI.

An app that cannot be installed in the test image, such as Notion, Evernote or Google Keep, is
tested with files shaped like its export instead. Its adapter and spec live in
`packages/server/src/integrations/formats/<app>`, it is listed in `support/provider-registry.ts`,
and the export table in `integrations.service.spec.ts` carries one export through the import.

### Release size reports

Each release build retains a `size-report-<platform>` Actions artifact for 90 days.
It lists logical file bytes for the staged runtime and built application, runtime
components, packages and largest files, plus installer and updater file bytes.
Symlinks are excluded and never followed. The application is the macOS `.app`
bundle or the Linux/Windows executable, so it is not a complete installed-size
measurement on Linux or Windows; do not add it to the runtime total on macOS,
where the app already contains the runtime. Archive bytes are download sizes,
not installed sizes. Compare builds on the same platform with the same toolchain,
locks and settings.

For a local report, run:

```sh
python3 tooling/scripts/release/size_report.py --runtime target/desktop-runtime --app PATH --artifact INSTALLER --artifact UPDATER
```

(after staging the runtime and building the application). Repeat `--artifact`
for each download; identical paths are counted once. Redirect output outside the
checkout when keeping a baseline.

The server suite runs a Bun-hosted server against a disposable database, kills it after a durable request is committed, and verifies recovery after restart. This test uses real loopback networking and runs with the other server tests in `bun run server-check`.

### Browser journeys and visual references

The Desktop E2E workflow builds Study with the opt-in `desktop-e2e` Cargo feature
and runs the client's Home navigation journey in the native WebView on each desktop
release platform. It also runs on `main`, so that pull requests start from a warm Rust build. Both runners use the same navigation assertions. Screenshot comparisons
run in Chromium. To run the native journey against a test build on a desktop session,
use `bun run --cwd packages/client e2e:desktop /absolute/path/to/study`.
The macOS 27 lane also tests startup from a release-mode disk image with the same
WebView health check used before publishing.
Both macOS lanes report without failing the workflow, because GitHub cancels them when it has no
free macOS machine. The release still requires its own macOS build and WebView check.

The journeys are defined once in `packages/client/test/e2e` and run against every app.
Each app's `e2e` script runs them against its own build and `vite.config.ts`, and
`@study/client#e2e` in `turbo.json` lists every app's `e2e` task.
`bun run web:e2e` builds each app, then runs Playwright Test under Bun with fresh real
SQLite/RPC state. `bun run web:e2e:compare` uses the same Turbo tasks and reuses matching
builds from its cache. Use native runner filters, for example
`bun run web:e2e:compare --grep "Home navigation reaches Projects"`. To run one app, use
`bun run web:e2e:app --filter=./apps/desktop -- --grep "Home navigation reaches Projects"`;
CI runs each app's shards as its own matrix entry.
Playwright owns browsers, isolated contexts, worker scheduling, test timeouts, traces,
failure screenshots and the HTML report. Application fixtures own the real database,
RPC server and Vite preview through standard asynchronous disposal.

Journeys import `test` from `./harness/index.ts` and register directly with
`test('Home navigation reaches Projects', async ({ page, expect,
expectScreenshot }) => { ... })`. The readable title also determines its baseline and
artifact directory. Suite-wide preflight rejects duplicate normalized titles across files,
including punctuation collisions, before any journey runs. Await named screenshots
with explicit readiness assertions, for example:

```ts
await expectScreenshot('projects', {
  ready: () => expect(page.getByRole('heading')).toBeVisible()
});
```

Every screenshot is the whole viewport of one device at 1× density: `desktop` 1440×900
with a mouse, `tablet` 834×1112 and `phone` 390×844 with touch. A journey starts on the
desktop unless its file sets `test.use({ device: 'phone' })`; `setDevice('tablet')` switches
mid-journey, and `setTheme('light')` switches the app appearance. Desktop captures come
first, because Chromium keeps coarse-pointer media results once a page has been handheld.
Behavior checks may resize the page, but restore the device with `setDevice` before the next
capture. Names are short kebab-case states without device, theme or language words; the
harness writes `<name>-<device>[-light][-<lang>].png`, for example `projects-desktop.png`,
`projects-desktop-light.png` and `projects-phone-it.png`.

Oxlint enforces direct journey registration and forbids wrapper registration, request mocking,
fixed sleeps and directly owned resources. Resource lifetime is private to the
harness; contexts, databases and RPC listeners are fresh for every attempt. A journey
with no completed screenshot fails. Every normal run executes the entire suite;
there is no dependency graph, affected selector or route registration.

Run development and checks inside `.devcontainer`, including screenshots. The repository
has one environment definition: Debian Trixie, Bun 1.4.4, explicitly installed font packages,
and Chromium selected by the lockfile-pinned Playwright 1.65.0. `post-create.ts` installs
the browser once during setup; tests never download browsers or use system Chromium.
After changing the Playwright lockfile entry, rebuild the devcontainer to provision
the matching browser before running tests. Local development and browser CI use this same configuration. Linux x64 is selected
for consistent references; ARM hosts run the container under emulation.

From the host:

```sh
devcontainer up --workspace-folder .
devcontainer exec --workspace-folder . bun run web:e2e
devcontainer exec --workspace-folder . bun run web:e2e:update home-navigation-reaches-projects
```

Inside the container, use ordinary `bun run web:e2e`, `web:e2e:compare`,
`web:e2e:update` and `web:e2e:capacity` commands. There is no screenshot-specific
container launcher, runtime image attestation or fallback. Before launching Chromium, both
comparison and update runs reject platforms other than Linux x64 and name any capture font
that is not installed. Chromium then reads only
`tooling/testing/capture-fonts.conf`: a host's own font aliases, hinting and extra
fonts cannot change a screenshot. When a font package changes in
`tooling/scripts/setup/apt-packages.txt`, update the directories there and the files
`capture-fonts.ts` checks. Emoji drawings follow the installed package's version, so
CI installs the devcontainer's, pinned in `tooling/scripts/ci/install-emoji-font.ts`. Update
baselines only in the devcontainer.
Journeys start in English with the system dark theme and Study's default 100% text size.
Before each capture the harness checks the device viewport and waits for the zoom the
device should show: handheld devices always use 100%, the desktop uses the saved text size.
The native report attaches capture profile metadata
alongside the observed browser version and workflow identity.

`bun run web:e2e:update home-navigation-reaches-projects` explicitly generates candidate
references for one workflow; append `/projects-desktop` to update only that screenshot.
`bun run web:e2e:update --all` rewrites every reference and, when the whole suite passes,
deletes references that no journey captured.
Updates are forbidden in CI. Inspect candidate PNGs before
accepting them; generation does not approve a design. No Git hook updates or stages
images. Native Playwright screenshot assertions use a 0.2 perceptual color threshold and
allow isolated rendering drift beyond that tolerance up to the stricter of 10 pixels
or 0.01% of the image. Both limits apply: a 100×100 capture permits one differing pixel,
while a 1440×900 desktop capture permits at most ten. This is a noise budget, not permission
to accept changed content or layout. Dimension changes always fail.
Missing references and differences beyond the budget fail ordinary comparison without
rewriting references (`updateSnapshots: none`). Playwright owns stabilization, comparison
and expected/actual/diff attachments; Study retains application readiness, focus normalization
and explicitly scoped updates. Native runner outputs live under `apps/<app>/test-results/playwright`, and
its HTML report lives under `apps/<app>/test-results/report`. Playwright clears its previous
run outputs at the start of the next run and retains test artifacts only for failures.
CI also enables Vitest's built-in JUnit reporter. Every package writes under its own
`test-results/vitest/` directory; integration runs use `integrations.xml` alongside unit
`junit.xml`. CI retains reports for JavaScript, server, database and integration jobs even on failures.
Turbo caches restore report files with deterministic test results. Use `CI=true` for the
same reporters locally; ordinary local runs keep console output only.

Selected Projects, Settings and bilingual notebook-edit checkpoints also run
`@axe-core/playwright` WCAG 2.1 A/AA scans through `expectAccessibility(name)`.
Violations fail the journey and the native report includes the complete axe JSON result.
Keep keyboard and focus assertions alongside these automated scans.
Set `E2E_REVIEW=1` to retain successful traces and unmasked images under
`apps/<app>/test-results/playwright/review/<profile>/<workflow>/<name>.png`.
The Materials review gallery job gathers the Materials captures from the desktop
browser shards and checks their names against the visual references. From the workflow
summary, download `materials-gallery`, extract it and open `index.html`.
Open the report with `bun --bun playwright show-report apps/desktop/test-results/report`,
or a trace with `bun --bun playwright show-trace PATH`. Unit-level contract fixtures use
temporary directories removed by their test finalizers.

`bun run web:e2e:capacity 3 2` builds as needed, then measures three complete comparison
runs with two workers and writes timings under `test-results/`. Counts represent
repeated pilot invocations, not additional workflow coverage. Increase the first
argument up to 100 for longer measurements; supported worker counts are 1, 2 and 4.

## Package verification with Turbo

Use `bun run check:changed` for affected packages and their consumers, or append `--dry`
to inspect the plan without running checks. Turbo includes uncommitted and untracked
files. Set `TURBO_SCM_BASE=origin/main` (or another ref) to choose the comparison base;
an unavailable base reports an error. Without an override, Turbo compares with `main`.

`bun run test`, `bun run typecheck`, `bun run build`, and `bun run check` run the respective
tasks across workspaces. Add `--filter=@study/client` to select a package, or use
`bun run test --affected` for affected tests only. Packages own their task commands;
Turbo handles selection, dependency ordering, and local caching. Shared source-only
packages participate in the graph without redundant builds or separate typecheck projects.
The existing server, client and tooling TypeScript projects remain the checking boundaries.

CI group membership is defined in `turbo.json`. Code hygiene uses `check:hygiene`
and TypeScript uses `check:types`. The browser job builds the client through its normal Turbo prerequisite.
Builds and package tests depend on `transit`, a task without a script that carries the
sources of every dependency into their cache keys. They do not wait for a typecheck, which
CI runs once, in `check:types`.
The `check:shared` job runs localization, theme, UI and Python tooling tests once. The CI job that runs it uses a standard temporary
directory so Python can execute its temporary fixtures. Database and native checks have
their own groups. Provider integrations and landing use `integrations:e2e` and
`landing-check`, respectively.

Every journey starts its own server process. `test/e2e/harness/test-server.ts` compiles that
server from the current sources once, before the first journey, so each start takes about a
third as long as running the sources.

Browser CI splits journeys over its shards with `test/e2e/harness/shard.ts`, which deals them
out in turn. Tag a journey that takes about 40 seconds or more on CI `@long`: those are dealt
first, so no shard gets several of them. The CI report lists how long each journey took. The sequential
harness cleanup checks stay in one worker. Its shards all
finish when one fails and upload separately named reports. The required
check evaluates the results of every job, including jobs skipped when a prerequisite
fails. Turbo handles caching for deterministic tasks. Server, database, integration
and browser tests run on every eligible revision.

The full local check runs each suite without sharding and stages the private server
for its packaged-runtime smoke test. Regression tests compare local and CI task
coverage and exercise the required gate when jobs fail, are cancelled or are skipped.

The shared JavaScript setup caches Bun dependency downloads and Turbo results. Native
checks retain the Cargo cache. Browser CI restores the workspace Turbo cache, so client
builds can reuse it. Artifact uploads retain
per-lane test reports even on failure. Browser CI records no traces in the first pass. When a
shard fails, it uploads the captures and report, then runs the failed journeys again with
tracing and uploads those traces as `web-e2e-traces-<app>-<shard>`. The shard stays failed
even if that second run passes. Every CI artifact expires within
a week, since stored artifacts are billed Actions storage.

The CI timing report job charts every job and step in the run summary, with tables of the
slowest jobs, steps and browser journeys. Its `ci-timing-trace` artifact is a flamegraph of
the same run, down to each journey on each worker: open it in <https://ui.perfetto.dev> or
<https://speedscope.app>. The report is informational and outside the required check.

Release builds run one desktop bundle job per platform, in parallel, for Linux x64, Linux
ARM64, macOS ARM64 and Windows x64. The
single publisher waits for every platform, verifies the complete signed artifact set,
and only then publishes the release.

The shared Ubuntu runner setup retries transient APT download failures for both package
indexes and installation. It fails the job if downloads still fail.

Pure unit tests, typechecks and web builds are cached locally under `.turbo/cache`.
Root task commands evict entries older than seven days and then the oldest entries above
512 MiB after Turbo exits. Persistent Vitest transforms are bounded separately to 128 MiB
and seven days, so edited source revisions cannot accumulate indefinitely. Eviction removes archives and their metadata together; cache
misses simply rerun the task. Architecture checks reject bypassed root entry points,
divergent native output paths and broadened image contexts. Oxlint rejects persistent
module caching in disposable runners and contract fixtures allocated under `test-results/`. Direct `bun --bun turbo` calls bypass this maintenance.
Server/database, real integration, browser-journey, tooling and native tests stay uncached.
Repository-wide static gates also run fresh. Their inputs select shared policy changes for
affected checks; selected package checks still require the complete static gates.
Build output and generated routes are restored on cache hits. Shared configuration and
explicit cross-package inputs invalidate affected task results; task-input-aware selection
is enabled and covered by regression tests. Local full checks keep sequential task execution. CI aggregate tasks run up to two
independent tasks concurrently; Turbo preserves prerequisites for route generation and builds. No remote cache is configured,
and the root commands disable Turbo telemetry.

Affected checks do not establish that the entire repository passes. `bun run check` and the
full CI gates remain required; native launchers and desktop lifecycle commands keep their
existing interface. The standalone landing workspace is checked as an uncached root task.

### Test fixtures

Client component and route tests import `test` from `#client/test/scenarios.tsx`.
Request the fixtures each test uses. For example, the settings hook reads through the
typed RPC fixture and renders with the app providers.

```tsx
import { useGeneralSettings } from '#client/pages/settings/general/use-general.ts';
import { test } from '#client/test/scenarios.tsx';

test('renders the saved text size', async ({ react, rpc, expect }) => {
  rpc.given({
    'settings.appSettings': { language: 1, appearance: 3, zoomPercent: 100, onboarded: true }
  });
  const { result } = react.renderHook(useGeneralSettings);
  await react.waitFor(() => expect(result.current.data?.zoomPercent).toBe(100));
});
```

Use `test.for` for parameterized client cases and `test.extend('locale', 'italian')`
for Italian. Tests that replace a module register the disposable returned by
`vi.doMock` with the `moduleMocks` fixture before importing the subject.

Database tests request `db` for an isolated connection or `databases` for multiple
independent databases. Server RPC specs use `await using app = await createTestApp()`
for a Nest application, isolated SQLite and a typed HTTP client. Use `await app.reopen()`
and retain the returned app to exercise restart with the same database.

Browser journeys use the Playwright harness described above. Their `rpc.client`
connects to the same isolated server as the browser page. Process, temporary-directory
and runner policy helpers are exported from `@study/server/testing/support`.
