/** @file Maintains durable external item identities and destination publication receipts. */

import type { NoteId, PageId, integrationImportIdSchema } from '@study/contracts';
import { integration_receipts } from '@study/db';
import type { StoreResources } from '@study/server';

export type Receipt = {
  readonly identity: string;
  readonly fingerprint: string;
  readonly importId: typeof integrationImportIdSchema.Type;
  readonly noteId: NoteId | null;
  readonly pageId: PageId | null;
};

/** Publication receipt row access over one transaction. */
export function makeReceiptRows({ db }: StoreResources) {
  return {
    receipt(identity: string): Receipt | undefined {
      const row = db.orm.query.integration_receipts.findFirst({ where: { identity } }).sync();

      return row
        ? {
            identity: row.identity,
            fingerprint: row.fingerprint,
            importId: row.import_id,
            noteId: row.note_id,
            pageId: row.page_id
          }
        : undefined;
    },

    retainReceipt(receipt: Receipt) {
      db.orm
        .insert(integration_receipts)
        .values({
          identity: receipt.identity,
          fingerprint: receipt.fingerprint,
          import_id: receipt.importId,
          note_id: receipt.noteId,
          page_id: receipt.pageId
        })
        .onConflictDoUpdate({
          target: integration_receipts.identity,
          set: { page_id: receipt.pageId, fingerprint: receipt.fingerprint }
        })
        .run();
    }
  };
}
