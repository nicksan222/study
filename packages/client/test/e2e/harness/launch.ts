import { inheritedEnvironment } from '@study/env';
import { fontConfiguration } from '@study/tooling/testing/capture-fonts';
import type { LaunchOptions } from 'playwright';

// Chromium drops LCD text antialiasing whenever a layer is re-rastered, so captures under
// load would flicker between colour fringes and greyscale on the same glyph edge.
/** Browser launch options every capture shares. */
export const launchOptions: LaunchOptions = {
  args: ['--disable-lcd-text'],
  env: inheritedEnvironment({ FONTCONFIG_FILE: fontConfiguration })
};

/** Replays the recorded voice sample as a granted microphone. */
export const recordedMicrophoneArgs = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  `--use-file-for-fake-audio-capture=${Bun.fileURLToPath(new URL('../../../../../tooling/testing/fixtures/voice/it_it_0228.wav', import.meta.url))}`
];
