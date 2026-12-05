import { blockContentSchema, createBlock } from '@study/server/api';
import type { Block, BlockContent, Document } from '@study/server/api';

import { intentHash } from '../../decoders/intent.decoder.ts';
import * as featureErrors from '../../errors.ts';
import type { PageTransformOutput } from '../dto/page-transform-model.dto.ts';

/** Provider JSON carries image source identifiers as decimal strings. */
function decodeContent(encoded: PageTransformOutput['blocks'][number]): BlockContent {
  return blockContentSchema.parse(
    encoded.type === 'image' ? { ...encoded, sourceId: BigInt(encoded.sourceId) } : encoded
  );
}

function contentIdentity(content: BlockContent) {
  return intentHash(blockContentSchema, content);
}

/**
 * Gives provider blocks canonical identities. Blocks identical to the edit target keep its
 * identities, each matched once in target order; report ordinals become block identities.
 */
export function canonicalPageTransformOutput(
  output: PageTransformOutput,
  targetBlocks: readonly Block[] = []
) {
  const unchanged = new Map<string, Block[]>();

  for (const block of targetBlocks) {
    const key = contentIdentity(block.content);
    const candidates = unchanged.get(key) ?? [];

    candidates.push(block);
    unchanged.set(key, candidates);
  }

  const blocks = output.blocks.map((encoded) => {
    const content = decodeContent(encoded);
    const original = unchanged.get(contentIdentity(content))?.shift();

    return createBlock(content, { type: 'authored' }, original?.id);
  });
  const report = {
    notes: output.notes.map(({ blockOrdinals, ...note }) => ({
      ...note,
      blockIds: blockOrdinals.map((ordinal) => {
        const block = blocks[ordinal];

        if (!block) throw featureErrors.invalidInput('Report block is unavailable');

        return block.id;
      })
    }))
  };
  const document: Document = {
    blocks,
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
  };

  return { document, report };
}
