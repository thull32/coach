import { randomUUID } from 'node:crypto';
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
const mcpSecret = process.env.MCP_SECRET; // Optional bearer token for auth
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

const client = new IntervalsClient(apiKey, athleteId);
const pool = new pg.Pool({
  connectionString: databaseUrl,
  ssl: databaseUrl.includes('localhost') ? false : { rejectUnauthorized: false },
});

// ─── Express App ──────────────────────────────────────────────

const app = createMcpExpressApp({ host: '0.0.0.0' });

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

// Health check (Railway uses this — no auth required)
app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected' });
  } catch {
    res.status(503).json({ status: 'error', db: 'disconnected' });
  }
});

// ─── Auth Middleware ───────────────────────────────────────────

function authMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!mcpSecret) {
    // No secret configured — allow all (local dev)
    next();
    return;
  }
  const token = req.headers['authorization']?.replace('Bearer ', '');
  if (token !== mcpSecret) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
}

// ─── MCP Handlers ─────────────────────────────────────────────

app.post('/mcp', authMiddleware, async (req, res) => {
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

app.get('/mcp', authMiddleware, async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports[sessionId]) {
    res.status(400).send('Invalid or missing session ID');
    return;
  }
  transports[sessionId].lastActivity = Date.now();
  await transports[sessionId].transport.handleRequest(req, res);
});

app.delete('/mcp', authMiddleware, async (req, res) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (!sessionId || !transports[sessionId]) {
    res.status(400).send('Invalid or missing session ID');
    return;
  }
  await transports[sessionId].transport.handleRequest(req, res);
});

// ─── Startup ──────────────────────────────────────────────────

async function main() {
  await initSchema(pool);
  console.log('Database schema initialized');

  app.listen(port, '0.0.0.0', () => {
    console.log(`Fitness Coach MCP server listening on port ${port}`);
    if (mcpSecret) {
      console.log('Bearer token authentication enabled');
    } else {
      console.log('WARNING: No MCP_SECRET set — endpoint is unauthenticated');
    }
  });
}

main().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});

// ─── Graceful Shutdown ────────────────────────────────────────

async function shutdown() {
  console.log('Shutting down...');
  clearInterval(cleanupInterval);
  for (const sid of Object.keys(transports)) {
    await transports[sid].transport.close().catch(() => {});
    delete transports[sid];
  }
  await pool.end().catch(() => {});
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
