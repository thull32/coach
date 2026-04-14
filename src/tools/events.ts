import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { IntervalsClient } from '../api-client.js';

export function registerEventTools(server: McpServer, client: IntervalsClient): void {
  server.registerTool('get_events', {
    description: `Get planned workouts and events from the intervals.icu calendar for a date range.
Returns scheduled workouts, races, notes, and other calendar events.
Use this to see what's planned and compare planned vs actual training.`,
    inputSchema: {
      oldest: z.string().describe('Start date (YYYY-MM-DD)'),
      newest: z.string().describe('End date (YYYY-MM-DD)'),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async ({ oldest, newest }) => {
    try {
      const data = await client.getEvents(oldest, newest);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });

  server.registerTool('create_event', {
    description: `Create a planned workout or event on the intervals.icu calendar.
Use this to schedule future workouts. The event appears on the athlete's calendar.
Required: name, start_date. Optional: type (Ride/Run/Swim/Walk/WeightTraining),
description, moving_time (seconds), distance (meters).`,
    inputSchema: {
      name: z.string().describe('Workout name (e.g., "Easy Run", "Upper Body A")'),
      start_date: z.string().describe('Date for the event (YYYY-MM-DD)'),
      type: z.string().optional().describe('Activity type: Ride, Run, Swim, Walk, WeightTraining, etc.'),
      description: z.string().optional().describe('Workout description or instructions'),
      moving_time: z.number().optional().describe('Planned duration in seconds'),
      distance: z.number().optional().describe('Planned distance in meters'),
    },
    annotations: { readOnlyHint: false, openWorldHint: true },
  }, async ({ name, start_date, type, description, moving_time, distance }) => {
    try {
      const eventData: Record<string, unknown> = {
        start_date_local: `${start_date}T00:00:00`,
        category: 'WORKOUT',
        name,
      };
      if (type) eventData.type = type;
      if (description) eventData.description = description;
      if (moving_time) eventData.moving_time = moving_time;
      if (distance) eventData.distance = distance;

      const data = await client.createEvent(eventData);
      return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
