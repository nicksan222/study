import { Injectable } from '@nestjs/common';

import { runIsolated } from '#core/isolation/bun';

import { ShortRenderer } from '../rendering/support/short-renderer.ts';
import type { RenderedShort, ShortRecipe } from '../rendering/support/short-renderer.ts';

/** Draws and encodes in a process of its own, so a long render never holds up the server. */
@Injectable()
export class BunShortRenderer extends ShortRenderer {
  async available(): Promise<boolean> {
    return true;
  }

  render(
    recipe: ShortRecipe,
    cancellation: AbortSignal,
    progressed?: () => void
  ): Promise<RenderedShort> {
    return runIsolated(
      new URL('../rendering/support/bun/render-worker.ts', import.meta.url),
      recipe,
      cancellation,
      progressed
    );
  }
}
