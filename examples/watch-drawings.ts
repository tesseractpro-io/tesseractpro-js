// Follows the drawing events of the key's owner and prints the changes made in
// the app. Runs until interrupted.
//
//   TESSERACTPRO_API_KEY=tpro_… node examples/watch-drawings.ts
//
// The key needs drawings:read.

import { TesseractPro } from '@tesseractpro/api';

const tp = new TesseractPro(undefined, { baseUrl: process.env.TESSERACTPRO_BASE_URL });
const realtime = await tp.realtime();
realtime.on('error', (error) => console.error(error.message));

const drawings = realtime.drawings();
drawings.on('error', (error) => console.error(error.message));
drawings.on('resync', () => console.log('missed events: re-read the drawings over REST'));
drawings.on('event', (event) => {
  if (event.data.origin.source !== 'app') return;
  switch (event.type) {
    case 'drawing.created':
    case 'drawing.updated': {
      const { drawing } = event.data;
      console.log(`${event.type} ${drawing.id} ${drawing.market} ${drawing.timeframe ?? '-'}`, drawing.points);
      break;
    }
    case 'drawing.deleted':
      console.log(`drawing.deleted ${event.data.drawing_id}`);
      break;
    case 'drawings.cleared':
      console.log(
        `drawings.cleared ${event.data.deleted_count} on ${event.data.market} ${event.data.timeframe ?? '-'}`,
      );
      break;
  }
});

process.on('SIGINT', () => {
  realtime.close();
  process.exit(0);
});
