import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { IntervalsClient } from '../api-client.js';

export function registerNoteTools(server: McpServer, client: IntervalsClient): void {
  server.registerTool('get_activity_notes', {
    description: `Get notes/messages attached to an activity in intervals.icu.
These are notes that have been manually added to activities (by the athlete or coach).`,
    inputSchema: {
      activity_id: z.string().describe('The intervals.icu activity ID'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ activity_id }) => {
    try {
      const data = await client.getActivityMessages(activity_id);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });

  server.registerTool('add_activity_note', {
    description: `Add a note/message to an activity in intervals.icu.
Use this to annotate activities with coaching observations that will also appear in intervals.icu.`,
    inputSchema: {
      activity_id: z.string().describe('The intervals.icu activity ID'),
      content: z.string().describe('The note content'),
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
  }, async ({ activity_id, content }) => {
    try {
      const data = await client.addActivityMessage(activity_id, content);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
