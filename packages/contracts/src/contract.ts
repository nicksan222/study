/** Root contract router; each feature contributes one entry. */
import { projectsContract } from './projects/projects.contract.ts';
import { systemContract } from './system/system.contract.ts';
import { voiceContract } from './voice/voice.contract.ts';
import { workflowsContract } from './workflows/workflows.contract.ts';

export const contract = {
  projects: projectsContract,
  system: systemContract,
  voice: voiceContract,
  workflows: workflowsContract
};

export type Contract = typeof contract;
