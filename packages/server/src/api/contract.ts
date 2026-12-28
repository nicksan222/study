/** Root contract router; each feature contributes one entry. */
import { authContract } from '#auth/api';
import { integrationsContract } from '#integrations/api';
import { learningContract } from '#learning/api';
import { materialsContract } from '#materials/api';
import { notesContract } from '#notes/api';
import { pagesContract } from '#pages/api';
import { projectsContract } from '#projects/api';
import { recordingsContract } from '#recordings/api';
import { settingsContract, themesContract } from '#settings/api';
import { shortsContract } from '#shorts/api';
import { sourcesContract } from '#sources/api';
import { syncContract } from '#sync/api';
import { systemContract } from '#system/api';
import { voiceContract } from '#voice/api';
import { workflowsContract } from '#workflows/api';

export const contract = {
  auth: authContract,
  integrations: integrationsContract,
  learning: learningContract,
  notes: notesContract,
  materials: materialsContract,
  pages: pagesContract,
  projects: projectsContract,
  recordings: recordingsContract,
  settings: settingsContract,
  shorts: shortsContract,
  sources: sourcesContract,
  sync: syncContract,
  system: systemContract,
  themes: themesContract,
  voice: voiceContract,
  workflows: workflowsContract
};

export type Contract = typeof contract;
