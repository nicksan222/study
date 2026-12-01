import { test } from '@study/testing';

import { Settings } from '#server/features/settings/index';

test.server.stable(
  'voice preferences default to silence filtering and survive reopening',
  async ({ feature, expect }) => {
    const host = await feature(Settings.layer);
    const settings = await host.use(Settings);
    const configured = { filterSilence: false, chunkSeconds: 10, denoise: true };

    expect(await settings.voiceSettings()).toEqual({ filterSilence: true });
    await Promise.all([
      settings.saveVoiceSettings({ filterSilence: false }),
      settings.saveVoiceSettings({ chunkSeconds: 10 }),
      settings.saveVoiceSettings({ denoise: true })
    ]);
    expect(await settings.voiceSettings()).toEqual(configured);
    await host.reopen();
    expect(await (await host.use(Settings)).voiceSettings()).toEqual(configured);
  }
);
