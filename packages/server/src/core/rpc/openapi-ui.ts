import type { INestApplication } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';

import { openApiDocumentPath, openApiInfo } from './openapi-metadata.ts';

/** Serves the local Swagger UI and loads the generated spec over the same HTTP origin. */
export function setupOpenApiUi(app: INestApplication): void {
  SwaggerModule.setup(
    '/docs',
    app,
    { openapi: '3.1.1', info: openApiInfo, paths: {} },
    {
      raw: false,
      swaggerUrl: openApiDocumentPath,
      swaggerOptions: { spec: null, validatorUrl: null }
    }
  );
}
