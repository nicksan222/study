import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { ModelPolicyService } from '#core/ai';
import { Clock } from '#core/clock';
import { HttpFetch } from '#core/http';

import {
  accountProviders,
  inferenceKeyProviders,
  modelIdSchema
} from '../entities/llm-settings.entity.ts';
import type { ModelTier } from '../entities/llm-settings.entity.ts';
import * as featureErrors from '../errors.ts';
import type { CatalogIdentity } from '../settings.repository.types.ts';

/** Catalog keys where the public catalog names a provider differently. */
const catalogIds: Readonly<Record<string, string>> = {
  together: 'togetherai',
  fireworks: 'fireworks-ai',
  'openrouter-signin': 'openrouter',
  '1': 'openai'
};

/** The catalog keys kept between downloads; the rest of a large file is dropped. */
const detailedProviders = [
  ...new Set(
    ['1', ...Object.keys(inferenceKeyProviders), ...Object.keys(accountProviders)].map(
      (provider) => catalogIds[provider] ?? provider
    )
  )
];

const catalogUrl = 'https://models.dev/api.json';

const maxCatalogBytes = 16 * 1024 * 1024;

const providersSchema = z.record(
  z.string(),
  z.object({ models: z.record(z.string(), z.unknown()) })
);

const modelSchema = z.object({
  id: modelIdSchema,
  name: z.string(),
  family: z.string().optional(),
  canonical_model_id: z.string().optional(),
  status: z.string().optional(),
  release_date: z.string().regex(/^\d{4}-\d{2}(?:-\d{2})?$/),
  tool_call: z.boolean(),
  structured_output: z.boolean().optional(),
  modalities: z.object({ output: z.array(z.string()) }),
  cost: z.object({ output: z.number().min(0) })
});

type CatalogModel = z.infer<typeof modelSchema>;

/** A provider's usable models and the model it would pick for a tier. */
export interface ProviderCatalog {
  readonly models: readonly string[];
  readonly identities: readonly CatalogIdentity[];
  recommend(
    id: string | undefined,
    tier: ModelTier,
    previous?: readonly CatalogIdentity[]
  ): string | undefined;
}

/** What a listing may lack; every field is optional so one gap does not hide the others. */
const detailsSchema = z.object({
  id: modelIdSchema,
  name: z.string().optional().catch(undefined),
  release_date: modelSchema.shape.release_date.optional().catch(undefined),
  tool_call: z.boolean().optional().catch(undefined),
  structured_output: z.boolean().optional().catch(undefined),
  modalities: modelSchema.shape.modalities.optional().catch(undefined),
  cost: z
    .object({ input: z.number().min(0), output: z.number().min(0) })
    .optional()
    .catch(undefined)
});

export interface ModelDetails {
  readonly name: string | undefined;
  readonly released: string | undefined;
  readonly price: { readonly input: number; readonly output: number } | undefined;
  /** It writes text, and nothing says it lacks the tools and structured output Study needs. */
  readonly suitable: boolean;
}

function modelDetails(entries: readonly unknown[]): ReadonlyMap<string, ModelDetails> {
  return new Map(
    entries.flatMap((entry) => {
      const { success, data } = detailsSchema.safeParse(entry);

      if (!success) return [];

      return [
        [
          data.id,
          {
            name: data.name,
            released: data.release_date,
            price: data.cost,
            suitable:
              data.tool_call !== false &&
              data.structured_output !== false &&
              (data.modalities?.output.includes('text') ?? true)
          }
        ] as const
      ];
    })
  );
}

const detailsTtlMs = 60 * 60_000;

const priceBand = { tiny: 0, medium: 1, smart: 2 } as const;

function eligible(model: CatalogModel, policy: ModelPolicyService) {
  return (
    policy.allows(model.id, model.name, model.family, model.canonical_model_id) &&
    !['alpha', 'beta', 'deprecated'].includes(model.status ?? '') &&
    model.tool_call &&
    model.structured_output !== false &&
    model.modalities.output.includes('text')
  );
}

function byRelease(models: readonly CatalogModel[]) {
  return models.toSorted(
    (a, b) => b.release_date.localeCompare(a.release_date) || a.id.localeCompare(b.id)
  );
}

function inPriceBand(models: readonly CatalogModel[], tier: ModelTier) {
  const prices = [...new Set(models.map(({ cost }) => cost.output))].sort((a, b) => a - b);
  const band = priceBand[tier];
  const lower = Math.floor((band * prices.length) / 3);
  const upper = Math.max(lower + 1, Math.floor(((band + 1) * prices.length) / 3));
  const bandPrices = new Set(prices.slice(lower, upper));

  return models.filter(({ cost }) => bandPrices.has(cost.output));
}

function identity(model: CatalogModel): CatalogIdentity {
  const canonical = modelIdSchema.safeParse(model.canonical_model_id);

  return {
    id: model.id,
    canonical: canonical.success ? canonical.data : model.id,
    ...(model.family ? { family: model.family } : {}),
    releaseDate: model.release_date
  };
}

const variantPart =
  /(?:^|[-_/.])(?:\d+(?:\.\d+)?b|haiku|sonnet|opus|flash|lite|pro|mini|nano|small|medium|large|ultra|turbo|omni|preview|instruct|thinking)(?=$|[-_/.])/g;

function variant(value: CatalogIdentity) {
  return (value.canonical.toLowerCase().match(variantPart) ?? [])
    .map((part) => part.replace(/^[-_/.]/, ''))
    .sort()
    .join('/');
}

