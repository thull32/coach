import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Pool } from 'pg';

const ALLOWED_COLUMNS = new Set([
  'name', 'age', 'weight_lbs', 'height_inches',
  'primary_goal', 'goal_target_date', 'secondary_goals',
  'days_per_week', 'minutes_per_session', 'preferred_activities',
  'equipment_available', 'injuries_limitations', 'easy_pace_per_mile',
  'z2_hr_ceiling', 'lifting_experience', 'nutrition_goal',
  'calorie_target', 'protein_target_g',
]);

export function registerProfileTools(server: McpServer, pool: Pool): void {
  server.registerTool('get_coach_profile', {
    description: `Get the athlete's coaching profile — goals, preferences, constraints, and baselines.
This is separate from the intervals.icu profile (which has FTP/zones).
This profile stores: primary goal, target date, training preferences (days/week, equipment),
running baselines (easy pace, Z2 HR ceiling), lifting experience, nutrition goals.
Returns null fields that haven't been filled in yet — use update_coach_profile to set them.`,
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => {
    try {
      const result = await pool.query('SELECT * FROM athlete_profile ORDER BY id LIMIT 1');
      if (result.rows.length === 0) {
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              status: 'no_profile',
              message: 'No coaching profile yet. Use update_coach_profile to create one during onboarding.',
            }),
          }],
        };
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(result.rows[0], null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });

  server.registerTool('update_coach_profile', {
    description: `Create or update the athlete's coaching profile. Pass only the fields you want to change.
Use during onboarding to set up goals and preferences, or any time goals/constraints change.
All fields are optional — only provided fields are updated.`,
    inputSchema: {
      name: z.string().optional(),
      age: z.number().optional(),
      weight_lbs: z.number().optional(),
      height_inches: z.number().optional(),
      primary_goal: z.string().optional().describe('Main goal (e.g., "Run a sub-4:00 marathon")'),
      goal_target_date: z.string().optional().describe('Target date (YYYY-MM-DD)'),
      secondary_goals: z.array(z.string()).optional(),
      days_per_week: z.number().optional().describe('Available training days per week'),
      minutes_per_session: z.number().optional().describe('Typical session length in minutes'),
      preferred_activities: z.array(z.string()).optional().describe('e.g., ["running", "lifting"]'),
      equipment_available: z.array(z.string()).optional().describe('e.g., ["barbell", "dumbbells", "pull-up bar"]'),
      injuries_limitations: z.string().optional(),
      easy_pace_per_mile: z.string().optional().describe('Current easy pace (e.g., "9:30")'),
      z2_hr_ceiling: z.number().optional().describe('Zone 2 HR ceiling'),
      lifting_experience: z.string().optional().describe('beginner, intermediate, or advanced'),
      nutrition_goal: z.string().optional().describe('cut, bulk, maintain, or recomp'),
      calorie_target: z.number().optional(),
      protein_target_g: z.number().optional(),
    },
    annotations: { readOnlyHint: false },
  }, async (args) => {
    try {
      // Build safe column lists — only whitelisted keys
      const updates: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      for (const [key, value] of Object.entries(args)) {
        if (value !== undefined && ALLOWED_COLUMNS.has(key)) {
          updates.push(`${key} = $${idx++}`);
          values.push(Array.isArray(value) ? JSON.stringify(value) : value);
        }
      }

      if (updates.length === 0) {
        return { content: [{ type: 'text' as const, text: 'No fields provided.' }] };
      }

      updates.push(`updated_at = NOW()`);

      // Upsert: try to update the single profile row, insert if none exists
      const existing = await pool.query('SELECT id FROM athlete_profile ORDER BY id LIMIT 1');

      if (existing.rows.length > 0) {
        values.push(existing.rows[0].id);
        await pool.query(
          `UPDATE athlete_profile SET ${updates.join(', ')} WHERE id = $${idx}`,
          values,
        );
      } else {
        // Extract column names and values for INSERT from the updates
        const cols: string[] = [];
        const insertVals: unknown[] = [];
        const placeholders: string[] = [];
        let insertIdx = 1;

        for (const [key, value] of Object.entries(args)) {
          if (value !== undefined && ALLOWED_COLUMNS.has(key)) {
            cols.push(key);
            insertVals.push(Array.isArray(value) ? JSON.stringify(value) : value);
            placeholders.push(`$${insertIdx++}`);
          }
        }

        await pool.query(
          `INSERT INTO athlete_profile (${cols.join(', ')}) VALUES (${placeholders.join(', ')})`,
          insertVals,
        );
      }

      const result = await pool.query('SELECT * FROM athlete_profile ORDER BY id LIMIT 1');
      return { content: [{ type: 'text' as const, text: JSON.stringify(result.rows[0], null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
