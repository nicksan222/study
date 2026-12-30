import type { ShortId, SourceId } from '#api/ids';
import type { PreparedContext } from '#core/ai';
import type { StepRun } from '#core/workflows';

import type { ShortStyle } from './entities/short-style.entity.ts';
import type { ShortLanguage, ShortRequest } from './entities/short.entity.ts';
import type { RenderedShort } from './rendering/support/short-renderer.ts';
import type { Page } from './scenes/support/pages.ts';
import type { Scene } from './scenes/support/scenes.ts';
import type { RenderClaim } from './shorts.repository.types.ts';
import type { ShortPicture } from './support/short-picture.ts';

/** A short's script once every scene is known to be drawable. */
export interface ShortScript {
  readonly title: string;
  readonly scenes: readonly Scene[];
}

/** The scripts of one request, ready to be split into shorts and drawn. */
export interface ShortScripts {
  readonly requestId: string;
  readonly style: ShortStyle;
  readonly language: ShortLanguage;
  readonly pictures: readonly SourceId[];
  readonly scripts: readonly ShortScript[];
}

/** Everything a stored short's video is drawn from. */
export interface ShortDrawing {
  readonly style: ShortStyle;
  readonly language: ShortLanguage;
  readonly pages: readonly Page[];
  readonly pictures: readonly SourceId[];
}

export interface ShortVideo extends RenderedShort {
  readonly seconds: number;
  readonly voiced: boolean;
}

/** One asking of a request; asking again makes a new one. */
export interface RequestClaim {
  readonly id: string;
  readonly eventId: string;
}

/** What some work is for: a request, by its id, or a short. */
export type ShortWorkOwner = string | ShortId;

/** A video to ask for, with the request its short belongs to. */
export interface RenderRequest extends RenderClaim {
  readonly requestId: string;
}

/** The request with its material as every writer reads it, and a search through the original. */
export type WritingMaterial = Pick<PreparedContext<string>, 'prompt' | 'search'>;

/** What one step of writing works on. */
export interface Writing {
  readonly request: ShortRequest;
  readonly language: ShortLanguage;
  readonly pictures: readonly ShortPicture[];
  readonly material: WritingMaterial;
  readonly run: StepRun;
  /** Throws once nobody waits for the result any more. */
  readonly preflight: () => Promise<void>;
}
