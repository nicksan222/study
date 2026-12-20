// Each paper's text, fetched by the reader when a visitor opens a material or a source.

import type { APIRoute, GetStaticPaths } from 'astro';

import { paper, papers } from '#landing/papers/index.ts';

export const getStaticPaths = (() =>
  papers.map(({ id }) => ({ params: { paper: id } }))) satisfies GetStaticPaths;

export const GET: APIRoute = ({ params }) =>
  new Response(JSON.stringify(paper(String(params.paper))), {
    headers: { 'Content-Type': 'application/json' }
  });
