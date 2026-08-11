import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import type { Request, Response, NextFunction } from 'express';
import pg from 'pg';
import { IntervalsClient } from './api-client.js';
import { createServer } from './server.js';
import { initSchema } from './db.js';

// ─── Environment ──────────────────────────────────────────────

const apiKey = process.env.INTERVALS_API_KEY;
const athleteId = process.env.INTERVALS_ATHLETE_ID;
const databaseUrl = process.env.DATABASE_URL;
const mcpSecret = process.env.MCP_SECRET; // Accepted as a bearer token or as an /mcp/<secret> path segment
const port = parseInt(process.env.PORT || '3000', 10);

if (!apiKey || !athleteId) {
  console.error('Missing required env vars: INTERVALS_API_KEY, INTERVALS_ATHLETE_ID');
  process.exit(1);
}
if (!databaseUrl) {
  console.error('Missing required env var: DATABASE_URL');
  process.exit(1);
}

// ─── Services ─────────────────────────────────────────────────

// Railway's private network terminates at a self-signed cert, so encrypt
// without verification there; anything else gets full verification unless
// DATABASE_SSL_NO_VERIFY=1 explicitly opts out.
function sslConfig(url: string): false | { rejectUnauthorized: boolean } {
  const host = new URL(url).hostname;
  if (host === 'localhost' || host === '127.0.0.1') return false;
  if (host.endsWith('.railway.internal')) return { rejectUnauthorized: false };
  return { rejectUnauthorized: process.env.DATABASE_SSL_NO_VERIFY !== '1' };
}

const client = new IntervalsClient(apiKey, athleteId);
const pool = new pg.Pool({
  connectionString: databaseUrl,
  ssl: sslConfig(databaseUrl),
  connectionTimeoutMillis: 5000,
});

// ─── Express App ──────────────────────────────────────────────

const allowedHosts = [
  'localhost',
  '127.0.0.1',
  '[::1]',
  'healthcheck.railway.app', // Railway's deploy healthcheck Host header
  process.env.RAILWAY_PUBLIC_DOMAIN,
  process.env.RAILWAY_PRIVATE_DOMAIN,
  ...(process.env.ALLOWED_HOSTS?.split(',').map((h) => h.trim()) ?? []),
].filter((h): h is string => Boolean(h));

const app = createMcpExpressApp({ host: '0.0.0.0', allowedHosts });

// Session tracking with timestamps for TTL cleanup
const transports: Record<string, { transport: StreamableHTTPServerTransport; lastActivity: number }> = {};
const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes

function cleanupStaleSessions() {
  const now = Date.now();
  for (const sid of Object.keys(transports)) {
    if (now - transports[sid].lastActivity > SESSION_TTL_MS) {
      transports[sid].transport.close().catch(() => {});
      delete transports[sid];
    }
  }
}

// Run cleanup every 5 minutes
const cleanupInterval = setInterval(cleanupStaleSessions, 5 * 60 * 1000);

// Health check (Railway uses this — no auth required). Always 200 once the
// server is up: a DB outage degrades the service but must not fail deploys
// or restart loops; the db field reports the real state.
app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch {
    res.json({ status: 'degraded', db: 'disconnected' });
  }
});

// ─── Auth Middleware ───────────────────────────────────────────

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function authMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!mcpSecret) {
    // No secret configured — allow all (local dev)
    next();
    return;
  }
  const header = req.headers['authorization'];
  const bearer = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
  const pathSecret = typeof req.params.secret === 'string' ? req.params.secret : null;
  if ((bearer && safeEqual(bearer, mcpSecret)) || (pathSecret && safeEqual(pathSecret, mcpSecret))) {
    next();
    return;
  }
  res.status(401).json({ error: 'Unauthorized' });
}

// ─── MCP Handlers ─────────────────────────────────────────────

// The /mcp/:secret variant exists for clients that can't send custom headers
// (e.g. claude.ai custom connectors) — the secret rides in the URL instead.
const MCP_PATHS = ['/mcp', '/mcp/:secret'];

app.post(MCP_PATHS, authMiddleware, async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;

  try {
    if (sessionId && transports[sessionId]) {
      transports[sessionId].lastActivity = Date.now();
      await transports[sessionId].transport.handleRequest(req, res, req.body);
    } else if (!sessionId && isInitializeRequest(req.body)) {
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (sid: string) => {
          transports[sid] = { transport, lastActivity: Date.now() };
        },
      });
      transport.onclose = () => {
        const sid = transport.sessionId;
        if (sid) delete transports[sid];
      };
      const server = createServer(client, pool);
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } else {
      res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Bad Request: No valid session ID' },
        id: null,
      });
    }
  } catch (error) {
    console.error('MCP POST error:', error);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      });
    }
  }
});

app.get(MCP_PATHS, authMiddleware, async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports[sessionId]) {
    res.status(400).send('Invalid or missing session ID');
    return;
  }
  transports[sessionId].lastActivity = Date.now();
  await transports[sessionId].transport.handleRequest(req, res);
});

app.delete(MCP_PATHS, authMiddleware, async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports[sessionId]) {
    res.status(400).send('Invalid or missing session ID');
    return;
  }
  await transports[sessionId].transport.handleRequest(req, res);
});

// ─── Startup ──────────────────────────────────────────────────

// Listen before the schema is ready: /health must answer during a DB outage,
// and the intervals.icu tools work without the database entirely.
let httpServer: ReturnType<typeof app.listen> | undefined;

async function initSchemaWithRetry(): Promise<void> {
  for (let delayMs = 5000; ; delayMs = Math.min(delayMs * 2, 60_000)) {
    try {
      await initSchema(pool);
      console.log('Database schema initialized');
      return;
    } catch (err) {
      console.error(
        `Schema init failed (retrying in ${delayMs / 1000}s):`,
        err instanceof Error ? err.message : err,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function main() {
  httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`Fitness Coach MCP server listening on port ${port}`);
    if (mcpSecret) {
      console.log('Authentication enabled (bearer token or URL path secret)');
    } else {
      console.log('WARNING: No MCP_SECRET set — endpoint is unauthenticated');
    }
  });
  void initSchemaWithRetry();
}

main();

// ─── Graceful Shutdown ────────────────────────────────────────

async function shutdown() {
  console.log('Shutting down...');
  clearInterval(cleanupInterval);
  httpServer?.close();
  for (const sid of Object.keys(transports)) {
    await transports[sid].transport.close().catch(() => {});
    delete transports[sid];
  }
  await pool.end().catch(() => {});
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
