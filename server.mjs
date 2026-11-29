// Built frontend + streaming reverse proxy for a local deployment without Docker.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function filterHeaders(rawHeaders, extra = {}) {
  const skip = new Set(HOP_BY_HOP_HEADERS);
  const conn = rawHeaders.connection;
  if (typeof conn === 'string') {
    for (const token of conn.split(',')) {
      const name = token.trim().toLowerCase();
      if (name) skip.add(name);
    }
  }
  const result = {};
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (!skip.has(key.toLowerCase()) && value !== undefined) {
      result[key] = value;
    }
  }
  return { ...result, ...extra };
}

export function createWebServer({
  dist = path.join(here, 'dist'),
  business = 'http://127.0.0.1:18080',
  agent = 'http://127.0.0.1:18000',
  shutdownToken = '',
  onShutdown = () => {},
  maxBodyBytes = 5 * 1024 * 1024,
  loginBurst = 10,
  loginPerMinute = 10,
} = {}) {
  dist = path.resolve(dist);
  const buckets = new Map();
  const loginAllowed = peer => {
    const now = Date.now();
    const entry = buckets.get(peer) || { tokens: loginBurst, time: now };
    entry.tokens = Math.min(loginBurst, entry.tokens + ((now - entry.time) * loginPerMinute) / 60000);
    entry.time = now;
    const allowed = entry.tokens >= 1;
    if (allowed) entry.tokens -= 1;
    buckets.delete(peer);
    if (buckets.size >= 10000) buckets.delete(buckets.keys().next().value);
    buckets.set(peer, entry);
    return allowed;
  };

  return http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    );

    let incoming;
    let pathname;
    try {
      incoming = new URL(req.url, 'http://localhost');
      pathname = decodeURIComponent(incoming.pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }

    const stripped = pathname
      .split('/')
      .map(part => part.split(';')[0])
      .join('/');
    const securityPath = path.posix.normalize(stripped).replace(/\/$/, '') || '/';

    const isProxyPrefix = pathname.startsWith('/api/') || pathname.startsWith('/agent/');
    const isNormalizedProxy = /^\/(api|agent)(?:\/|$)/.test(securityPath);
    if (/^\/(api|agent)\/internal(?:\/|$)/.test(securityPath)) {
      res.writeHead(404).end();
      return;
    }
    if (
      (isProxyPrefix || isNormalizedProxy) &&
      (/%(?:2f|5c)/i.test(incoming.pathname) || pathname.includes('\0') || pathname.includes('\\'))
    ) {
      res.writeHead(400).end();
      return;
    }
    if (
      securityPath === '/api/auth/login' &&
      req.method === 'POST' &&
      !loginAllowed(req.socket.remoteAddress || 'unknown')
    ) {
      res
        .writeHead(429, {
          'Retry-After': String(Math.ceil(60 / loginPerMinute)),
          'Cache-Control': 'no-store',
        })
        .end();
      return;
    }
    if (pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok"}');
      return;
    }
    if (pathname === '/internal/shutdown') {
      if (!shutdownToken) {
        res.writeHead(404).end();
        return;
      }
      const value = String(req.headers['x-local-shutdown'] || '');
      if (
        req.method !== 'POST' ||
        Buffer.byteLength(value) !== Buffer.byteLength(shutdownToken) ||
        !timingSafeEqual(Buffer.from(value), Buffer.from(shutdownToken))
      ) {
        res.writeHead(403).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"stopping"}');
      setTimeout(onShutdown, 150);
      return;
    }

    if (isProxyPrefix || isNormalizedProxy) {
      if (!isProxyPrefix) {
        res.writeHead(400).end();
        return;
      }
      if (Number(req.headers['content-length'] || 0) > maxBodyBytes) {
        res.writeHead(413, { Connection: 'close' }).end();
        return;
      }
      const target = new URL(pathname.startsWith('/api/') ? business : agent);
      target.pathname = incoming.pathname;
      target.search = incoming.search;
      const client = target.protocol === 'https:' ? https : http;
      let tooLarge = false;
      const upstreamHeaders = filterHeaders(req.headers, { host: target.host });
      const upstream = client.request(
        target,
        { method: req.method, headers: upstreamHeaders },
        reply => {
          const responseHeaders = filterHeaders(reply.headers, {
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          });
          res.writeHead(reply.statusCode, responseHeaders);
          pipeline(reply, res, err => {
            if (err && !res.destroyed) res.destroy();
          });
        }
      );
      upstream.setTimeout(300000, () => upstream.destroy(Error('Upstream timeout')));
      upstream.on('error', () => {
        if (tooLarge || res.writableEnded) return;
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'application/json' }).end('{"message":"后端暂不可用"}');
        } else {
          res.destroy();
        }
      });
      req.on('aborted', () => upstream.destroy());
      res.on('close', () => {
        if (!res.writableEnded) upstream.destroy();
      });
      let received = 0;
      req.on('error', () => upstream.destroy());
      req.on('data', chunk => {
        received += chunk.length;
        if (received > maxBodyBytes && !tooLarge) {
          tooLarge = true;
          req.unpipe(upstream);
          upstream.destroy();
          if (!res.headersSent) {
            res.writeHead(413, { Connection: 'close' }).end();
          } else {
            res.destroy();
          }
          req.resume();
        }
      });
      req.pipe(upstream);
      return;
    }

    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405).end();
      return;
    }
    let file = path.resolve(dist, '.' + pathname);
    if (file !== dist && !file.startsWith(dist + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    if (
      /(^|\/)\.(?!well-known(?:\/|$))/.test(pathname) ||
      /\.(?:pem|key|p12|pfx|db|sqlite3?|sql|bak|log)$/i.test(pathname)
    ) {
      res.writeHead(404).end();
      return;
    }
    if (pathname.includes('\0') || pathname.includes('\\')) {
      res.writeHead(400).end();
      return;
    }
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {}
    if (stat?.isDirectory()) {
      file = path.join(file, 'index.html');
      try {
        stat = fs.statSync(file);
      } catch {
        stat = null;
      }
    }
    if (!stat?.isFile()) {
      if (path.extname(pathname)) {
        res.writeHead(404).end();
        return;
      }
      file = path.join(dist, 'index.html');
      try {
        stat = fs.statSync(file);
      } catch {
        res.writeHead(503).end('Build the frontend first');
        return;
      }
    }
    // Resolve symlinks as well as path segments before serving a file.
    let real;
    let realRoot;
    try {
      real = fs.realpathSync(file);
      realRoot = fs.realpathSync(dist);
    } catch {
      res.writeHead(404).end();
      return;
    }
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': path.basename(file) === 'index.html' ? 'no-cache' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createWebServer({
    business: process.env.BUSINESS_PROXY || 'http://127.0.0.1:18080',
    agent: process.env.AGENT_PROXY || 'http://127.0.0.1:18000',
    shutdownToken: process.env.LOCAL_SHUTDOWN_TOKEN || '',
    onShutdown: () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 5000).unref();
    },
  });
  const host = process.env.WEB_HOST || '127.0.0.1';
  const port = Number(process.env.WEB_PORT || 8090);
  server.listen(port, host, () => console.log(`WMS_WEB_READY http://${host}:${server.address().port}`));
}
