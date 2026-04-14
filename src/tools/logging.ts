import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Pool } from 'pg';

const setSchema = z.object({
  reps: z.number().optional().describe('Number of reps'),
  weight: z.number().optional().describe('Weight in lbs'),
  rpe: z.number().optional().describe('Rate of perceived exertion (1-10)'),
  set_type: z.string().optional().describe('Set type: warmup, working, dropset, amrap, failure (default: working)'),
  notes: z.string().optional(),
});

const exerciseSchema = z.object({
  name: z.string().describe('Exercise name (e.g., "Back Squat", "Bench Press")'),
  sets: z.array(setSchema).describe('Array of sets for this exercise'),
  notes: z.string().optional(),
});

export function registerLoggingTools(server: McpServer, pool: Pool): void {
  server.registerTool('log_workout', {
    description: `Log a structured workout with exercises, sets, reps, and weights.
This is the primary tool for recording lifting sessions and detailed workout data
that Garmin/intervals.icu can't capture. Each workout can optionally link to an
intervals.icu activity_id for cross-referencing with HR/load data.`,
    inputSchema: {
      date: z.string().describe('Workout date (YYYY-MM-DD)'),
      type: z.string().describe('Workout type: lifting, running, cross_training, etc.'),
      name: z.string().optional().describe('Workout name (e.g., "Upper Body A", "Squat Day")'),
      exercises: z.array(exerciseSchema).describe('Exercises performed with sets'),
      notes: z.string().optional().describe('Overall session notes'),
      rpe: z.number().optional().describe('Overall session RPE (1-10)'),
      duration_minutes: z.number().optional().describe('Session duration in minutes'),
      activity_id: z.string().optional().describe('intervals.icu activity ID to link'),
    },
    annotations: { readOnlyHint: false },
  }, async ({ date, type, name, exercises, notes, rpe, duration_minutes, activity_id }) => {
    const pgClient = await pool.connect();
    try {
      await pgClient.query('BEGIN');

      const sessionResult = await pgClient.query(
        `INSERT INTO workout_sessions (date, type, name, notes, rpe, duration_minutes, activity_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [date, type, name, notes, rpe, duration_minutes, activity_id],
      );
      const sessionId = sessionResult.rows[0].id;

      for (let i = 0; i < exercises.length; i++) {
        const ex = exercises[i];
        const exResult = await pgClient.query(
          `INSERT INTO exercises (session_id, exercise_name, exercise_order, notes)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [sessionId, ex.name, i + 1, ex.notes],
        );
        const exerciseId = exResult.rows[0].id;

        for (let j = 0; j < ex.sets.length; j++) {
          const s = ex.sets[j];
          await pgClient.query(
            `INSERT INTO sets (exercise_id, set_number, reps, weight, rpe, set_type, notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [exerciseId, j + 1, s.reps, s.weight, s.rpe, s.set_type ?? 'working', s.notes],
          );
        }
      }

      await pgClient.query('COMMIT');
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({ status: 'logged', session_id: sessionId, date, type, exercise_count: exercises.length }),
        }],
      };
    } catch (error) {
      await pgClient.query('ROLLBACK');
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    } finally {
      pgClient.release();
    }
  });

  server.registerTool('get_workout_history', {
    description: `Query past logged workouts. Filter by exercise name to see all sessions containing
that exercise, or by date range. Returns session info with exercises and sets.
Use this to review training history, check recent volumes, and inform programming decisions.`,
    inputSchema: {
      exercise_name: z.string().optional().describe('Filter by exercise name (partial match)'),
      oldest: z.string().optional().describe('Start date (YYYY-MM-DD)'),
      newest: z.string().optional().describe('End date (YYYY-MM-DD)'),
      limit: z.number().optional().describe('Max sessions to return (default 10)'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ exercise_name, oldest, newest, limit }) => {
    try {
      const maxResults = limit ?? 10;
      let query: string;
      let params: unknown[];

      if (exercise_name) {
        query = `
          SELECT ws.*, json_agg(
            json_build_object(
              'exercise', e.exercise_name, 'order', e.exercise_order, 'notes', e.notes,
              'sets', (SELECT json_agg(json_build_object(
                'set_number', s.set_number, 'reps', s.reps, 'weight', s.weight,
                'rpe', s.rpe, 'set_type', s.set_type
              ) ORDER BY s.set_number) FROM sets s WHERE s.exercise_id = e.id)
            ) ORDER BY e.exercise_order
          ) AS exercises
          FROM workout_sessions ws
          JOIN exercises e ON e.session_id = ws.id
          WHERE e.exercise_name ILIKE $1
          ${oldest ? 'AND ws.date >= $2' : ''}
          ${newest ? `AND ws.date <= $${oldest ? 3 : 2}` : ''}
          GROUP BY ws.id ORDER BY ws.date DESC LIMIT $${[oldest, newest].filter(Boolean).length + 2}`;
        params = [`%${exercise_name}%`];
        if (oldest) params.push(oldest);
        if (newest) params.push(newest);
        params.push(maxResults);
      } else {
        query = `
          SELECT ws.*, json_agg(
            json_build_object(
              'exercise', e.exercise_name, 'order', e.exercise_order,
              'sets', (SELECT json_agg(json_build_object(
                'set_number', s.set_number, 'reps', s.reps, 'weight', s.weight,
                'rpe', s.rpe, 'set_type', s.set_type
              ) ORDER BY s.set_number) FROM sets s WHERE s.exercise_id = e.id)
            ) ORDER BY e.exercise_order
          ) FILTER (WHERE e.id IS NOT NULL) AS exercises
          FROM workout_sessions ws
          LEFT JOIN exercises e ON e.session_id = ws.id
          WHERE 1=1
          ${oldest ? 'AND ws.date >= $1' : ''}
          ${newest ? `AND ws.date <= $${oldest ? 2 : 1}` : ''}
          GROUP BY ws.id ORDER BY ws.date DESC LIMIT $${[oldest, newest].filter(Boolean).length + 1}`;
        params = [];
        if (oldest) params.push(oldest);
        if (newest) params.push(newest);
        params.push(maxResults);
      }

      const result = await pool.query(query, params);
      return { content: [{ type: 'text' as const, text: JSON.stringify(result.rows, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });

  server.registerTool('get_exercise_progression', {
    description: `Show progression for a specific exercise over time.
Returns each session containing that exercise with date, sets, reps, weight, and RPE.
Use this to track progressive overload, identify plateaus, and plan next steps.`,
    inputSchema: {
      exercise_name: z.string().describe('Exercise name (exact or partial match)'),
      limit: z.number().optional().describe('Max sessions to show (default 20)'),
    },
    annotations: { readOnlyHint: true },
  }, async ({ exercise_name, limit }) => {
    try {
      const result = await pool.query(
        `SELECT ws.date, ws.name AS session_name, ws.rpe AS session_rpe,
                e.exercise_name,
                json_agg(json_build_object(
                  'set_number', s.set_number, 'reps', s.reps, 'weight', s.weight,
                  'rpe', s.rpe, 'set_type', s.set_type
                ) ORDER BY s.set_number) AS sets
         FROM workout_sessions ws
         JOIN exercises e ON e.session_id = ws.id
         JOIN sets s ON s.exercise_id = e.id
         WHERE e.exercise_name ILIKE $1
         GROUP BY ws.id, ws.date, ws.name, ws.rpe, e.exercise_name, e.id
         ORDER BY ws.date DESC
         LIMIT $2`,
        [`%${exercise_name}%`, limit ?? 20],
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
