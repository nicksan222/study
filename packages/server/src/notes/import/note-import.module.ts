import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';

import { SourcesModule } from '#sources';

import { NoteImportService } from './note-import.service.ts';
import { HtmlImportStrategy } from './strategies/html-import.strategy.ts';
import { MarkdownImportStrategy } from './strategies/markdown-import.strategy.ts';
import { TextImportStrategy } from './strategies/text-import.strategy.ts';
import { WordImportStrategy } from './strategies/word-import.strategy.ts';

@Module({
  imports: [DiscoveryModule, SourcesModule],
  providers: [
    TextImportStrategy,
    MarkdownImportStrategy,
    WordImportStrategy,
    HtmlImportStrategy,
    NoteImportService
  ],
  exports: [NoteImportService]
})
export class NoteImportModule {}
