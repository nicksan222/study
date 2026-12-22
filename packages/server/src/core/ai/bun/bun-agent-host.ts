import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import { AgentHost } from '../providers/acp/agent-host.ts';
import type {
  AcpAgentDefinition,
  AgentProcess,
  ToolEndpoint
} from '../providers/acp/agent-host.ts';

/** Runs agents with the user's own environment, where they keep their sign-in. */
@Injectable()
export class BunAgentHost extends AgentHost {
  async launch(definition: AcpAgentDefinition): Promise<AgentProcess> {
    const directory = await mkdtemp(join(tmpdir(), 'study-agent-'));

    try {
      const child = Bun.spawn([...definition.command], {
        cwd: directory,
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'ignore'
      });

      return {
        input: new WritableStream({
          async write(chunk) {
            child.stdin.write(chunk);
            await child.stdin.flush();
          }
        }),
        output: child.stdout,
        directory,
        async close() {
          child.kill();
          await child.exited;
          await rm(directory, { recursive: true, force: true });
        }
      };
    } catch (error) {
      await rm(directory, { recursive: true, force: true });

      throw error;
    }
  }

  async serveTools(handle: (request: Request) => Promise<Response>): Promise<ToolEndpoint> {
    // A tool may run for minutes before it answers, longer than any idle limit Bun accepts.
    const server = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: handle });

    return { url: server.url.href, close: () => server.stop(true) };
  }
}
