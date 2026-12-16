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
  STUDY_VOICE_MODELS_DIR:
    'Directory of prepared speech model assets; run `bun run voice:fixtures` to fill it.',
  STUDY_VOICE_REGRESSION_DIRECTORY:
    'Directory holding the two transcribe.cpp issue 252 WAV attachments for the Parakeet regression.',
  TURSO_PLATFORM_TOKEN:
    'Turso Platform API token for exactly one organization; remote tests create and delete databases there.'
} as const;
