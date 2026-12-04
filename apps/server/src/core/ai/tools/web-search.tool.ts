import { Injectable } from '@nestjs/common';

import type { ToolCapability } from './agent-tool.decorator.ts';

/** Web search run by the model provider. Listing it in an agent's `tools` offers it to the model. */
@Injectable()
export class WebSearchTool {
  static readonly providerTool = 'web_search';

  static readonly capability: ToolCapability = {
    name: 'web_search',
    description:
      'Search the web using the selected provider for current information and supporting sources.',
    mutates: false,
    when: 'Search online when a question needs current facts or information beyond captured sources.',
    examples: ['Check the latest research on this topic.'],
    limits:
      'Read only. Cite web sources with Markdown links; reserve numbered citations for captured passages.'
  };
}
