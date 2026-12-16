/** Root contract router; each feature contributes one entry. */
import { authContract } from '../auth/auth.contract.ts';
import { integrationsContract } from '../integrations/integrations.contract.ts';
import { learningContract } from '../learning/learning.contract.ts';
import { materialsContract } from '../materials/materials.contract.ts';
import { notesContract } from '../notes/notes.contract.ts';
import { pagesContract } from '../pages/pages.contract.ts';
import { projectsContract } from '../projects/projects.contract.ts';
import { recordingsContract } from '../recordings/recordings.contract.ts';
import { settingsContract } from '../settings/settings.contract.ts';
import { syncContract } from '../settings/sync/sync.contract.ts';
import { themesContract } from '../settings/themes/themes.contract.ts';
import { sourcesContract } from '../sources/sources.contract.ts';
import { systemContract } from '../system/system.contract.ts';
import { voiceContract } from '../voice/voice.contract.ts';
import { workflowsContract } from '../workflows/workflows.contract.ts';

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
  sources: sourcesContract,
  sync: syncContract,
  system: systemContract,
  themes: themesContract,
  voice: voiceContract,
  workflows: workflowsContract
};

export type Contract = typeof contract;
