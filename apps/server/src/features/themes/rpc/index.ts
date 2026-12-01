/** @file Binds the themes RPC contract to catalog, import/export, persistence, and selection service operations. */

import { ThemesRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Themes } from '#server/features/themes/service/index';

export const ThemesRpcLive = defineRpc(ThemesRpc, { themes: Themes }, ({ themes }) => ({
  'themes.theme': ({ id }) => themes.theme(id),
  'themes.findTheme': ({ id }) => themes.findTheme(id)
}));
