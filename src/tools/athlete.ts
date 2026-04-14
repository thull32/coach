import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { IntervalsClient } from '../api-client.js';

export function registerAthleteTools(server: McpServer, client: IntervalsClient): void {
  server.registerTool('get_athlete_profile', {
    description: `Get the athlete's intervals.icu profile including sport-specific settings.
Returns: FTP (Functional Threshold Power), LTHR (Lactate Threshold Heart Rate), max HR,
resting HR, threshold pace, training zones, weight, and sport-specific configurations.
Use this to understand baseline fitness settings that contextualize all other training data.`,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async () => {
    try {
      const data = await client.getAthlete();
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
