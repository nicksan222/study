/** Root contract router; each feature contributes one entry. */
import { projectsContract } from './projects/projects.contract.ts';

export const contract = {
  projects: projectsContract
};

export type Contract = typeof contract;
