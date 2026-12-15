import type { PipeTransform } from '@nestjs/common';

import type { AddLinkInput } from '../dto/source-inputs.dto.ts';
import { WebLink } from '../support/web-link.ts';

/** Accepts a link only at an HTTP or HTTPS address without credentials, trimmed. */
export class LinkInputPipe implements PipeTransform<AddLinkInput, AddLinkInput> {
  transform(input: AddLinkInput): AddLinkInput {
    return { ...input, url: WebLink.parse(input.url).address };
  }
}
