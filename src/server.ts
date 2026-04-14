import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Pool } from 'pg';
import type { IntervalsClient } from './api-client.js';
import { registerAthleteTools } from './tools/athlete.js';
import { registerWellnessTools } from './tools/wellness.js';
import { registerActivityTools } from './tools/activities.js';
import { registerCompositeTools } from './tools/composite.js';
import { registerEventTools } from './tools/events.js';
import { registerPowerCurveTools } from './tools/power-curves.js';
import { registerStreamTools } from './tools/streams.js';
import { registerNoteTools } from './tools/notes.js';
import { registerLoggingTools } from './tools/logging.js';
import { registerCoachNoteTools } from './tools/coach-notes.js';
import { registerProfileTools } from './tools/profile.js';
import { registerPlanTools } from './tools/plans.js';

export function createServer(client: IntervalsClient, pool: Pool): McpServer {
  const server = new McpServer({
    name: 'fitness-coach',
    version: '1.0.0',
  }, {
    capabilities: { logging: {} },
  });

  // intervals.icu tools (live API)
  registerAthleteTools(server, client);
  registerWellnessTools(server, client);
  registerActivityTools(server, client);
  registerCompositeTools(server, client);
  registerEventTools(server, client);
  registerPowerCurveTools(server, client);
  registerStreamTools(server, client);
  registerNoteTools(server, client);

  // Coaching tools (Postgres)
  registerLoggingTools(server, pool);
  registerCoachNoteTools(server, pool);
  registerProfileTools(server, pool);
  registerPlanTools(server, pool);

  return server;
}
