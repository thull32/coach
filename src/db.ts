import type { Pool } from 'pg';

export async function initSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS athlete_profile (
      id SERIAL PRIMARY KEY,
      name TEXT,
      age INTEGER,
      weight_lbs NUMERIC,
      height_inches NUMERIC,
      primary_goal TEXT,
      goal_target_date DATE,
      secondary_goals JSONB,
      days_per_week INTEGER,
      minutes_per_session INTEGER,
      preferred_activities JSONB,
      equipment_available JSONB,
      injuries_limitations TEXT,
      easy_pace_per_mile TEXT,
      z2_hr_ceiling INTEGER,
      lifting_experience TEXT,
      nutrition_goal TEXT,
      calorie_target INTEGER,
      protein_target_g INTEGER,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS training_plans (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      modality TEXT,
      start_date DATE,
      end_date DATE,
      philosophy TEXT,
      plan_json JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS workout_sessions (
      id SERIAL PRIMARY KEY,
      date DATE NOT NULL,
      activity_id TEXT,
      type TEXT NOT NULL,
      name TEXT,
      notes TEXT,
      rpe INTEGER,
      duration_minutes INTEGER,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS exercises (
      id SERIAL PRIMARY KEY,
      session_id INTEGER REFERENCES workout_sessions(id) ON DELETE CASCADE,
      exercise_name TEXT NOT NULL,
      exercise_order INTEGER,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS sets (
      id SERIAL PRIMARY KEY,
      exercise_id INTEGER REFERENCES exercises(id) ON DELETE CASCADE,
      set_number INTEGER NOT NULL,
      reps INTEGER,
      weight NUMERIC,
      rpe NUMERIC,
      set_type TEXT DEFAULT 'working',
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS notes (
      id SERIAL PRIMARY KEY,
      date DATE NOT NULL,
      category TEXT NOT NULL,
      content TEXT NOT NULL,
      activity_id TEXT,
      tags JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
}
