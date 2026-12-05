import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { ModelPolicyService } from '#core/ai';
import { HttpFetch } from '#core/http/http-fetch.service';

import { modelIdSchema } from '../entities/llm-settings.entity.ts';
import type { ModelTier } from '../entities/llm-settings.entity.ts';
import * as featureErrors from '../errors.ts';
import type { CatalogIdentity } from '../settings.repository.types.ts';

/** Catalog keys where the public catalog names a provider differently. */
const catalogIds: Readonly<Record<string, string>> = {
  together: 'togetherai',
  fireworks: 'fireworks-ai'
};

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
  constructor(
    private readonly http: HttpFetch,
    private readonly policy: ModelPolicyService
  ) {}

  async catalogs(
    providers: readonly string[],
    signal?: AbortSignal
  ): Promise<(readonly [string, ProviderCatalog])[]> {
    const parsed = providersSchema.safeParse(await this.download(signal));

    if (!parsed.success)
      throw featureErrors.temporarilyUnavailable('Invalid model catalog', { cause: parsed.error });

    const catalog = parsed.data;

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
