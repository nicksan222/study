import type { SourceId } from '#api/ids';

/** A picture from the material; scenes show it by its place in the request's list, from 1. */
export interface ShortPicture {
  readonly id: SourceId;
  readonly description: string;
}
