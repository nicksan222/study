import { Injectable } from '@nestjs/common';

import { BackupParticipant } from '#core/backups/backup-participant.decorator';
import type { BackupHooks } from '#core/backups/backup-participant.decorator';
import type { Transaction } from '#core/database/database.service';
import {
  and,
  blocks,
  document_assets,
  eq,
  source_processing,
  source_snapshots,
  sources
} from '#core/database/index';

import * as featureErrors from '../errors.ts';
import { sameBytes, sha256, SourcesRepository } from '../sources.repository.ts';
import { decodeBlockContent } from '../support/document.shared.ts';

/** Verifies that every source in a detached backup retains its original and revision assets. */
@BackupParticipant()
@Injectable()
export class SourceBackupRepository implements BackupHooks {
  constructor(private readonly sources: SourcesRepository) {}

  validateBackup(tx: Transaction): void {
    this.validateOriginals(tx);
    this.validateImages(tx);
    this.validateCurrentRevisions(tx);
  }

  private validateOriginals(tx: Transaction): void {
    for (const source of tx.orm.select().from(sources).all()) {
      const bytes = this.sources.original(tx, source.id) ?? invalidBackupAssets();

      if (
        BigInt(bytes.byteLength) !== source.size_bytes ||
        !sameBytes(sha256(bytes), source.sha256)
      )
        invalidBackupAssets();
    }
  }

  private validateImages(tx: Transaction): void {
    const rows = tx.orm
      .select({
        content: blocks.content,
        sourceId: document_assets.source_id,
        revision: document_assets.revision,
        kind: source_snapshots.kind,
        mime: source_snapshots.mime
      })
      .from(blocks)
      .leftJoin(
        document_assets,
        and(
          eq(document_assets.document_id, blocks.document_id),
          eq(document_assets.block_id, blocks.editing_id)
        )
      )
      .leftJoin(
        source_snapshots,
        and(
          eq(source_snapshots.source_id, document_assets.source_id),
          eq(source_snapshots.revision, document_assets.revision)
        )
      )
      .all();

    for (const block of rows) {
      const content = decodeBlockContent(block.content);

      if (content.type !== 'image') continue;

      if (
        block.sourceId !== content.sourceId ||
        block.revision !== BigInt(content.revision) ||
        block.kind !== 'image' ||
        !block.mime?.toLowerCase().startsWith('image/')
      )
        invalidBackupAssets();
    }
  }

  private validateCurrentRevisions(tx: Transaction): void {
    for (const blob of tx.orm.select().from(source_snapshots).all()) {
      if (!blob.bytes.length) invalidBackupAssets();

      const current = tx.orm
        .select({ revision: source_processing.revision })
        .from(source_processing)
        .where(eq(source_processing.source_id, blob.source_id))
        .get();

      if (current?.revision !== blob.revision) continue;

      const bytes = this.sources.original(tx, blob.source_id);

      if (bytes && !sameBytes(bytes, blob.bytes)) invalidBackupAssets();
    }
  }
}

function invalidBackupAssets(): never {
  throw featureErrors.invalidInput('Backup assets are incomplete');
}
