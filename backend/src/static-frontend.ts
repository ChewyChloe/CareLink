import { INestApplication, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

const BACKEND_PATHS = /^\/(api|webhooks|health)(\/|$)/;

/**
 * Serves the built frontend (SPA) from the same origin as the API when STATIC_DIR is set.
 * Same-origin keeps the session cookie SameSite=Lax without an extra reverse proxy.
 */
export function mountStaticFrontend(app: INestApplication, staticDir: string | undefined, logger: Logger): void {
  if (!staticDir) return;
  const root = path.resolve(staticDir);
  const indexFile = path.join(root, 'index.html');
  if (!fs.existsSync(indexFile)) {
    logger.warn(`STATIC_DIR set but ${indexFile} not found; frontend not served.`);
    return;
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const express = require('express');
  const server = app.getHttpAdapter().getInstance();
  server.use(express.static(root, { index: false, maxAge: '1h', setHeaders: (res: any, file: string) => {
    if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } }));
  server.use((req: any, res: any, next: any) => {
    if (req.method !== 'GET' || BACKEND_PATHS.test(req.path) || !req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  });
  logger.log(`Serving frontend from ${root}`);
}
