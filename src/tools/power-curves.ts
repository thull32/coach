import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { IntervalsClient } from '../api-client.js';

export function registerPowerCurveTools(server: McpServer, client: IntervalsClient): void {
  server.registerTool('get_power_curves', {
    description: `Get best power efforts at various durations for a date range.
Returns peak power values at durations from 1 second to hours. Use this to track
fitness improvements, identify strengths/weaknesses across the power curve, and
set training targets. Compare recent vs historical curves to assess fitness trajectory.`,
    inputSchema: {
      oldest: z.string().describe('Start date (YYYY-MM-DD)'),
      newest: z.string().describe('End date (YYYY-MM-DD)'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ oldest, newest }) => {
    try {
      const data = await client.getPowerCurves(oldest, newest);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
