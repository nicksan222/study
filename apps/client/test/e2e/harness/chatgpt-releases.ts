/** @file Serves scripted ChatGPT catalog snapshots and complete Responses API results. */
import type { TestApp } from '@study/server/testing';
import { z } from 'zod';

import { AuthRepository } from '../../../../server/src/auth/auth.repository.ts';
import { DatabaseService } from '../../../../server/src/core/database/database.service.ts';

export interface ChatGptRelease {
  readonly model: string;
  /** The reply, or a reply chosen from the request's serialized Responses API body. */
  readonly text: string | ((request: string) => string | Promise<string>);
}

const responsesRequest = z.object({ model: z.string() });

const tokenRequest = z.object({ refresh_token: z.string() });

function textResponseEvents(text: string) {
  const message = {
    type: 'message',
    id: 'message',
    role: 'assistant',
    status: 'completed',
    content: [{ type: 'output_text', text, annotations: [] }]
  };

  return [
    { type: 'response.created', response: { id: 'response', created_at: 1, model: 'fixture' } },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...message, status: 'in_progress', content: [] }
    },
    {
      type: 'response.output_text.delta',
      item_id: message.id,
      output_index: 0,
      content_index: 0,
      delta: text
    },
    { type: 'response.output_item.done', output_index: 0, item: message },
    {
      type: 'response.completed',
      response: {
        id: 'response',
        created_at: 1,
        model: 'fixture',
        status: 'completed',
        output: [message],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 }
      }
    }
  ];
}

/**
 * The provider side of a ChatGPT account whose catalog grows one release at a time. Selecting a
 * release signs in with a refresh token naming it; its access token names it too, and the catalog
 * lists every release up to it. Requests to any other host reach the network unchanged.
 */
export function createChatGptReleasePeer(releases: readonly ChatGptRelease[]) {
  const indexOf = (model: string | null | undefined) =>
    releases.findIndex((release) => release.model === model);

  return {
    fetch: async (...args: Parameters<typeof fetch>) => {
      const request = new Request(...args);
      const url = new URL(request.url);

      if (request.url === 'https://models.dev/api.json') return Response.json({});

      if (url.origin === 'https://auth.openai.com' && url.pathname === '/api/accounts/oauth/token') {
        const form = tokenRequest.safeParse(
          Object.fromEntries(new URLSearchParams(await request.text()))
        );
        const model = form.success ? form.data.refresh_token : undefined;

        if (indexOf(model) < 0) return new Response(null, { status: 401 });

        return Response.json({ access_token: model, expires_in: 3600 });
      }

      if (url.origin !== 'https://api.openai.com') return fetch(request);

      const bearer = request.headers.get('authorization')?.replace(/^Bearer /, '');
      const index = indexOf(bearer);

      if (index < 0) return new Response(null, { status: 401 });

      if (url.pathname === '/v1/models' && request.method === 'GET')
        return Response.json({
          models: releases
            .slice(0, index + 1)
            .map(({ model }) => ({ slug: model, visibility: 'list' }))
        });

      if (url.pathname !== '/v1/responses' || request.method !== 'POST')
        throw new Error(`Unexpected provider request: ${request.method} ${request.url}`);

      const body = await request.text();
      const { model } = responsesRequest.parse(JSON.parse(body));
      const release = releases[indexOf(model)];

      if (!release) throw new Error(`Unexpected model ${model}`);

      const text = typeof release.text === 'function' ? await release.text(body) : release.text;

      return new Response(
        textResponseEvents(text)
          .map((event) => `data: ${JSON.stringify(event)}\n\n`)
          .join(''),
        { headers: { 'content-type': 'text/event-stream' } }
      );
    },
    /** Signs in to the account that sees `model` as its newest release, then refreshes the catalog. */
    async select(app: TestApp, model: string) {
      if (indexOf(model) < 0) throw new Error(`Unknown scripted ChatGPT model ${model}`);

      app
        .get(DatabaseService)
        .transaction(['auth'], (tx) =>
          app.get(AuthRepository).saveAccount(tx, {
            subject: `release-${model}`,
            clientId: 'release',
            refreshToken: model,
            sharing: true
          })
        );
      await app.client.settings.refreshModelCatalog({});
    }
  };
}

/** Outbound requests when no releases are scripted: an empty public catalog, the rest unchanged. */
export function publicCatalogFetch(...args: Parameters<typeof fetch>) {
  const request = new Request(...args);

  return request.url === 'https://models.dev/api.json'
    ? Promise.resolve(Response.json({}))
    : fetch(request);
}
