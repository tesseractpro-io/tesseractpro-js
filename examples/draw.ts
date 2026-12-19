// Draws a trend line (the built-in Ray tool) on a chart of a layout, from the
// lowest low of the first half of the last 100 bars to the lowest low of the
// second half. The open app shows it at once.
//
//   TESSERACTPRO_API_KEY=tpro_… LAYOUT_ID=<uuid> node examples/draw.ts
//
// Without LAYOUT_ID the most recently changed layout is used. The key needs
// layouts:read, market:read and drawings:write.

import { type Candle, TesseractPro } from '@tesseractpro/api';

const tp = new TesseractPro(undefined, { baseUrl: process.env.TESSERACTPRO_BASE_URL });

const layoutId = process.env.LAYOUT_ID ?? (await tp.layouts.list({ limit: 1 })).data[0]?.id;
if (!layoutId) throw new Error('no layouts');
const layout = await tp.layouts.get(layoutId);
const chart = layout.charts.find((c) => c.market !== null && c.timeframe !== null);
if (!chart?.market || !chart.timeframe) throw new Error(`layout ${layout.name} has no chart with its own market`);

const tool = (await tp.drawingTools.list()).find((t) => t.built_in && t.name === 'Ray');
if (!tool) throw new Error('no built-in Ray tool');

const { data: candles } = await tp.markets.candles(chart.market, { timeframe: chart.timeframe, limit: 100 });
const lowest = (bars: Candle[]) => bars.reduce((low, bar) => (bar.low < low.low ? bar : low));
const half = Math.floor(candles.length / 2);
if (half === 0) throw new Error('not enough candles');
const [from, to] = [lowest(candles.slice(0, half)), lowest(candles.slice(half))];

const drawing = await tp.drawings.create(layout.id, {
  market: chart.market,
  timeframe: chart.timeframe,
  tool_id: tool.id,
  points: [
    { time: from.time, price: from.low },
    { time: to.time, price: to.low },
  ],
});
console.log(`drew ${drawing.id} on ${layout.name}, ${chart.market} ${chart.timeframe}`);
