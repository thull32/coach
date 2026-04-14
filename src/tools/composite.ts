import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { IntervalsClient, IntervalsWellness, IntervalsActivity } from '../api-client.js';

function todayStr(): string {
  return new Date().toISOString().split('T')[0];
}

function daysAgoStr(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().split('T')[0];
}

export function registerCompositeTools(server: McpServer, client: IntervalsClient): void {
  server.registerTool('get_training_load_summary', {
    description: `Get a quick training readiness snapshot combining today's wellness with recent activity.
Returns: today's CTL (fitness), ATL (fatigue), TSB (form = CTL - ATL), resting HR, HRV, sleep,
subjective scores, plus the last 7 days of activities summarized (count, types, total load).
TSB interpretation: > +15 = very fresh/detrained, +5 to +15 = fresh, -10 to +5 = optimal,
-20 to -10 = tired, < -20 = very fatigued. This is the primary tool for daily coaching decisions.`,
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, async () => {
    try {
      const today = todayStr();
      const weekAgo = daysAgoStr(7);

      // Fetch wellness and activities in parallel
      const [wellnessData, activities] = await Promise.all([
        client.getWellnessDay(today).catch(() => null),
        client.getActivities(weekAgo, today).catch(() => [] as IntervalsActivity[]),
      ]);

      const wellness = wellnessData as IntervalsWellness | null;

      // Summarize recent activities
      const activitySummary = activities.map((a: IntervalsActivity) => ({
        date: a.start_date_local,
        type: a.type,
        name: a.name,
        duration_min: a.moving_time ? Math.round(a.moving_time / 60) : null,
        training_load: a.icu_training_load ?? a.training_load,
      }));

      const totalLoad = activitySummary.reduce((sum, a) => sum + (a.training_load ?? 0), 0);

      const summary = {
        date: today,
        readiness: wellness ? {
          ctl: wellness.ctl,
          atl: wellness.atl,
          tsb: wellness.ctl != null && wellness.atl != null ? Math.round((wellness.ctl - wellness.atl) * 10) / 10 : null,
          ramp_rate: wellness.rampRate,
          resting_hr: wellness.restingHR,
          hrv: wellness.hrv ?? wellness.rmssd,
          sleep_hours: wellness.sleepSecs ? Math.round(wellness.sleepSecs / 360) / 10 : null,
          sleep_score: wellness.sleepScore,
          readiness: wellness.readiness,
          soreness: wellness.soreness,
          fatigue: wellness.fatigue,
          stress: wellness.stress,
          mood: wellness.mood,
          motivation: wellness.motivation,
          weight: wellness.bodyWeight ?? wellness.weight,
        } : { error: 'No wellness data for today' },
        last_7_days: {
          activity_count: activitySummary.length,
          total_training_load: Math.round(totalLoad),
          activities: activitySummary,
        },
      };

      return { content: [{ type: 'text' as const, text: JSON.stringify(summary, null, 2) }] };
    } catch (error) {
      return {
        content: [{ type: 'text' as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
        isError: true,
      };
    }
  });
}
