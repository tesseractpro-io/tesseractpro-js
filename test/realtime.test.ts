import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  AuthenticationError,
  type DrawingEvent,
  type Realtime,
  SubscriptionLimitError,
  SubscriptionPermissionError,
  TesseractPro,
} from '../src/index.js';
import { FakeCentrifugo } from './support/fake-centrifugo.js';
import { API_KEY, MockServer } from './support/mock-server.js';
import { fixture, fixtures } from './support/spec.js';

const USER = '5d1e8c3a-0f2b-4a6d-8e9c-1b2a3c4d5e6f';
const DRAWINGS = `api_drawings:${USER}`;

let mock: MockServer;
let centrifugo: FakeCentrifugo;
let tp: TesseractPro;
let realtime: Realtime | undefined;

function token(value: string, channels = [`api_quotes:{market}`, `api_candles:{market}:{timeframe}`, DRAWINGS]) {
  return {
    status: 201,
    body: { ...fixture<object>('RealtimeToken'), token: value, websocket_url: centrifugo.url, channels },
  };
}

async function connect(): Promise<Realtime> {
  realtime = await tp.realtime({ minReconnectDelay: 10, maxReconnectDelay: 50 });
  return realtime;
}

beforeAll(async () => {
  mock = await MockServer.start();
  tp = new TesseractPro(API_KEY, { baseUrl: mock.baseUrl });
});
beforeEach(async () => {
  centrifugo = await FakeCentrifugo.start();
});
afterEach(async () => {
  realtime?.close();
  realtime = undefined;
  await centrifugo.close();
  const violations = [...mock.violations];
  mock.reset();
  expect(violations).toEqual([]);
});
afterAll(() => mock.close());