function version(value: CatalogIdentity) {
  const parts = /^(.*?)(\d{1,3}(?:[.-]\d{1,3})+)(?![0-9a-z])(.*)$/i.exec(value.canonical);

  return parts?.[2]
    ? { stem: JSON.stringify([parts[1], parts[3]]), numbers: parts[2].split(/[.-]/).map(Number) }
    : undefined;
}

function versionOrder(a: CatalogIdentity, b: CatalogIdentity) {
  const left = version(a);
  const right = version(b);

  if (!left || !right || left.stem !== right.stem) return 0;

  for (const [index, number] of left.numbers.entries()) {
    const difference = number - (right.numbers[index] ?? 0);

    if (difference) return difference;
  }

  return -Number(right.numbers.slice(left.numbers.length).some(Boolean));
}

function releaseOrder(a: CatalogIdentity, b: CatalogIdentity) {
  const length = Math.min(a.releaseDate.length, b.releaseDate.length);

  return (
    a.releaseDate.slice(0, length).localeCompare(b.releaseDate.slice(0, length)) ||
    versionOrder(a, b)
  );
}

function family(value: CatalogIdentity) {
  if (value.family && /^qwen(?:\d+(?:\.\d+)?)?$/i.test(value.family)) return 'qwen';

  return value.family;
}

function sameVariant(a: CatalogIdentity, b: CatalogIdentity) {
  if (!a.family || family(a) !== family(b) || a.canonical === b.canonical) return false;

  const size = variant(b);

  return size ? variant(a) === size : versionOrder(a, b) !== 0;
}

function latestUnambiguous(models: readonly CatalogIdentity[]) {
  const [latest, ...others] = models.toSorted((a, b) => releaseOrder(b, a));

  return latest &&
    others.every((other) => other.canonical === latest.canonical || releaseOrder(latest, other) > 0)
    ? latest.id
    : undefined;
}

function recommended(
  available: readonly CatalogModel[],
  current: CatalogIdentity | undefined,
  tier: ModelTier
) {
  if (current) {
    const newer = latestUnambiguous(
      available
        .map(identity)
        .filter((model) => sameVariant(model, current) && releaseOrder(model, current) > 0)
    );

    if (newer) return newer;

    if (available.some((model) => model.id === current.id)) return undefined;
  }

  return latestUnambiguous(inPriceBand(available, tier).map(identity));
}

function providerCatalog(
  entries: readonly unknown[],
  policy: ModelPolicyService
): ProviderCatalog | undefined {
  const models = entries.flatMap((entry) => {
    const parsed = modelSchema.safeParse(entry);

    return parsed.success ? [parsed.data] : [];
  });

  if (!models.length) return undefined;

  const available = byRelease(models.filter((model) => eligible(model, policy)));

  if (!available.length && models.length !== entries.length) return undefined;

  return {
    models: available.map(({ id }) => id),
    identities: models.map(identity),
    recommend: (id, tier, previous = []) => {
      const current = models.find((model) => model.id === id);
      const anchor = current ? identity(current) : previous.find((model) => model.id === id);

      return recommended(available, anchor, tier);
    }
  };
}

/** Public model metadata for the API-key providers, read from the models.dev catalog. */
@Injectable()
export class ApiKeyCatalogStrategy {
  private described?: {
    readonly expiresAt: number;
    readonly providers: Promise<ReadonlyMap<string, ReadonlyMap<string, ModelDetails>>>;
  };

  constructor(
    private readonly http: HttpFetch,
    private readonly policy: ModelPolicyService,
    private readonly clock: Clock
  ) {}

  /** What the catalog knows about a provider's models, by id; one download serves them all. */
  async details(provider: string): Promise<ReadonlyMap<string, ModelDetails>> {
    if (!this.described || this.clock.now() >= this.described.expiresAt)
      this.described = {
        expiresAt: this.clock.now() + detailsTtlMs,
        providers: this.describeAll()
      };

    const { described } = this;

    try {
      return (await described.providers).get(catalogIds[provider] ?? provider) ?? new Map();
    } catch (error) {
      if (this.described === described) this.described = undefined;

      throw error;
    }
  }

  private async describeAll() {
    const catalog = await this.catalog();

    return new Map(
      detailedProviders.map((id) => [id, modelDetails(Object.values(catalog[id]?.models ?? {}))])
    );
  }

  private async catalog(signal?: AbortSignal) {
    const parsed = providersSchema.safeParse(await this.download(signal));

    if (!parsed.success)
      throw featureErrors.temporarilyUnavailable('Invalid model catalog', { cause: parsed.error });

    return parsed.data;
  }

  async catalogs(
    providers: readonly string[],
    signal?: AbortSignal
  ): Promise<(readonly [string, ProviderCatalog])[]> {
    const catalog = await this.catalog(signal);

    return providers.flatMap((provider) => {
      const entries = Object.values(catalog[catalogIds[provider] ?? provider]?.models ?? {});
      const found = providerCatalog(entries, this.policy);

      return found ? [[provider, found] as const] : [];
    });
  }

  private async download(signal?: AbortSignal): Promise<unknown> {
    const timeout = AbortSignal.timeout(8_000);
    const response = await this.http
      .fetch(catalogUrl, {
        headers: { accept: 'application/json' },
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
      })
      .catch((cause: unknown) => {
        throw featureErrors.temporarilyUnavailable('Model catalog unavailable', { cause });
      });

    if (!response.ok) {
      await response.body?.cancel();

      throw featureErrors.temporarilyUnavailable('Model catalog unavailable');
    }

    const body = await response.text();

    if (body.length > maxCatalogBytes)
      throw featureErrors.temporarilyUnavailable('Model catalog too large');

    try {
      return JSON.parse(body);
    } catch (cause) {
      throw featureErrors.temporarilyUnavailable('Invalid model catalog', { cause });
    }
  }
}
