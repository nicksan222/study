/** @file The minimal MCP server that offers one run's tools to an agent. */

import { z } from 'zod';

export interface OfferedTool {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema: unknown;
}

export interface ToolAnswer {
  readonly text: string;
  readonly isError: boolean;
}

export interface ToolSource {
  readonly tools: readonly OfferedTool[];
  call(name: string, input: unknown): Promise<ToolAnswer>;
}

const messageSchema = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()).optional()
});

const callSchema = z.object({ name: z.string(), arguments: z.unknown().optional() });

const initializeSchema = z.object({ protocolVersion: z.string() });

type Reply = { readonly result: unknown } | { readonly error: { code: number; message: string } };

async function reply(
  method: string,
  params: Record<string, unknown> | undefined,
  source: ToolSource
): Promise<Reply> {
  switch (method) {
    case 'initialize': {
      const parsed = initializeSchema.safeParse(params);

      if (!parsed.success) return { error: { code: -32602, message: 'Invalid initialize call' } };

      return {
        result: {
          protocolVersion: parsed.data.protocolVersion,
          capabilities: { tools: {} },
          serverInfo: { name: 'study', version: '1' }
        }
      };
    }

    case 'ping':
      return { result: {} };

    case 'tools/list':
      return { result: { tools: source.tools } };

    case 'tools/call': {
      const call = callSchema.safeParse(params);

      if (!call.success) return { error: { code: -32602, message: 'Invalid tool call' } };

      const { text, isError } = await source.call(call.data.name, call.data.arguments ?? {});

      return { result: { content: [{ type: 'text', text }], isError } };
    }

    default:
      return { error: { code: -32601, message: 'Method not found' } };
  }
}

/** Answers one stateless Streamable HTTP request; there is no server-initiated stream. */
export async function serveToolRequest(request: Request, source: ToolSource): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405 });

  const message = messageSchema.safeParse(await request.json().catch(() => undefined));

  if (!message.success) return new Response(null, { status: 400 });

  const { id, method, params } = message.data;

  if (id === undefined) return new Response(null, { status: 202 });

  return Response.json({ jsonrpc: '2.0', id, ...(await reply(method, params, source)) });
}
