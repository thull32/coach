import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { IntervalsClient } from '../api-client.js';

export function registerWellnessTools(server: McpServer, client: IntervalsClient): void {
  server.registerTool('get_wellness', {
    description: `Get daily wellness and readiness data for a date range from intervals.icu.
Returns per day: training load (CTL/fitness, ATL/fatigue, TSB/form, ramp rate),
sport-specific CTL/ATL (run, ride, swim, weight training),
recovery (resting HR, HRV rMSSD/SDNN, sleep duration/quality/score, readiness),
body (weight, SpO2, body fat), subjective (soreness, fatigue, stress, mood, motivation 1-10),
steps, comments. Use 7-14 day range for daily check-ins, 42+ days for trend analysis.`,
    inputSchema: {
      oldest: z.string().describe('Start date (YYYY-MM-DD)'),
      newest: z.string().describe('End date (YYYY-MM-DD)'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ oldest, newest }) => {
    try {
      const data = await client.getWellness(oldest, newest);
      // Most wellness fields are null on any given day — dropping them keeps
      // long ranges (42+ days) inside MCP client output limits.
      const compact = data.map((day) => {
        const entry: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(day)) {
          if (value != null) entry[key] = value;
        }
        return entry;
      });
      return { content: [{ type: 'text' as const, text: JSON.stringify(compact) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
