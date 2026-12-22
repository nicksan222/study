/** @file What an Agent Client Protocol agent needs from the host that runs the server. */

/** How to start an agent the user installed, and what it needs to answer as a plain model. */
export interface AcpAgentDefinition {
  readonly id: string;
  readonly command: readonly [string, ...string[]];
  /** Agent-specific `session/new` metadata, such as switching off its built-in tools. */
  readonly sessionMeta?: Readonly<Record<string, unknown>>;
}

/** A running agent that speaks newline-delimited JSON-RPC over its standard streams. */
export interface AgentProcess {
  readonly input: WritableStream<Uint8Array>;
  readonly output: ReadableStream<Uint8Array>;
  /** An empty directory, so the agent finds no project of the user's to read. */
  readonly directory: string;
  close(): Promise<void>;
}

/** A loopback address where the agent reaches Study's tools. */
export interface ToolEndpoint {
  readonly url: string;
  close(): Promise<void>;
}

/** Runs agents as child processes. Only hosts that own processes implement it; a browser cannot. */
export abstract class AgentHost {
  abstract launch(definition: AcpAgentDefinition): Promise<AgentProcess>;
  abstract serveTools(handle: (request: Request) => Promise<Response>): Promise<ToolEndpoint>;
}
