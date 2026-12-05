import { Injectable } from '@nestjs/common';
import { decodeBlockContent } from '@study/contracts';

import { BackupParticipant } from '../../core/backups/backup-participant.decorator.ts';
import type { BackupHooks } from '../../core/backups/backup-participant.decorator.ts';
import type { Transaction } from '../../core/database/database.service.ts';
import {
  and,
  blocks,
  document_assets,
  eq,
  source_processing,
  source_snapshots,
  sources
} from '../../core/database/index.ts';
import * as featureErrors from '../errors.ts';
import { sameBytes, sha256, SourcesRepository } from '../sources.repository.ts';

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
    for (const block of tx.orm.select().from(blocks).all()) {
      const content = decodeBlockContent(block.content);

      if (content.type !== 'image') continue;

      const root = tx.orm
        .select()
        .from(document_assets)
        .where(
          and(
            eq(document_assets.document_id, block.document_id),
            eq(document_assets.block_id, block.editing_id)
          )
        )
        .get();

      if (
        !root ||
        root.source_id !== content.sourceId ||
        root.revision !== BigInt(content.revision)
      )
        invalidBackupAssets();

      const asset = this.sources.snapshot(tx, root.source_id, Number(root.revision));

      if (!asset || asset.kind !== 'image' || !asset.mime.toLowerCase().startsWith('image/'))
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
