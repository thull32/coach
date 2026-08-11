import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Pool } from 'pg';

export function registerPlanTools(server: McpServer, pool: Pool): void {
  server.registerTool('get_training_plan', {
    description: `Get the current active training plan. Returns the plan name, modality, date range,
coaching philosophy/reasoning, and structured plan data (phases, weeks, sessions).
If no active plan exists, returns a message indicating one should be created.`,
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => {
    try {
      const result = await pool.query(
        `SELECT * FROM training_plans WHERE status = 'active' ORDER BY created_at DESC LIMIT 1`,
      );
      if (result.rows.length === 0) {
        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              status: 'no_active_plan',
              message: 'No active training plan. Use update_training_plan to create one.',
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

  server.registerTool('update_training_plan', {
    description: `Create or update a training plan. If a plan_id is provided, updates that plan.
Otherwise creates a new plan (and sets any existing active plan to 'completed').
The plan_json field stores the structured plan data — use it for phases, weeks, and session targets.
The philosophy field should record WHY this plan was chosen (coaching reasoning).`,
    inputSchema: {
      plan_id: z.number().optional().describe('ID of plan to update (omit to create new)'),
      name: z.string().optional().describe('Plan name (e.g., "Marathon Build Phase 2")'),
      modality: z.string().optional().describe('running, lifting, or hybrid'),
      start_date: z.string().optional().describe('Plan start date (YYYY-MM-DD)'),
      end_date: z.string().optional().describe('Plan end date (YYYY-MM-DD)'),
      philosophy: z.string().optional().describe('Coaching reasoning for this plan'),
      plan_json: z.record(z.string(), z.unknown()).optional().describe('Structured plan data (phases, weeks, sessions)'),
      status: z.string().optional().describe('Plan status: active, completed, paused'),
    },
    annotations: { readOnlyHint: false },
  }, async ({ plan_id, name, modality, start_date, end_date, philosophy, plan_json, status }) => {
    try {
      if (plan_id) {
        // Update existing plan
        const updates: string[] = [];
        const values: unknown[] = [];
        let idx = 1;

        if (name !== undefined) { updates.push(`name = $${idx++}`); values.push(name); }
        if (modality !== undefined) { updates.push(`modality = $${idx++}`); values.push(modality); }
        if (start_date !== undefined) { updates.push(`start_date = $${idx++}`); values.push(start_date); }
        if (end_date !== undefined) { updates.push(`end_date = $${idx++}`); values.push(end_date); }
        if (philosophy !== undefined) { updates.push(`philosophy = $${idx++}`); values.push(philosophy); }
        if (plan_json !== undefined) { updates.push(`plan_json = $${idx++}`); values.push(JSON.stringify(plan_json)); }
        if (status !== undefined) { updates.push(`status = $${idx++}`); values.push(status); }

        if (updates.length === 0) {
          return { content: [{ type: 'text' as const, text: 'No fields provided.' }] };
        }

        values.push(plan_id);

        // Only one plan may be active — reactivating this one demotes any other
        const pgClient = await pool.connect();
        try {
          await pgClient.query('BEGIN');
          if (status === 'active') {
            await pgClient.query(
              `UPDATE training_plans SET status = 'completed' WHERE status = 'active' AND id <> $1`,
              [plan_id],
            );
          }
          await pgClient.query(`UPDATE training_plans SET ${updates.join(', ')} WHERE id = $${idx}`, values);
          await pgClient.query('COMMIT');
        } catch (e) {
          await pgClient.query('ROLLBACK');
          throw e;
        } finally {
          pgClient.release();
        }

        const result = await pool.query('SELECT * FROM training_plans WHERE id = $1', [plan_id]);
        return { content: [{ type: 'text' as const, text: JSON.stringify(result.rows[0], null, 2) }] };
      } else {
        // Create new plan in a transaction — mark old plan completed + insert new atomically
        const pgClient = await pool.connect();
        try {
          await pgClient.query('BEGIN');
          await pgClient.query(`UPDATE training_plans SET status = 'completed' WHERE status = 'active'`);
          const result = await pgClient.query(
            `INSERT INTO training_plans (name, modality, start_date, end_date, philosophy, plan_json, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
            [name ?? 'New Plan', modality, start_date, end_date, philosophy, plan_json ? JSON.stringify(plan_json) : null, status ?? 'active'],
          );
          await pgClient.query('COMMIT');
          return { content: [{ type: 'text' as const, text: JSON.stringify(result.rows[0], null, 2) }] };
        } catch (e) {
          await pgClient.query('ROLLBACK');
          throw e;
        } finally {
          pgClient.release();
        }
      }
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
