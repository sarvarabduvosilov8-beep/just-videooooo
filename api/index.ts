import express from 'express';
import {attachApiRoutes} from '../server/apiApp.js';

const app = express();
attachApiRoutes(app);

// Always return JSON even on unexpected Vercel runtime errors
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    const msg = err instanceof Error ? err.message : 'Kutilmagan server xatoligi.';
    if (!res.headersSent) {
      res.status(500).json({error: msg});
    }
  }
);

export default app;
