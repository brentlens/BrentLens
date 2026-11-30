/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  computePredictedPct,
  fetchLatestBrentPrice,
  getMonthStartDate,
  round2,
} from '@/lib/impactHistory';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const COUNTRY_MODEL: Record<
  string,
  { pass_through_rate: number; lag_midpoint_days: number }
> = {
  DE: { pass_through_rate: 0.78, lag_midpoint_days: 7 },
  GERMANY: { pass_through_rate: 0.78, lag_midpoint_days: 7 },
  IN: { pass_through_rate: 0.82, lag_midpoint_days: 6 },
  INDIA: { pass_through_rate: 0.82, lag_midpoint_days: 6 },
  US: { pass_through_rate: 0.72, lag_midpoint_days: 5 },
  USA: { pass_through_rate: 0.72, lag_midpoint_days: 5 },
  SG: { pass_through_rate: 0.85, lag_midpoint_days: 5 },
  SINGAPORE: { pass_through_rate: 0.85, lag_midpoint_days: 5 },
  JP: { pass_through_rate: 0.74, lag_midpoint_days: 7 },
  JAPAN: { pass_through_rate: 0.74, lag_midpoint_days: 7 },
  FR: { pass_through_rate: 0.76, lag_midpoint_days: 7 },
  FRANCE: { pass_through_rate: 0.76, lag_midpoint_days: 7 },
  DEFAULT: { pass_through_rate: 0.65, lag_midpoint_days: 7 },
};

const SECTOR_MODEL: Record<
  string,
  { sensitivity_normalised: number; lag_adjustment_days: number }
> = {
  logistics: { sensitivity_normalised: 1.0, lag_adjustment_days: 2 },
  aviation: { sensitivity_normalised: 0.95, lag_adjustment_days: 1 },
  maritime: { sensitivity_normalised: 0.92, lag_adjustment_days: 3 },
  manufacturing: { sensitivity_normalised: 0.85, lag_adjustment_days: 2 },
  construction: { sensitivity_normalised: 0.8, lag_adjustment_days: 2 },
  agribusiness: { sensitivity_normalised: 0.78, lag_adjustment_days: 3 },
  DEFAULT: { sensitivity_normalised: 0.8, lag_adjustment_days: 0 },
};

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  const authHeader = req.headers.get('authorization');
  const querySecret = new URL(req.url).searchParams.get('secret');
  return authHeader === `Bearer ${secret}` || querySecret === secret;
}

function resolveCountryModel(pref: any) {
  const rawCode = String(pref?.country?.value || '').trim().toUpperCase();
  const rawLabel = String(pref?.country?.label || '').trim().toUpperCase();
  return COUNTRY_MODEL[rawCode] || COUNTRY_MODEL[rawLabel] || COUNTRY_MODEL.DEFAULT;
}

function resolveSectorModel(pref: any) {
  const rawVal = String(pref?.industry?.value || '').trim().toLowerCase();
  const rawLabel = String(pref?.industry?.label || '').trim().toLowerCase();
  return SECTOR_MODEL[rawVal] || SECTOR_MODEL[rawLabel] || SECTOR_MODEL.DEFAULT;
}

async function handleMonthStart(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const monthDate: string = body?.month || getMonthStartDate(new Date());
    const overwrite: boolean = Boolean(body?.overwrite ?? false);

    const { data: users, error: usersErr } = await supabase
      .from('users_profile')
      .select('id, preference');

    if (usersErr) {
      return NextResponse.json({ error: usersErr.message }, { status: 500 });
    }

    if (!users || users.length === 0) {
      return NextResponse.json({
        success: true,
        job: 'month_start',
        month: monthDate,
        total_users: 0,
        upserted_count: 0,
      });
    }

    const market = await fetchLatestBrentPrice(supabase);
    const brentStart = round2(Number(body?.brent_start ?? market.price));
    const brentChangeForecast30d = round2(
      Number(body?.brent_change_forecast_30d ?? market.change30dPct)
    );

    await supabase.from('brent_daily_prices').upsert(
      {
        recorded_date: monthDate,
        price_usd: brentStart,
        change_30d_pct: brentChangeForecast30d,
        change_24h_pct: market.change24hPct,
        measured_at: market.measuredAt,
        raw_changes: market.rawChanges,
      },
      { onConflict: 'recorded_date' }
    );

    const rows = users.map((user) => {
      const pref =
        typeof user.preference === 'string'
          ? JSON.parse(user.preference || '{}')
          : user.preference || {};

      const countryCfg = resolveCountryModel(pref);
      const sectorCfg = resolveSectorModel(pref);
      const timingPredictedDays =
        countryCfg.lag_midpoint_days + sectorCfg.lag_adjustment_days;

      const predictedPct = computePredictedPct(
        brentChangeForecast30d,
        countryCfg.pass_through_rate,
        sectorCfg.sensitivity_normalised
      );

      return {
        user_id: user.id,
        month: monthDate,
        status: 'in_progress',
        brent_start: brentStart,
        brent_end: null,
        brent_change_forecast_30d: brentChangeForecast30d,
        pass_through_rate: countryCfg.pass_through_rate,
        sector_sensitivity_normalised: sectorCfg.sensitivity_normalised,
        predicted_pct: predictedPct,
        actual_pct: null,
        variance_pct: null,
        timing_predicted_days: timingPredictedDays,
        timing_actual_days: null,
        performance_label: null,
        completed_at: null,
        updated_at: new Date().toISOString(),
      };
    });

    const { data: saved, error: saveErr } = await supabase
      .from('impact_history')
      .upsert(rows, {
        onConflict: 'user_id,month',
        ignoreDuplicates: !overwrite,
      })
      .select();

    if (saveErr) {
      return NextResponse.json({ error: saveErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      job: 'month_start',
      month: monthDate,
      brent_start: brentStart,
      brent_change_forecast_30d: brentChangeForecast30d,
      total_users: users.length,
      upserted_count: saved?.length ?? 0,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Month start cron failed' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleMonthStart(req);
}

export async function POST(req: NextRequest) {
  return handleMonthStart(req);
}