describe('realtime', () => {
  it('connects with a token from the API and delivers typed events, skipping unknown types', async () => {
    mock.enqueue('createRealtimeToken', token('t1'));
    const rt = await connect();
    const sub = rt.drawings();
    const subscribed = sub.once('subscribed');
    const received: DrawingEvent[] = [];
    const done = new Promise<void>((resolve) =>
      sub.on('event', (event) => {
        received.push(event);
        if (event.type === 'drawings.cleared') resolve();
      }),
    );
    await subscribed;

    expect(centrifugo.commands[0]?.connect?.token).toBe('t1');
    expect(centrifugo.commands[1]?.subscribe?.channel).toBe(DRAWINGS);
    const updated = fixtures<DrawingEvent>('DrawingEnvelope', 'events').find((e) => e.type === 'drawing.updated');
    centrifugo.publish(DRAWINGS, updated, 1);
    centrifugo.publish(DRAWINGS, { type: 'drawing.archived', v: 1, data: {} }, 2);
    centrifugo.publish(DRAWINGS, fixture('DrawingsClearedEnvelope', 'events'), 3);
    await done;

    expect(received.map((e) => e.type)).toEqual(['drawing.updated', 'drawings.cleared']);
    const [first] = received;
    if (first?.type === 'drawing.updated') expect(first.data.drawing.points).toHaveLength(2);
    expect(first).toEqual(updated);
  });

  it('subscribes to market channels by name', async () => {
    mock.enqueue('createRealtimeToken', token('t1'));
    const rt = await connect();
    const quotes = rt.quotes('btcusdt');
    const candles = rt.candles('btcusdt', '4h');
    await Promise.all([quotes.ready(), candles.ready()]);
    expect(centrifugo.commands.flatMap((c) => c.subscribe?.channel ?? [])).toEqual([
      'api_quotes:btcusdt',
      'api_candles:btcusdt:4h',
    ]);
    expect(rt.quotes('btcusdt')).toBe(quotes);
    expect(() => rt.candles('btcusdt', '4H')).toThrow(RangeError);
  });

  it('refreshes the token through the API before it expires', async () => {
    mock.enqueue('createRealtimeToken', token('t1'), token('t2'));
    centrifugo.connectResult = { expires: true, ttl: 1 };
    const refreshed = centrifugo.next((c) => c.refresh !== undefined);
    await connect();
    expect((await refreshed).refresh?.token).toBe('t2');
    expect(mock.requests.filter((r) => r.operationId === 'createRealtimeToken')).toHaveLength(2);
  });

  it('ends the connection when the key no longer gets tokens', async () => {
    mock.enqueue('createRealtimeToken', token('t1'), mock.problem(401, 'invalid-api-key'));
    centrifugo.connectResult = { expires: true, ttl: 1 };
    const rt = await connect();
    const [error] = await rt.once('error');
    expect(error).toBeInstanceOf(AuthenticationError);
    await rt.once('disconnected');
    expect(rt.state).toBe('disconnected');
  });

  it('recovers missed publications after a reconnect without a resync', async () => {
    mock.enqueue('createRealtimeToken', token('t1'));
    centrifugo.onSubscribe = (s) =>
      s.recover
        ? {
            result: {
              recoverable: true,
              epoch: 'e1',
              offset: 6,
              recovered: true,
              was_recovering: true,
              publications: [{ data: fixture('DrawingDeletedEnvelope', 'events'), offset: 6 }],
            },
          }
        : { result: { recoverable: true, epoch: 'e1', offset: 5 } };
    const rt = await connect();
    const sub = rt.drawings();
    let resyncs = 0;
    sub.on('resync', () => resyncs++);
    await sub.once('subscribed');

    const recovered = sub.once('event');
    const resubscribe = centrifugo.next((c) => c.subscribe !== undefined);
    centrifugo.drop();
    expect((await resubscribe).subscribe).toMatchObject({ channel: DRAWINGS, recover: true, offset: 5, epoch: 'e1' });
    expect((await recovered)[0].type).toBe('drawing.deleted');
    expect(resyncs).toBe(0);
  });

  it('signals resync when the gap cannot be recovered', async () => {
    mock.enqueue('createRealtimeToken', token('t1'));
    centrifugo.onSubscribe = (s) => ({
      result: { recoverable: true, epoch: 'e2', offset: 40, recovered: false, was_recovering: s.recover === true },
    });
    const rt = await connect();
    const sub = rt.drawings();
    await sub.once('subscribed');
    const resync = sub.once('resync');
    centrifugo.drop();
    await resync;
  });

  it('signals resync when a market channel comes back', async () => {
    mock.enqueue('createRealtimeToken', token('t1'));
    const rt = await connect();
    const sub = rt.quotes('btcusdt');
    await sub.once('subscribed');
    const resync = sub.once('resync');
    centrifugo.drop();
    await resync;
  });

  it('reports a refused subscription (103) as SubscriptionPermissionError', async () => {
    mock.enqueue('createRealtimeToken', token('t1'));
    centrifugo.onSubscribe = () => ({ error: { code: 103, message: 'permission denied' } });
    const rt = await connect();
    const sub = rt.trades('eurusd');
    const [error] = await sub.once('error');
    expect(error).toBeInstanceOf(SubscriptionPermissionError);
    expect(error).toMatchObject({ code: 103, channel: 'api_trades:eurusd' });
    expect(sub.state).toBe('unsubscribed');
  });

  it('reports the subscription limit (1429) as SubscriptionLimitError', async () => {
    mock.enqueue('createRealtimeToken', token('t1'));
    centrifugo.onSubscribe = () => ({ error: { code: 1429, message: 'too many subscriptions' } });
    const rt = await connect();
    const [error] = await rt.candles('btcusdt', '1m').once('error');
    expect(error).toBeInstanceOf(SubscriptionLimitError);
    expect(error.code).toBe(1429);
  });

  it('refuses account channels the key has no scope for', async () => {
    mock.enqueue('createRealtimeToken', token('t1', ['api_quotes:{market}']));
    const rt = await connect();
    expect(() => rt.layouts()).toThrow(SubscriptionPermissionError);
  });
});
