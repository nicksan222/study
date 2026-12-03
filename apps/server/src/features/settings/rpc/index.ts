/** @file Binds the settings RPC contract to the settings service methods. */

import { SettingsRpc } from '@study/contracts';
import { AiAdmission, ChatGptSession, defineRpc } from '@study/server';

import { Settings } from '#server/features/settings/service/index';

export const SettingsRpcLive = defineRpc(
  SettingsRpc,
  { settings: Settings, admission: AiAdmission, session: ChatGptSession },
  ({ settings, session }, waiting) => ({
    'settings.refreshModelCatalog': () => settings.refreshModelRecommendations(session),
    'settings.dismissModelUpdate': (notice) => settings.updateModel(notice, false),
    'settings.applyModelUpdate': (notice) => settings.updateModel(notice, true),
    'settings.saveConcurrencySettings': waiting(({ protect }, input) =>
      protect(async ({ settings, admission }) => {
        await settings.saveConcurrencySettings(input);
        await admission.configure(input);

        return {};
      })
    )
  })
);
