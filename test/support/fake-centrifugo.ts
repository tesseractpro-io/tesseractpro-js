import type { AddressInfo } from 'node:net';
import { type WebSocket, WebSocketServer } from 'ws';

/** A command of the Centrifugo client protocol v2 (JSON). */
export interface Command {
  id?: number;
  connect?: { token?: string; name?: string };
  subscribe?: { channel: string; recover?: boolean; offset?: number; epoch?: string };
  unsubscribe?: { channel: string };
  refresh?: { token: string };
}

export type SubscribeReply =
  { result: Record<string, unknown> } | { error: { code: number; message: string; temporary?: boolean } };

/**
 * Speaks enough of the Centrifugo protocol (connect, subscribe, refresh,
 * publications, dropped connections) to exercise the realtime client.
 */
export class FakeCentrifugo {
  readonly commands: Command[] = [];
  /** Fields of the connect reply; set `expires` and `ttl` to make the client refresh. */
  connectResult: Record<string, unknown> = {};
  /** The subscribe reply of a channel; the default subscribes without recovery. */
  onSubscribe: (subscribe: NonNullable<Command['subscribe']>) => SubscribeReply = () => ({ result: {} });
  readonly #server: WebSocketServer;
  #socket: WebSocket | undefined;
  #listeners: Array<(command: Command) => void> = [];

  private constructor(server: WebSocketServer) {
    this.#server = server;
    server.on('connection', (socket) => {
      this.#socket = socket;
      socket.on('message', (data) => {
        for (const line of data.toString().split('\n')) {
          if (line.trim() !== '') this.#handle(socket, JSON.parse(line));
        }
      });
    });
  }

  static async start(): Promise<FakeCentrifugo> {
    const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
    await new Promise<void>((done) => server.once('listening', () => done()));
    return new FakeCentrifugo(server);
  }

  get url(): string {
    return `ws://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  /** Resolves with the next command that matches. */
  next(match: (command: Command) => boolean): Promise<Command> {
    return new Promise((resolve) => {
      const listener = (command: Command) => {
        if (!match(command)) return;
        this.#listeners = this.#listeners.filter((l) => l !== listener);
        resolve(command);
      };
      this.#listeners.push(listener);
    });
  }

  publish(channel: string, data: unknown, offset?: number): void {
    this.#send({ push: { channel, pub: { data, ...(offset !== undefined && { offset }) } } });
  }

  /** Ends the server side of a subscription with a code (below 2500: no automatic resubscribe). */
  unsubscribe(channel: string, code: number, reason: string): void {
    this.#send({ push: { channel, unsubscribe: { code, reason } } });
  }

  /** Breaks the connection; the client reconnects on its own. */
  drop(): void {
    this.#socket?.terminate();
  }

  close(): Promise<void> {
    for (const client of this.#server.clients) client.terminate();
    return new Promise((done) => this.#server.close(() => done()));
  }

  #send(reply: unknown): void {
    this.#socket?.send(JSON.stringify(reply));
  }

  #handle(socket: WebSocket, command: Command): void {
    if (command.id === undefined) return; // a pong
    this.commands.push(command);
    let reply: unknown;
    if (command.connect) {
      reply = { id: command.id, connect: { client: 'client-1', version: '6.6.0', ...this.connectResult } };
    } else if (command.subscribe) {
      const answer = this.onSubscribe(command.subscribe);
      reply =
        'error' in answer ? { id: command.id, error: answer.error } : { id: command.id, subscribe: answer.result };
    } else if (command.refresh) {
      const { expires, ttl } = this.connectResult;
      reply = { id: command.id, refresh: { client: 'client-1', version: '6.6.0', expires, ttl } };
    } else {
      reply = { id: command.id, [Object.keys(command).find((k) => k !== 'id') ?? 'unknown']: {} };
    }
    socket.send(JSON.stringify(reply));
    for (const listener of this.#listeners) listener(command);
  }
}
