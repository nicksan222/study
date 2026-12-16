import { Module } from '@nestjs/common';
import type { TestingModule } from '@nestjs/testing';
import { createBlock } from '@study/server/api';
import type { ContentInput, CreateMaterialInput, ProjectId } from '@study/server/api';

import type { Transaction } from '../../src/core/database/database.service.ts';
import { MaterialContentRepository } from '../../src/materials/library/material-content.repository.ts';
import { MaterialExactInputsRepository } from '../../src/materials/library/material-exact-inputs.repository.ts';
import { MaterialReadsRepository } from '../../src/materials/library/material-reads.repository.ts';
import { MaterialWritesRepository } from '../../src/materials/library/material-writes.repository.ts';
import { PagesRepository } from '../../src/pages/pages.repository.ts';

export async function publishedMaterial(
  module: TestingModule,
  tx: Transaction,
  input: CreateMaterialInput
) {
  return module.get(MaterialWritesRepository).createMaterial(tx, { ...input, publish: true });
}

export async function projectPageInput(
  module: TestingModule,
  tx: Transaction,
  projectId: ProjectId
): Promise<ContentInput> {
  const pages = module.get(PagesRepository).on(tx);
  const page = await pages.create({
    createKey: crypto.randomUUID(),
    title: 'Practice evidence',
    inputs: [],
    citations: [],
    document: {
      blocks: [
        createBlock({
          type: 'paragraph',
          inlines: [{ type: 'text', text: 'ATP carries energy in cells.', marks: [] }]
        })
      ],
      meta: {
        extractor: null,
        extractorVersion: 1,
        provider: null,
        durationMs: null,
        pageCount: null,
        refiners: [],
        waitingFor: [],
        corrected: false,
        omissions: []
      }
    }
  });

  await pages.attachProject({ pageId: page.id, projectId });

  return { kind: 'page', versionId: page.version!.id };
}

/** Supplies providers for publishing cross-feature fixture content without starting the application. */
@Module({
  providers: [
    MaterialContentRepository,
    MaterialExactInputsRepository,
    MaterialReadsRepository,
    MaterialWritesRepository,
    PagesRepository
  ],
  exports: [MaterialWritesRepository, PagesRepository]
})
export class StudyContentTestingModule {}
