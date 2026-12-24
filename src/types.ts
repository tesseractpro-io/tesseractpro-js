import type * as Events from './generated/events.js';
import type { components, operations } from './generated/openapi.js';

type Schemas = components['schemas'];

export type Problem = Schemas['Problem'];
export type ProblemCode = Schemas['ProblemCode'];
export type FieldError = Schemas['FieldError'];
export type Scope = Schemas['Scope'];
export type MarketId = Schemas['MarketId'];
export type ChartId = Schemas['ChartId'];
export type AssetType = Schemas['AssetType'];
export type Me = Schemas['Me'];
export type ApiKeyInfo = Schemas['ApiKeyInfo'];
export type RateLimits = Schemas['RateLimits'];
export type Market = Schemas['Market'];
export type MarketCapabilities = Schemas['MarketCapabilities'];
export type MarketPage = Schemas['MarketPage'];
export type Quote = Schemas['Quote'];
export type QuoteList = Schemas['QuoteList'];
export type Candle = Schemas['Candle'];
export type CandlePage = Schemas['CandlePage'];
export type Trade = Schemas['Trade'];
export type TradePage = Schemas['TradePage'];
export type LayoutSummary = Schemas['LayoutSummary'];
export type LayoutPage = Schemas['LayoutPage'];
export type Layout = Schemas['Layout'];
export type Chart = Schemas['Chart'];
export type ChartUpdate = Schemas['ChartUpdate'];
export type ChartScaling = Schemas['ChartScaling'];
export type ChartScalingUpdate = Schemas['ChartScalingUpdate'];
export type View = Schemas['View'];
export type ViewList = Schemas['ViewList'];
export type ViewRange = Schemas['ViewRange'];
export type DrawingTool = Schemas['DrawingTool'];
export type DrawingToolConstant = Schemas['DrawingToolConstant'];
export type DrawingToolList = Schemas['DrawingToolList'];
export type Point = Schemas['Point'];
export type Drawing = Schemas['Drawing'];
export type DrawingCreate = Schemas['DrawingCreate'];
export type DrawingUpdate = Schemas['DrawingUpdate'];
export type DrawingPage = Schemas['DrawingPage'];
export type RealtimeToken = Schemas['RealtimeToken'];
export type TradingAccount = Schemas['TradingAccount'];
export type TradingAccountCreate = Schemas['TradingAccountCreate'];
export type TradingAccountList = Schemas['TradingAccountList'];
export type TradingBalance = Schemas['TradingBalance'];
export type Position = Schemas['Position'];
export type PositionExit = Schemas['PositionExit'];
export type PositionList = Schemas['PositionList'];
export type PositionUpdate = Schemas['PositionUpdate'];
export type OrderSide = Schemas['OrderSide'];
export type TimeInForce = Schemas['TimeInForce'];
export type Leverage = Schemas['Leverage'];
export type Order = Schemas['Order'];
export type OrderCreate = Schemas['OrderCreate'];
export type OrderUpdate = Schemas['OrderUpdate'];
export type OrderPlacement = Schemas['OrderPlacement'];
export type OrderPage = Schemas['OrderPage'];
export type CancelledOrders = Schemas['CancelledOrders'];
export type Fill = Schemas['Fill'];
export type FillPage = Schemas['FillPage'];
export type OrderRejectReason = Schemas['OrderRejectReason'];
export type DocBook = Schemas['DocBook'];
export type DocPath = Schemas['DocPath'];
export type DocHit = Schemas['DocHit'];
export type DocHitList = Schemas['DocHitList'];
export type DocPage = Schemas['DocPage'];
export type ScriptCheckRequest = Schemas['ScriptCheckRequest'];
export type ScriptCheck = Schemas['ScriptCheck'];
export type ScriptDiagnostic = Schemas['ScriptDiagnostic'];
export type ScriptSummary = Schemas['ScriptSummary'];
export type ScriptPage = Schemas['ScriptPage'];
export type Script = Schemas['Script'];
export type ScriptInput = Schemas['ScriptInput'];
export type ScriptCreate = Schemas['ScriptCreate'];
export type ScriptUpdate = Schemas['ScriptUpdate'];
export type Indicator = Schemas['Indicator'];
export type IndicatorPage = Schemas['IndicatorPage'];
export type ChartIndicator = Schemas['ChartIndicator'];
export type ChartIndicatorList = Schemas['ChartIndicatorList'];
export type ChartIndicatorCreate = Schemas['ChartIndicatorCreate'];
export type IndicatorOutput = Schemas['IndicatorOutput'];
export type IndicatorPlot = Schemas['IndicatorPlot'];
export type IndicatorLog = Schemas['IndicatorLog'];

type Query<Op extends keyof operations> = NonNullable<operations[Op]['parameters']['query']>;

export type ListMarketsParams = Query<'listMarkets'>;
export type ListCandlesParams = Query<'listCandles'>;
export type ListTradesParams = Query<'listTrades'>;
export type ListLayoutsParams = Query<'listLayouts'>;
export type ListDrawingsParams = Query<'listDrawings'>;
export type ListOrdersParams = Query<'listOrders'>;
export type ListFillsParams = Query<'listFills'>;
export type SearchDocsParams = Query<'searchDocs'>;
export type GetDocParams = NonNullable<operations['getDoc']['parameters']['query']>;
export type ListScriptsParams = Query<'listScripts'>;
export type ListIndicatorsParams = Query<'listIndicators'>;
export type IndicatorOutputParams = NonNullable<operations['getIndicatorOutput']['parameters']['query']>;

/** A resource read with its `ETag`, the version `If-Match` refers to. */
export type WithETag<T> = T & {
  /** The `ETag` of the response; `null` when the server sent none. Not enumerable, so it stays out of JSON. */
  readonly etag: string | null;
};

export type QuoteEvent = Events.QuoteEnvelope;
export type CandleEvent = Events.CandleEnvelope;
export type TradesEvent = Events.TradesEnvelope;
export type LayoutEvent = Events.LayoutEnvelope | Events.LayoutDeletedEnvelope;
export type DrawingEvent = Events.DrawingEnvelope | Events.DrawingDeletedEnvelope | Events.DrawingsClearedEnvelope;
export type OrderEvent = Events.OrderEnvelope;
export type FillEvent = Events.FillEnvelope;
export type PositionEvent = Events.PositionsEnvelope | Events.PositionClosedEnvelope | Events.MarginWarningEnvelope;
export type TradingAccountEvent =
  Events.BalanceEnvelope | Events.TradingAccountEnvelope | Events.TradingAccountDeletedEnvelope;
export type RealtimeEvent =
  | QuoteEvent
  | CandleEvent
  | TradesEvent
  | LayoutEvent
  | DrawingEvent
  | OrderEvent
  | FillEvent
  | PositionEvent
  | TradingAccountEvent;
export type EventOrigin = Events.Origin;

export type { components, Events, operations };
