/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Lists every environment variable a test may require.                               │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Names each variable once and says what a developer or CI must set it to.               │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Pure data: tests read these only through `@study/tooling/testing/environment`.           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

export const testVariables = {
  STUDY_VOICE_MODELS_DIR:
    'Directory of prepared speech model assets; run `bun run voice:fixtures` to fill it.',
  STUDY_VOICE_REGRESSION_DIRECTORY:
    'Directory holding the two transcribe.cpp issue 252 WAV attachments for the Parakeet regression.',
  TURSO_PLATFORM_TOKEN:
    'Turso Platform API token for exactly one organization; remote tests create and delete databases there.'
} as const;
