import { Injectable } from '@nestjs/common';
import { RetryPolicy } from '@nestjs/resilience';
import { z } from 'zod';

import { StudyError } from '#api/errors';
import { Clock } from '#core/clock';
import { HttpFetch } from '#core/http';

import { ModelPolicyService } from '../../model-policy.service.ts';
import type { ListedModel } from '../model-strategy.types.ts';
import { readBounded } from './bounded-read.ts';
import type { Release } from './chatgpt-catalog.service.types.ts';
import { chatGptApiUrl } from './chatgpt-fetch.ts';
import { ChatGptSession } from './chatgpt-session.service.ts';

const catalogSchema = z.object({
  models: z.array(
    z.object({
      slug: z.string().regex(/^\S+$/).max(200),
      visibility: z.string(),
      display_name: z.string().optional()
    })
  )
});

// Base releases only. Preview, specialized and dated variants can have different capabilities.
const releaseSlug = /^gpt-(\d+)(?:\.(\d+))?-([a-z]+)$/;

function parseRelease(model: string): Release | undefined {
  const match = releaseSlug.exec(model);

  if (!match?.[3]) return undefined;

  return {
    family: match[3],
    model,
    generation: Number(match[1]),
    revision: Number(match[2] ?? 0)
  };
}

const compare = (a: Release, b: Release) => a.generation - b.generation || a.revision - b.revision;

/** The newer release of the same family, else the first listed model when `id` is not offered. */
export function recommendChatGptModel(
  models: readonly string[],
  id: string | undefined
): string | undefined {
  const current = id === undefined ? undefined : parseRelease(id);
  const newer = models.flatMap((model) => {
    const candidate = parseRelease(model);

    return current &&
      candidate &&
      candidate.family === current.family &&
      compare(candidate, current) > 0
      ? [candidate]
      : [];
  });

  return (
    newer.toSorted((a, b) => compare(b, a))[0]?.model ??
    (id !== undefined && models.includes(id) ? undefined : models[0])
  );
}

const ttlMs = 5 * 60_000;

const catalogRetry = new RetryPolicy({
  name: 'chatgpt-model-catalog',
  attempts: 2,
  backoff: () => 0,
  retryIf: (failure) => failure instanceof StudyError && failure.kind === 'transient'
});

/** The models the signed-in account may use, cached for five minutes per account. */
@Injectable()
export class ChatGptCatalog {
  private cached?: { account: string; models: readonly ListedModel[]; expiresAt: number };

  constructor(
    private readonly session: ChatGptSession,
    private readonly clock: Clock,
    private readonly http: HttpFetch,
    private readonly policy: ModelPolicyService
  ) {}

  async models(signal?: AbortSignal): Promise<readonly string[]> {
    return (await this.availableModels(signal)).map(({ id }) => id);
  }

  async availableModels(signal?: AbortSignal): Promise<readonly ListedModel[]> {
    const account = await this.session.accountKey();

    if (!account) throw new StudyError('auth', 'ChatGPT is not signed in');

    if (this.cached?.account === account && this.clock.now() < this.cached.expiresAt)
      return this.cached.models;

    const models = await catalogRetry.execute(({ signal }) => this.request(signal), { signal });

    this.cached = { account, models, expiresAt: this.clock.now() + ttlMs };

    return models;
  }

  private async request(signal: AbortSignal): Promise<readonly ListedModel[]> {
    for (let attempt = 0; ; attempt++) {
      const token = await this.session.token(signal);
      const response = await this.http
        .fetch(`${chatGptApiUrl}/models`, {
          headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)])
        })
        .catch((cause: unknown) => {
          signal.throwIfAborted();

          throw new StudyError('transient', 'ChatGPT model catalog request failed', { cause });
        });

      if (response.ok) return readModels(response, this.policy);

      await response.body?.cancel();

      if (response.status === 401 && attempt === 0) {
        this.session.refused(token);
        continue;
      }

      throw catalogFailure(response.status);
    }
  }
}

async function readModels(response: Response, policy: ModelPolicyService): Promise<ListedModel[]> {
  const parsed = catalogSchema.safeParse(parseJson(await readBounded(response, 2 * 1024 * 1024)));

  if (!parsed.success) throw new StudyError('transient', 'Invalid ChatGPT model catalog');

  return parsed.data.models
    .filter(
      ({ slug, visibility, display_name }) =>
        visibility === 'list' && policy.allows(slug, display_name)
    )
    .map(({ slug, display_name }) => ({ id: slug, name: display_name }));
}

function catalogFailure(status: number): StudyError {
  if (status === 401) return new StudyError('auth', 'ChatGPT session rejected');

  if (status === 403) return new StudyError('unsupported', 'ChatGPT model catalog access denied');

  if (status === 429) return new StudyError('rate_limited', 'ChatGPT model catalog rate limited');

  return new StudyError('transient', 'ChatGPT model catalog unavailable');
}

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}
