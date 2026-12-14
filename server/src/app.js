import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import accountRoutes from './routes/account.js';
import invitationRoutes from './routes/invitations.js';
import mediaRoutes from './routes/media.js';
import personRoutes from './routes/persons.js';
import restorationRoutes from './routes/restoration.js';
import treeRoutes from './routes/trees.js';

export function createApp() {
  const app = express();

  // The browser reaches the API through the Vite proxy (same origin), so no CORS setup is needed.
  // Uploaded images may still be embedded across origins, which this policy allows.
  // blob: lets the built frontend preview a chosen photo before it is uploaded.
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'blob:'], 'media-src': ["'self'", 'blob:'] } },
  }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/uploads', express.static(config.uploadsDir, { maxAge: '7d', immutable: true }));

  app.get('/api/health', (req, res) => res.json({ ok: true }));
  // Account first: its login/register routes must stay public; the routers below require a JWT.
  app.use('/api', accountRoutes);
  app.use('/api/trees', treeRoutes);
  app.use('/api/restoration', restorationRoutes);
  // These routers define full paths (e.g. /persons/:id, /trees/:treeId/media).
  app.use('/api', personRoutes);
  app.use('/api', mediaRoutes);
  app.use('/api', invitationRoutes);

  app.use('/api', notFoundHandler);

  // Production: one server for the built React app and the API (HTTPS is provided by the hosting).
  if (process.env.NODE_ENV === 'production' && fs.existsSync(config.clientDist)) {
    app.use(express.static(config.clientDist));
    app.get(/^(?!\/uploads\/).*/, (req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
