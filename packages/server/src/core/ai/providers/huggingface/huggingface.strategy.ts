import { z } from 'zod';

import { releaseDate } from '../model-listing.ts';
import type { ListedModel } from '../model-strategy.types.ts';
import { compatibleModel, OpenAiCompatibleStrategy } from '../openai-compatible.strategy.ts';
import { huggingFaceProvider } from './huggingface.ts';

const huggingFaceModel = compatibleModel.extend({
  providers: z.array(
    z.object({
      provider: z.string(),
      status: z.string().optional(),
      supports_tools: z.boolean().optional(),
      supports_structured_output: z.boolean().optional(),
      pricing: z.object({ input: z.number(), output: z.number() }).optional()
    })
  )
});

const isDefault = (id: string, host: string) => `${id}:${host}` === huggingFaceProvider.model;

export class HuggingFaceStrategy extends OpenAiCompatibleStrategy<
  z.infer<typeof huggingFaceModel>
> {
  protected readonly name = 'huggingface';
  protected readonly baseURL = huggingFaceProvider.baseURL;
  protected readonly entry = huggingFaceModel;

  /**
   * Names the host in the id (`org/model:host`): only some hosts of a model support tools and
   * structured output, and the router would otherwise choose any of them.
   */
  protected override describe({
    id,
    created,
    providers
  }: z.infer<typeof huggingFaceModel>): ListedModel | undefined {
    const [host] = providers
      .filter(
        (entry) =>
          (entry.status ?? 'live') === 'live' &&
          entry.supports_tools &&
          entry.supports_structured_output
      )
      .toSorted(
        (a, b) =>
          Number(isDefault(id, b.provider)) - Number(isDefault(id, a.provider)) ||
          (a.pricing?.output ?? Number.MAX_VALUE) - (b.pricing?.output ?? Number.MAX_VALUE)
      );

    return (
      host && {
        id: `${id}:${host.provider}`,
        name: id.slice(id.indexOf('/') + 1),
        released: releaseDate(created),
        price: host.pricing
      }
    );
  }
}
