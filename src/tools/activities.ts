import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { IntervalsClient, IntervalsActivity } from '../api-client.js';

// The raw intervals.icu list payload runs ~1k+ chars per activity and blows
// past MCP client output limits on month-long ranges — return a curated
// summary here and leave the full record to get_activity_detail.
function summarizeActivity(a: IntervalsActivity): Record<string, unknown> {
  const summary: Record<string, unknown> = {
    id: a.id,
    date: a.start_date_local,
    type: a.type,
    name: a.name,
    moving_time_min: a.moving_time != null ? Math.round(a.moving_time / 60) : null,
    distance_m: a.distance,
    average_heartrate: a.average_heartrate,
    max_heartrate: a.max_heartrate,
    training_load: a.icu_training_load ?? a.training_load,
    intensity: a.icu_intensity ?? a.intensity,
    efficiency_factor: a.icu_efficiency_factor,
    ctl: a.icu_ctl,
    atl: a.icu_atl,
    average_cadence: a.average_cadence,
    elevation_gain_m: a.total_elevation_gain,
    calories: a.calories,
    rpe: a.icu_rpe,
    feel: a.feel,
    average_watts: a.icu_average_watts,
    pace_zone_times: a.pace_zone_times,
    hr_zone_times: a.icu_hr_zone_times ?? a.hr_zone_times,
  };
  for (const key of Object.keys(summary)) {
    if (summary[key] == null) delete summary[key];
  }
  return summary;
}

export function registerActivityTools(server: McpServer, client: IntervalsClient): void {
  server.registerTool('get_activities', {
    description: `Get a summarized list of activities (workouts) for a date range from intervals.icu.
Returns per activity: id, date, type, name, duration, distance, average/max HR,
training load, intensity, efficiency factor, CTL/ATL at time of workout,
pace/HR zone times, cadence, elevation, calories, RPE, feel (null fields omitted).
Use this to review training history and load distribution; use get_activity_detail
with an activity id for the full record.`,
    inputSchema: {
      oldest: z.string().describe('Start date (YYYY-MM-DD)'),
      newest: z.string().describe('End date (YYYY-MM-DD)'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ oldest, newest }) => {
    try {
      const data = await client.getActivities(oldest, newest);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data.map(summarizeActivity)) }] };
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
