import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { IntervalsClient } from '../api-client.js';

export function registerStreamTools(server: McpServer, client: IntervalsClient): void {
  server.registerTool('get_activity_streams', {
    description: `Get second-by-second time-series data for an activity.
Available stream types: watts, heartrate, cadence, altitude, distance, velocity_smooth,
latlng, temp, time. Defaults to watts and heartrate.
Warning: can return large amounts of data. Use for deep analysis of specific workouts.`,
    inputSchema: {
      activity_id: z.string().describe('The intervals.icu activity ID'),
      types: z.string().optional().describe('Comma-separated stream types (default: watts,heartrate)'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ activity_id, types }) => {
    try {
      const streamTypes = types ? types.split(',').map(t => t.trim()) : ['watts', 'heartrate'];
      const data = await client.getActivityStreams(activity_id, streamTypes);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
