import { z } from 'zod';

import { releaseDate } from '../model-listing.ts';
import type { ListedModel } from '../model-strategy.types.ts';
import { compatibleModel, OpenAiCompatibleStrategy } from '../openai-compatible.strategy.ts';
import { openrouterProvider } from './openrouter.ts';

const openRouterModel = compatibleModel.extend({
  name: z.string().optional(),
  description: z.string().optional(),
  architecture: z.object({ output_modalities: z.array(z.string()).optional() }).optional(),
  supported_parameters: z.array(z.string()).optional(),
  pricing: z.object({ prompt: z.coerce.number(), completion: z.coerce.number() }).optional()
});

const perMillion = (perToken: number) => Number((perToken * 1e6).toFixed(4));

/** Serves both a saved OpenRouter key and an OpenRouter sign-in, whose token is a key. */
export class OpenRouterStrategy extends OpenAiCompatibleStrategy<z.infer<typeof openRouterModel>> {
  protected readonly baseURL = openrouterProvider.baseURL;
  protected readonly entry = openRouterModel;

  constructor(protected readonly name: 'openrouter' | 'openrouter-signin') {
    super();
  }

  protected override describe(entry: z.infer<typeof openRouterModel>): ListedModel | undefined {
    const parameters = entry.supported_parameters;
    const usable =
      entry.architecture?.output_modalities?.includes('text') !== false &&
      (!parameters || (parameters.includes('tools') && parameters.includes('structured_outputs')));

    if (!usable) return undefined;

    const { pricing } = entry;

    return {
      id: entry.id,
      name: entry.name?.replace(/^[^:]+: /, ''),
      description: entry.description,
      released: releaseDate(entry.created),
      // Routers that pick a model per request report a negative price.
      price:
        pricing && pricing.prompt >= 0 && pricing.completion >= 0
          ? { input: perMillion(pricing.prompt), output: perMillion(pricing.completion) }
          : undefined
    };
  }
}
