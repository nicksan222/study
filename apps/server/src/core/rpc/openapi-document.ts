import type { AnyContractRouter } from '@orpc/contract';
import { OpenAPIGenerator } from '@orpc/openapi';
import type { OpenAPI } from '@orpc/openapi';
import type { AnyRouter } from '@orpc/server';

import { failureSchema } from '../../api/errors.ts';
import { projectSchema } from '../../projects/entities/project.entity.ts';
import { documentSchema } from '../../sources/entities/document.entity.ts';
import { openApiConverter } from './openapi-codec.ts';

export const openApiPrefix = '/api';

export const openApiDocumentPath = openApiPrefix + '/openapi.json';

export const openApiInfo = { title: 'Study API', version: '1.0.0' };

const generator = new OpenAPIGenerator({ schemaConverters: [openApiConverter] });

export const openApiMethods = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace'
] as const;

export async function generateOpenApi(router: AnyRouter | AnyContractRouter) {
  const specification = await generator.generate(router, {
    info: openApiInfo,
    servers: [{ url: openApiPrefix }],
    commonSchemas: {
      Failure: { schema: failureSchema, strategy: 'output' },
      Project: { schema: projectSchema, strategy: 'output' },
      Document: { schema: documentSchema, strategy: 'output' }
    }
  });

  for (const path of Object.values(specification.paths ?? {}))
    for (const method of openApiMethods) {
      const operation = path?.[method];

      if (operation) documentResponses(operation);
    }

  return specification;
}

function documentResponses(operation: OpenAPI.OperationObject): void {
  for (const response of Object.values(operation.responses ?? {}))
    if ('content' in response && response.content && !Object.keys(response.content).length)
      delete response.content;

  operation.responses = {
    default: {
      description: 'Operation failed',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Failure' } } }
    },
    ...operation.responses
  };
}
