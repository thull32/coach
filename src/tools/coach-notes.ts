import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Pool } from 'pg';

export function registerCoachNoteTools(server: McpServer, pool: Pool): void {
  server.registerTool('add_note', {
    description: `Add a coaching note, user feedback, or observation to the persistent log.
Categories: coach_observation (coach's analysis), user_feedback (athlete's input),
plan_adjustment (why the plan changed), weekly_review (weekly analysis summary),
goal_update (goal changes). Tags help with retrieval.
This is the coach's long-term memory — use it to record insights that inform future decisions.`,
    inputSchema: {
      date: z.string().describe('Date this note pertains to (YYYY-MM-DD)'),
      category: z.string().describe('Note category: coach_observation, user_feedback, plan_adjustment, weekly_review, goal_update'),
      content: z.string().describe('The note content'),
      activity_id: z.string().optional().describe('Optional intervals.icu activity ID to link'),
      tags: z.array(z.string()).optional().describe('Tags for retrieval (e.g., ["recovery", "form", "squat"])'),
    },
    annotations: { readOnlyHint: false },
  }, async ({ date, category, content, activity_id, tags }) => {
    try {
      const result = await pool.query(
        `INSERT INTO notes (date, category, content, activity_id, tags)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [date, category, content, activity_id, tags ? JSON.stringify(tags) : null],
      );
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({ status: 'saved', note_id: result.rows[0].id, date, category }),
        }],
      };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });

  server.registerTool('get_notes', {
    description: `Retrieve coaching notes filtered by date range, category, and/or tags.
Returns the coach's persistent memory — observations, feedback, plan adjustments,
weekly reviews, and goal updates. Use this to recall past coaching decisions and context.`,
    inputSchema: {
      oldest: z.string().optional().describe('Start date (YYYY-MM-DD)'),
      newest: z.string().optional().describe('End date (YYYY-MM-DD)'),
      category: z.string().optional().describe('Filter by category'),
      limit: z.number().optional().describe('Max notes to return (default 20)'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ oldest, newest, category, limit }) => {
    try {
      const conditions: string[] = [];
      const params: unknown[] = [];
      let idx = 1;

      if (oldest) { conditions.push(`date >= $${idx++}`); params.push(oldest); }
      if (newest) { conditions.push(`date <= $${idx++}`); params.push(newest); }
      if (category) { conditions.push(`category = $${idx++}`); params.push(category); }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      params.push(limit ?? 20);

      const result = await pool.query(
        `SELECT * FROM notes ${where} ORDER BY date DESC, created_at DESC LIMIT $${idx}`,
        params,
      );
      return { content: [{ type: 'text' as const, text: JSON.stringify(result.rows, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
