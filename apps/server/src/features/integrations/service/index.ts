/** @file Composes integrations application operations behind the feature boundary. */

import { defineService } from '@study/server';
import { Effect } from 'effect';

import { integrationImportOperations } from './imports.ts';

export const Integrations = defineService(
  'study/Integrations',
  Effect.sync(integrationImportOperations)
);
