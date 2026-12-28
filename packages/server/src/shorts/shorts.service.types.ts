import type { SourceId } from '#api/ids';

import type { ShortStyle } from './drawing/style.ts';
import type { ShortLanguage } from './entities/short.entity.ts';
import type { RenderedShort } from './rendering/short-renderer.ts';
import type { Page } from './scenes/pages.ts';
import type { Scene } from './scenes/scenes.ts';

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
