// intervals.icu API Client
// Adapted from github.com/thull32/Claude-Coach
// Docs: https://intervals.icu/api/v1/docs

const BASE_URL = 'https://intervals.icu/api/v1';

// ─── Interfaces ───────────────────────────────────────────────

export interface IntervalsActivity {
  id: string;
  start_date_local: string;
  type: string;
  name?: string;
  description?: string;
  moving_time: number;
  elapsed_time: number;
  distance: number; // meters
  average_speed?: number; // m/s
  average_heartrate?: number;
  max_heartrate?: number;
  average_cadence?: number;
  calories?: number;
  total_elevation_gain?: number;
  training_load?: number;
  intensity?: number;
  icu_training_load?: number;
  icu_intensity?: number;
  icu_efficiency_factor?: number;
  icu_ftp?: number;
  icu_recording_time?: number;
  average_stride?: number;
  icu_average_watts?: number;
  icu_variability_index?: number;
  pace_zone_times?: number[];
  hr_zone_times?: number[];
  icu_hr_zone_times?: number[];
  icu_hr_zones?: number[];
  gap?: number; // grade adjusted pace (m/s)
  icu_rpe?: number;
  feel?: number;
  source?: string;
  device_name?: string;
  icu_ctl?: number;
  icu_atl?: number;
  hr_load?: number;
  trimp?: number;
  icu_warmup_time?: number;
  icu_cooldown_time?: number;
  lthr?: number;
  athlete_max_hr?: number;
  average_temp?: number;
  icu_weight?: number;
  polarization_index?: number;
  interval_summary?: string[] | string;
  average_running_watts?: number;
  normalized_pace?: number;
  decoupling?: number;
  start_latlng?: [number, number];
  end_latlng?: [number, number];
  [key: string]: unknown;
}

export interface IntervalsWellness {
  id: string;
  ctl: number;
  atl: number;
  rampRate?: number;
  ctlLoad?: number;
  atlLoad?: number;
  sportInfo?: Record<string, unknown>;
  atl_run?: number;
  ctl_run?: number;
  atl_ride?: number;
  ctl_ride?: number;
  ctl_swim?: number;
  atl_swim?: number;
  ctl_weight_training?: number;
  atl_weight_training?: number;
  restingHR?: number;
  hrv?: number;
  hrvSDNN?: number;
  sdnn?: number;
  rmssd?: number;
  lnRmssd?: number;
  lfHrv?: number;
  hfHrv?: number;
  hrv4training?: number;
  baevskySI?: number;
  weight?: number;
  bodyWeight?: number;
  bodyFat?: number;
  spO2?: number;
  spO2Low?: number;
  bloodGlucose?: number;
  lactate?: number;
  sleepSecs?: number;
  sleepScore?: number;
  sleepQuality?: number;
  avgSleepingHR?: number;
  sleepTime?: string;
  awakeTime?: string;
  soreness?: number;
  fatigue?: number;
  stress?: number;
  mood?: number;
  motivation?: number;
  injury?: string;
  steps?: number;
  menstrualPhase?: string;
  menstrualPhasePredicted?: string;
  readiness?: number;
  kcalConsumed?: number;
  vo2max?: number;
  comments?: string;
  updated?: string;
  [key: string]: unknown;
}

export interface IntervalsAthlete {
  id: string;
  name?: string;
  email?: string;
  bio?: string;
  city?: string;
  country?: string;
  sex?: string;
  birthday?: string;
  weight?: number;
  sportSettings?: Array<{
    types: string[];
    ftp?: number;
    lthr?: number;
    max_hr?: number;
    resting_hr?: number;
    threshold_pace?: number;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
}

// ─── Utilities ────────────────────────────────────────────────

export function secondsToMinutesPerMile(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${minutes}:${secs.toString().padStart(2, '0')}`;
}

export function metersToMiles(meters: number): number {
  return meters / 1609.344;
}

export function metersPerSecondToPaceSeconds(mps: number): number {
  if (mps <= 0) return 0;
  return Math.round(1609.344 / mps);
}

// ─── Client ───────────────────────────────────────────────────

export class IntervalsClient {
  private athleteId: string;
  private authHeader: string;

  constructor(apiKey: string, athleteId: string) {
    this.athleteId = athleteId;
    this.authHeader = 'Basic ' + Buffer.from(`API_KEY:${apiKey}`).toString('base64');
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${BASE_URL}${endpoint}`;
    const response = await fetch(url, {
      ...options,
      signal: options.signal ?? AbortSignal.timeout(30_000),
      headers: {
        'Authorization': this.authHeader,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(`intervals.icu API error (${response.status}): ${body}`);
    }

    return response.json() as Promise<T>;
  }

  // ─── Athlete ──────────────────────────────────────────────

  async getAthlete(): Promise<IntervalsAthlete> {
    return this.request<IntervalsAthlete>(`/athlete/${this.athleteId}`);
  }

  // ─── Wellness ─────────────────────────────────────────────

  async getWellness(oldest: string, newest: string): Promise<IntervalsWellness[]> {
    const params = new URLSearchParams({ oldest, newest });
    return this.request<IntervalsWellness[]>(`/athlete/${this.athleteId}/wellness?${params}`);
  }

  async getWellnessDay(date: string): Promise<IntervalsWellness> {
    return this.request<IntervalsWellness>(`/athlete/${this.athleteId}/wellness/${date}`);
  }

  // ─── Activities ───────────────────────────────────────────

  async getActivities(oldest: string, newest: string): Promise<IntervalsActivity[]> {
    const params = new URLSearchParams({ oldest, newest });
    return this.request<IntervalsActivity[]>(`/athlete/${this.athleteId}/activities?${params}`);
  }

  async getActivity(activityId: string): Promise<IntervalsActivity> {
    return this.request<IntervalsActivity>(`/activity/${activityId}`);
  }

  async getActivityIntervals(activityId: string): Promise<unknown> {
    return this.request(`/activity/${activityId}/intervals`);
  }

  async getActivityStreams(activityId: string, types: string[] = ['watts', 'heartrate']): Promise<unknown> {
    const params = new URLSearchParams({ types: types.join(',') });
    return this.request(`/activity/${activityId}/streams?${params}`);
  }

  // ─── Activity Messages (Notes) ────────────────────────────

  async getActivityMessages(activityId: string): Promise<unknown[]> {
    return this.request<unknown[]>(`/activity/${activityId}/messages`);
  }

  async addActivityMessage(activityId: string, content: string): Promise<unknown> {
    return this.request(`/activity/${activityId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
  }

  // ─── Events (Calendar) ───────────────────────────────────

  async getEvents(oldest: string, newest: string): Promise<unknown[]> {
    const params = new URLSearchParams({ oldest, newest });
    return this.request<unknown[]>(`/athlete/${this.athleteId}/events?${params}`);
  }

  async createEvent(eventData: Record<string, unknown>): Promise<unknown> {
    return this.request(`/athlete/${this.athleteId}/events`, {
      method: 'POST',
      body: JSON.stringify(eventData),
    });
  }

  // ─── Power / Pace Curves ─────────────────────────────────

  async getPowerCurves(oldest: string, newest: string): Promise<unknown> {
    const params = new URLSearchParams({ oldest, newest });
    return this.request(`/athlete/${this.athleteId}/power-curves?${params}`);
  }

  async getPaceCurves(oldest: string, newest: string): Promise<unknown> {
    const params = new URLSearchParams({ oldest, newest });
    return this.request(`/athlete/${this.athleteId}/pace-curves?${params}`);
  }
}
