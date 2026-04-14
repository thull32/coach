import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { IntervalsClient } from '../api-client.js';

export function registerActivityTools(server: McpServer, client: IntervalsClient): void {
  server.registerTool('get_activities', {
    description: `Get a list of activities (workouts) for a date range from intervals.icu.
Returns per activity: id, date, type, name, duration, distance, average/max HR,
training load (icu_training_load), intensity, efficiency factor, CTL/ATL at time of workout,
pace zones, HR zones, cadence, elevation, calories, RPE, feel.
Use this to review training history and load distribution.`,
    inputSchema: {
      oldest: z.string().describe('Start date (YYYY-MM-DD)'),
      newest: z.string().describe('End date (YYYY-MM-DD)'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ oldest, newest }) => {
    try {
      const data = await client.getActivities(oldest, newest);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });

  server.registerTool('get_activity_detail', {
    description: `Get full details for a specific activity by its intervals.icu ID.
Returns everything from the activity list plus: full zone time breakdowns (HR and pace),
power data, variability index, decoupling (cardiac drift %), warmup/cooldown time,
interval summaries, training effect, and device info.
Use this for deep analysis of a specific workout.`,
    inputSchema: {
      activity_id: z.string().describe('The intervals.icu activity ID'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ activity_id }) => {
    try {
      const data = await client.getActivity(activity_id);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });

  server.registerTool('get_activity_intervals', {
    description: `Get detected intervals for a specific activity.
Returns per interval: label, type, elapsed/moving time, distance, avg/max power and HR,
pace, cadence, elevation, HR zone, power zone, decoupling, and more.
Use this to evaluate how well structured workouts were executed (e.g., were interval targets hit?).`,
    inputSchema: {
      activity_id: z.string().describe('The intervals.icu activity ID'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ activity_id }) => {
    try {
      const data = await client.getActivityIntervals(activity_id);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
