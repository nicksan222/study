import type { SourceId } from '#api/ids';
import type { StepRun } from '#core/workflows';

import type { ShortStyle } from './entities/short-style.entity.ts';
import type { ShortLanguage, ShortRequest } from './entities/short.entity.ts';
import type { RenderedShort } from './rendering/support/short-renderer.ts';
import type { Page } from './scenes/support/pages.ts';
import type { Scene } from './scenes/support/scenes.ts';

/** A short's script once every scene is known to be drawable. */
export interface ShortScript {
  readonly title: string;
  readonly scenes: readonly Scene[];
}

/** A picture from the material; scenes show it by its place in the request's list, from 1. */
export interface ShortPicture {
  readonly id: SourceId;
  readonly description: string;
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

export interface Writing {
  readonly request: ShortRequest;
  readonly pictures: readonly ShortPicture[];
  readonly run: StepRun;
  /** Throws once nobody waits for the result any more. */
  readonly preflight: () => Promise<void>;
}
