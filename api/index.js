// Vercel serverless entrypoint.
//
// The Express application lives in `server/index.js` so local development keeps
// using `npm start` unchanged. Vercel imports this module and calls the exported
// app as a function; `server/index.js` skips `app.listen` when `VERCEL` is set.
import app from '../server/index.js';

export default app;
