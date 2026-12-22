import type { AcpAgentDefinition } from './agent-host.ts';

/**
 * Claude Code through its ACP adapter, reduced to a plain model: none of its own tools, none of the
 * user's settings, hooks, instructions or MCP servers, and no way to skip permission checks.
 */
export function claudeAgent(command: AcpAgentDefinition['command']): AcpAgentDefinition {
  return {
    id: 'claude',
    command,
    sessionMeta: {
      claudeCode: {
        options: {
          tools: [],
          settingSources: [],
          strictMcpConfig: true,
          allowDangerouslySkipPermissions: false,
          persistSession: false
        }
      }
    }
  };
}
