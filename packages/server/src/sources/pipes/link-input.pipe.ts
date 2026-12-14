import type { PipeTransform } from '@nestjs/common';

import { validateLink } from '../decoders/link.decoder.ts';
import type { AddLinkInput } from '../dto/source-inputs.dto.ts';

/** Accepts a link only at an HTTP or HTTPS address without credentials, trimmed. */
export class LinkInputPipe implements PipeTransform<AddLinkInput, AddLinkInput> {
  transform(input: AddLinkInput): AddLinkInput {
    return { ...input, url: validateLink(input.url) };
  }
}
