/** @file Checks durable, idempotent model update notifications with real SQLite. */
import { test } from '@study/testing';

import { Settings } from './index.ts';

const notice = {
  tier: 'medium',
  provider: 1,
  previousModel: 'gpt-6.1-sol',
  model: 'gpt-6.2-sol'
} as const;

test.server.stable(
  'catalog refresh leaves selections pinned and applies only the accepted current recommendation',
  async ({ feature, expect }) => {
    const host = await feature(Settings.layer);
    let settings = await host.use(Settings);
    const refresh = (model: string) =>
      settings.refreshModelCatalog({ '1': [notice.previousModel, model] }, [{ ...notice, model }]);

    await refresh(notice.model);
    expect(await settings.model('medium')).toMatchObject({ modelId: notice.previousModel });
    expect(await settings.modelUpdates()).toEqual([notice]);
    await settings.updateModel(notice, false);
    await host.reopen();
    settings = await host.use(Settings);
    await refresh(notice.model);
    expect(await settings.modelUpdates()).toEqual([]);
    const latest = { ...notice, model: 'gpt-6.3-sol' };

    await refresh(latest.model);
    await expect(settings.updateModel(notice, true)).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    expect(await settings.modelUpdates()).toEqual([latest]);
    await settings.updateModel(latest, false);
    await refresh(notice.model);
    expect(await settings.modelUpdates()).toEqual([]);
    const accepted = { ...latest, model: 'gpt-6.4-sol' };

    await refresh(accepted.model);
    await settings.updateModel(accepted, true);
    expect(await settings.model('medium')).toMatchObject({ modelId: accepted.model });
    expect(await settings.modelUpdates()).toEqual([]);
  }
);

test.server.stable(
  'a newly discovered tier recommendation survives subsequent visits without changing the selection',
  async ({ feature, expect }) => {
    const settings = await (await feature(Settings.layer)).use(Settings);
    const previousModel = 'haiku-current';
    const model = 'new-claude-model';
    const suggestion = { anthropic: { tiny: model } };

    await settings.refreshModelCatalog({ anthropic: [previousModel] }, []);
    await settings.saveLlmSettings({
      ...(await settings.llmSettings()),
      tiny: { provider: 'anthropic', model: previousModel }
    });
    await settings.refreshModelCatalog({ anthropic: [model, previousModel] }, [], suggestion);
    await settings.refreshModelCatalog({ anthropic: [model, previousModel] }, [], suggestion);
    expect(await settings.modelUpdates()).toEqual([
      { provider: 'anthropic', tier: 'tiny', model, previousModel }
    ]);
    expect((await settings.llmSettings()).tiny.model).toBe(previousModel);
  }
);
