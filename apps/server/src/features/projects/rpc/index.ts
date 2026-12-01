/** @file Binds the public project RPC group to the project service without adding domain behavior. */

import { ProjectsRpc } from '@study/contracts';
import { defineRpc } from '@study/server';

import { Projects } from '#server/features/projects/service/index';

export const ProjectsRpcLive = defineRpc(ProjectsRpc, { projects: Projects }, ({ projects }) => ({
  'projects.project': ({ id }) => projects.project(id),
  'projects.findProject': ({ id }) => projects.findProject(id)
}));
