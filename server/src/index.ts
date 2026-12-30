import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cors from 'cors';
import express from 'express';
import { authContext } from './middleware/authContext.js';
import { securityHeaders } from './middleware/security.js';
import { agentRouter } from './routes/agentRoutes.js';
import { authRouter } from './routes/authRoutes.js';
import { farmingRouter } from './routes/farmingRoutes.js';
import { goldRouter } from './routes/goldRoutes.js';
import { pocketRouter } from './routes/pocketRoutes.js';
import { syncScheduler } from './services/syncScheduler.js';

const PORT = Number(process.env.PORT) || 3001;
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : null;

const app = express();
app.set('trust proxy', 1);

app.use(securityHeaders);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '256kb' }));
app.use(authContext);
app.use(
  compression({
    filter: (req, res) => {
      // Never buffer Server-Sent Events streams
      if (req.path.endsWith('/stream')) return false;
      return compression.filter(req, res);
    },
  })
);

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'albionhub',
    timestamp: new Date().toISOString(),
  });
});

// Modular domain routes (ready for /api/market, /api/refining, /api/crafting)
app.use('/api/auth', authRouter);
app.use('/api/gold', goldRouter);
app.use('/api/agent', agentRouter);
app.use('/api/pockets', pocketRouter);
app.use('/api/farming', farmingRouter);

// Serve built frontend SPA directly when running in single-container production mode
if (STATIC_DIR && fs.existsSync(STATIC_DIR)) {
  // Explicit SEO static routes with strict Content-Type headers (never fall through to SPA)
  app.get('/robots.txt', (_req, res) => {
    const filePath = path.join(STATIC_DIR, 'robots.txt');
    if (fs.existsSync(filePath)) {
      res.type('text/plain; charset=utf-8').sendFile(filePath);
      return;
    }
    res
      .type('text/plain; charset=utf-8')
      .send('User-agent: *\nAllow: /\n\nSitemap: https://albionhub.qwerty.ai.id/sitemap.xml\n');
  });

  app.get('/sitemap.xml', (_req, res) => {
    const filePath = path.join(STATIC_DIR, 'sitemap.xml');
    if (fs.existsSync(filePath)) {
      res.type('application/xml; charset=utf-8').sendFile(filePath);
      return;
    }
    res
      .type('application/xml; charset=utf-8')
      .send(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>https://albionhub.qwerty.ai.id/</loc>\n    <lastmod>2026-12-27</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n'
      );
  });

  app.use(
    express.static(STATIC_DIR, {
      maxAge: '7d',
      index: 'index.html',
    })
  );

  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(STATIC_DIR, 'index.html'));
  });
}

const server = app.listen(PORT, () => {
  console.log(`[AlbionHub] Listening on http://localhost:${PORT}`);
  syncScheduler.start();
});

function shutdown() {
  console.log('\n[AlbionHub] Shutting down gracefully...');
  syncScheduler.stop();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
