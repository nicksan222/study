/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Lists every environment variable Study code reads.                                 │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Names each variable once and says who sets it and to what.                             │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Pure data: code reads these only through `@study/env`.                                   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

export const variables = {
  ARTIFACT_URL: 'CI: URL of the uploaded material gallery artifact, linked from the job summary.',
  BASE_SHA: 'Dependabot merge: commit the pull request was opened against.',
  CI: 'Set by CI runners; switches reporters and worker counts and forbids baseline updates.',
  CLAUDE_CODE_OAUTH_TOKEN: 'Devcontainer: token that signs the maintainer agent team in.',
  E2E_REVIEW: 'Browser journeys: keep traces, videos and screenshots of passing runs for review.',
  E2E_UPDATE:
    'Browser journeys: `workflow/name` scope whose screenshot baselines may be rewritten.',
  E2E_UPDATE_RUN: 'Browser journeys: identifier of the baseline update run collecting captures.',
  GH_TOKEN: 'GitHub CLI token; CI provides it and the devcontainer loads a saved one.',
  GITHUB_ENV: 'Set by GitHub Actions: file whose lines become environment for later steps.',
  GITHUB_OUTPUT: 'Set by GitHub Actions: file whose lines become step outputs.',
  GITHUB_REPOSITORY: 'Set by GitHub Actions: `owner/name` of the repository being built.',
  GITHUB_STEP_SUMMARY: 'Set by GitHub Actions: Markdown file shown as the job summary.',
  HAS_SIGNING_KEY: 'Release: `true` when the updater signing key secret is configured.',
  HEAD_REF: 'Dependabot merge: branch the pull request proposes.',
  HOME: 'The user home directory.',
  NEST_LOG_LEVEL: 'Server: Nest log levels; when unset Study logs log, warn, error and fatal.',
  OPTIMIZE_DEPENDENCIES: 'CI setup: `false` builds Rust dependencies without optimization.',
  PACKAGES: 'CI setup: space-separated apt packages to install on the runner.',
  PATH: 'Executable search path.',
  PR_URL: 'Dependabot merge: URL of the pull request to merge.',
  RESULTS: 'CI gate: JSON of the required lanes and their results.',
  RUNNER_TEMP: 'Set by GitHub Actions: temporary directory cleared after each job.',
  SSL_CERT_FILE: 'Extra trusted CA bundle passed to integration containers behind a TLS proxy.',
  STUDY_DATABASE: 'SQLite path of the library, or `:memory:` for a private database.',
  STUDY_DROPBOX_APP_KEY:
    'Server: app key of the Dropbox app library sync signs in to; the app registers `http://127.0.0.1:47391/auth/callback` as a redirect URI. Desktop releases carry the repository variable of the same name; a value set at runtime wins.',
  STUDY_E2E_APP:
    'Browser journeys: directory of the app under test; defaults to the working directory.',
  STUDY_E2E_SERVER: 'Browser journeys: path of the compiled test server, set by the run itself.',
  STUDY_GOOGLE_CLIENT_ID:
    'Server: client id of the Google Cloud OAuth client library sync signs in to Google Drive with; a Desktop app client, which accepts the loopback redirect `http://127.0.0.1:47393/auth/callback`, with the Drive API enabled. Desktop releases carry the repository variable of the same name; a value set at runtime wins.',
  STUDY_GOOGLE_CLIENT_SECRET:
    'Server: client secret of that Desktop app client. Google issues installed apps this secret without treating it as confidential; library sync sends it with token requests when set. Desktop releases carry the repository variable of the same name; a value set at runtime wins.',
  STUDY_INTEGRATION_ENVIRONMENT:
    '`true` inside the integration container, the only place provider integrations run.',
  STUDY_MODEL_UPDATE_NOTICES: 'Server: `0` turns off notices about newer models.',
  STUDY_OBSERVE: 'Server: `1` exports telemetry to the configured observability endpoint.',
  STUDY_ONEDRIVE_CLIENT_ID:
    'Server: application (client) id of the Microsoft Entra app library sync signs in to OneDrive with; a public client whose mobile and desktop platform registers `http://127.0.0.1:47392/auth/callback` as a redirect URI. Desktop releases carry the repository variable of the same name; a value set at runtime wins.',
  STUDY_PROBE_URL: 'Release smoke test: URL the packaged runtime probe requests.',
  STUDY_RELEASE_COMMIT: 'Release: commit the release tag must point at.',
  STUDY_RELEASE_DRAFT: 'Release: id of the draft GitHub release to publish.',
  STUDY_RELEASE_TAG: 'Release: tag of the draft GitHub release to publish.',
  STUDY_SERVER_URL: 'Development: origin of the running server that the web client proxies to.',
  STUDY_UPDATE_PUBLIC_KEY: 'Release: public key the desktop updater verifies downloads with.',
  STUDY_VOICE_MODELS_DIR:
    'Directory of prepared speech model assets; run `bun run voice:fixtures` to fill it.',
  STUDY_VOICE_REGRESSION_DIRECTORY:
    'Directory holding the two transcribe.cpp issue 252 WAV attachments for the Parakeet regression.',
  TEMP: 'Windows temporary directory.',
  TMP: 'Alternative temporary directory some systems set instead of TMPDIR.',
  TMPDIR: 'Temporary directory on macOS and Linux.',
  VERCEL:
    'Set to `1` by Vercel builds; the web app then asks for consent before loading Vercel Analytics and Speed Insights.',
  VERCEL_ENV:
    'Deployment a Vercel build is for; a `preview` build of the web app fills each new library with the sample coursework.',
  WAYLAND_DISPLAY: 'Name of the Wayland socket of the desktop session.',
  XDG_RUNTIME_DIR: 'Per-user runtime directory holding the Wayland socket.'
} as const;
