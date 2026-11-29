/** @file Composes themes application operations behind the feature boundary. */

import { defineService } from '@study/server';

import { themeOperations } from './themes.ts';

export const Themes = defineService('study/Themes', themeOperations);
