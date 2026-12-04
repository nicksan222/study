import { livePath, wire } from '@study/contracts';
import type { LiveClientMessage, LiveFrame, LiveServerMessage } from '@study/contracts';

/** A frame from the server, or the loss of the socket that carried the subscription. */
export type LiveEvent = LiveFrame<unknown> | { readonly _tag: 'Disconnected' };

export type LiveListener = (event: LiveEvent) => void;

export interface LiveConnectionOptions {
  /** Server origin; resolved again for every connection attempt. */
  readonly url: () => string | Promise<string>;
  /** Without any message for this long, the socket is treated as lost. Heartbeats keep it alive. */
  readonly livenessTimeoutMs?: number;
  readonly reconnectDelayMs?: number;
  readonly reconnectMaxDelayMs?: number;
}

interface Watch {
  readonly path: readonly string[];
  readonly input: unknown;
  readonly listener: LiveListener;
}

const normalClosure = 1000;

/**
 * One WebSocket multiplexes every live query. It opens with the first watch, closes with the
 * last, and reconnects with exponential backoff, subscribing every active watch again.
 */
export class LiveConnection {
  private readonly watches = new Map<number, Watch>();
  private readonly livenessTimeoutMs: number;
  private readonly reconnectDelayMs: number;
  private readonly reconnectMaxDelayMs: number;
  private socket: WebSocket | undefined;
  private nextId = 1;
  private failures = 0;
  private liveness: ReturnType<typeof setTimeout> | undefined;
  private reconnect: ReturnType<typeof setTimeout> | undefined;
  private connecting = false;

  constructor(private readonly options: LiveConnectionOptions) {
    this.livenessTimeoutMs = options.livenessTimeoutMs ?? 30_000;
    this.reconnectDelayMs = options.reconnectDelayMs ?? 500;
    this.reconnectMaxDelayMs =
      options.reconnectMaxDelayMs ?? Math.max(30_000, this.reconnectDelayMs);

    if (
      ![this.livenessTimeoutMs, this.reconnectDelayMs, this.reconnectMaxDelayMs].every(
        (value) => Number.isFinite(value) && value > 0
      ) ||
      this.reconnectMaxDelayMs < this.reconnectDelayMs
    )
      throw new RangeError('live connection intervals must be finite positive milliseconds');
  }

  watch(path: readonly string[], input: unknown, listener: LiveListener): () => void {
    const id = this.nextId++;

    this.watches.set(id, { path, input, listener });

    if (this.socket?.readyState === WebSocket.OPEN) this.subscribe(id);
    else void this.connect();

    return () => {
      if (!this.watches.delete(id)) return;

      if (this.socket?.readyState === WebSocket.OPEN)
        this.send({ event: 'unsubscribe', data: { id } });

      if (this.watches.size === 0) this.close();
    };
  }

  /** Drops the socket and every pending reconnect; watches added later open a new socket. */
  close(): void {
    clearTimeout(this.reconnect);
    clearTimeout(this.liveness);
    this.reconnect = undefined;
    this.failures = 0;

    const socket = this.socket;

    this.socket = undefined;
    socket?.close(normalClosure);
  }

  private async connect(): Promise<void> {
    if (this.socket || this.connecting || this.reconnect || this.watches.size === 0) return;

    this.connecting = true;
    let base: string;

    try {
      base = await this.options.url();
    } catch {
      this.connecting = false;
      this.lost();

      return;
    }

    this.connecting = false;

    if (this.socket || this.watches.size === 0) return;

    const socket = new WebSocket(`${base.replace(/^http/, 'ws')}${livePath}`);

    this.socket = socket;
    socket.addEventListener('open', () => {
      if (this.socket !== socket) return;

      this.touch();

      for (const id of this.watches.keys()) this.subscribe(id);
    });
    socket.addEventListener('message', (event) => {
      if (this.socket !== socket) return;

      this.failures = 0;
      this.touch();
      const message = JSON.parse(String(event.data)) as LiveServerMessage;
      const frame = wire.deserialize(message.frame as never) as LiveFrame<unknown>;

      this.watches.get(message.id)?.listener(frame);
    });
    socket.addEventListener('close', () => {
      if (this.socket === socket) this.lost();
    });
  }

  private subscribe(id: number): void {
    const watch = this.watches.get(id);

    if (watch)
      this.send({
        event: 'subscribe',
        data: { id, path: watch.path, input: wire.serialize(watch.input) }
      });
  }

  private send(message: LiveClientMessage): void {
    this.socket?.send(JSON.stringify(message));
  }

  private touch(): void {
    clearTimeout(this.liveness);
    this.liveness = setTimeout(() => {
      const socket = this.socket;

      if (!socket) return;

      this.lost();
      socket.close(normalClosure);
    }, this.livenessTimeoutMs);
  }

  private lost(): void {
    clearTimeout(this.liveness);
    this.socket = undefined;

    for (const { listener } of [...this.watches.values()]) listener({ _tag: 'Disconnected' });

    if (this.watches.size === 0 || this.reconnect) return;

    const delay = Math.min(
      this.reconnectMaxDelayMs,
      this.reconnectDelayMs * 2 ** Math.min(this.failures++, 16)
    );

    this.reconnect = setTimeout(() => {
      this.reconnect = undefined;
      void this.connect();
    }, delay);
  }
}
