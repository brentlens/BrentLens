/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  computeActualPct,
  computeFinalLabel,
  computePredictedPct,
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

function normalizeMonthFirstDay(input: string): string {
  // Supports '2026-10-01', '2026-10-31', or '2026-10'
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    return `${trimmed}-01`;
  }
  const match = trimmed.match(/^(\d{4}-\d{2})-\d{2}$/);
  if (match) {
    return `${match[1]}-01`;
  }
  throw new Error('Invalid month format. Use YYYY-MM-01 or YYYY-MM.');
}

function getMonthEndDate(monthFirstDay: string): string {
  const [y, m] = monthFirstDay.split('-').map(Number);
  // Day 0 of next month in UTC gives the last calendar day of month m
  const lastDay = new Date(Date.UTC(y, m, 0));
  const yyyy = lastDay.getUTCFullYear();
  const mm = String(lastDay.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(lastDay.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function resolveCountryModel(pref: any) {
  const rawCode = String(pref?.country?.value || '').trim().toUpperCase();
  const rawLabel = String(pref?.country?.label || '').trim().toUpperCase();
  return (
    COUNTRY_MODEL[rawCode] ||
    COUNTRY_MODEL[rawLabel] ||
    COUNTRY_MODEL.DEFAULT
  );
}

function resolveSectorModel(pref: any) {
  const rawVal = String(pref?.industry?.value || '').trim().toLowerCase();
  const rawLabel = String(pref?.industry?.label || '').trim().toLowerCase();
  return (
    SECTOR_MODEL[rawVal] ||
    SECTOR_MODEL[rawLabel] ||
    SECTOR_MODEL.DEFAULT
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (!body?.month) {
      return NextResponse.json(
        { error: 'month is required (e.g., "2026-10-01")' },
        { status: 400 }
      );
    }

    const brentStart = Number(body?.brent_start);
    const brentEnd = Number(body?.brent_end);

    if (
      Number.isNaN(brentStart) ||
      brentStart <= 0 ||
      Number.isNaN(brentEnd) ||
      brentEnd <= 0
    ) {
      return NextResponse.json(
        { error: 'Valid positive brent_start and brent_end prices are required' },
        { status: 400 }
      );
    }

    const monthDate = normalizeMonthFirstDay(body.month);
    const monthEndDate = getMonthEndDate(monthDate);
    const targetUserId: string | undefined = body?.userId || body?.user_id;

    // Default forecast change to actual monthly % move if not explicitly provided
    const actualMovePct = round2(((brentEnd - brentStart) / brentStart) * 100);
    const brentChangeForecast30d =
      body?.brent_change_forecast_30d !== undefined &&
      body?.brent_change_forecast_30d !== null
        ? Number(body.brent_change_forecast_30d)
        : actualMovePct;

    // Record start & end prices in brent_daily_prices for reference
    await supabase.from('brent_daily_prices').upsert(
      [
        {
          recorded_date: monthDate,
          price_usd: brentStart,
          change_30d_pct: brentChangeForecast30d,
        },
        {
          recorded_date: monthEndDate,
          price_usd: brentEnd,
          change_30d_pct: actualMovePct,
        },
      ],
      { onConflict: 'recorded_date' }
    );

    // Fetch target user(s) from users_profile
    let query = supabase
      .from('users_profile')
      .select('id, email, name, preference');

    if (targetUserId) {
      query = query.eq('id', targetUserId);
    }

    const { data: users, error: usersErr } = await query;

    if (usersErr) {
      return NextResponse.json({ error: usersErr.message }, { status: 500 });
    }

    if (!users || users.length === 0) {
      return NextResponse.json(
        { error: 'No matching users found in users_profile' },
        { status: 404 }
      );
    }

    const nowIso = new Date().toISOString();
    const recordsToUpsert: any[] = [];

    for (const user of users) {
      const pref =
        typeof user.preference === 'string'
          ? JSON.parse(user.preference || '{}')
          : user.preference || {};

      const countryCfg = resolveCountryModel(pref);
      const sectorCfg = resolveSectorModel(pref);

      const passThroughRate =
        body?.pass_through_rate !== undefined
          ? Number(body.pass_through_rate)
          : countryCfg.pass_through_rate;

      const sectorSensitivityNormalised =
        body?.sector_sensitivity_normalised !== undefined
          ? Number(body.sector_sensitivity_normalised)
          : sectorCfg.sensitivity_normalised;

      const timingPredictedDays =
        body?.timing_predicted_days !== undefined
          ? Number(body.timing_predicted_days)
          : countryCfg.lag_midpoint_days + sectorCfg.lag_adjustment_days;

      const timingActualDays =
        body?.timing_actual_days !== undefined
          ? Number(body.timing_actual_days)
          : timingPredictedDays;

      const predictedPct = computePredictedPct(
        brentChangeForecast30d,
        passThroughRate,
        sectorSensitivityNormalised
      );

      const { actualPct } = computeActualPct(
        brentStart,
        brentEnd,
        passThroughRate,
        sectorSensitivityNormalised
      );

      const variancePct = round2(actualPct - predictedPct);
      const performanceLabel = computeFinalLabel(
        variancePct,
        predictedPct,
        timingPredictedDays,
        timingActualDays
      );

      recordsToUpsert.push({
        user_id: user.id,
        month: monthDate,
        status: 'complete',
        brent_start: round2(brentStart),
        brent_end: round2(brentEnd),
        brent_change_forecast_30d: round2(brentChangeForecast30d),
        pass_through_rate: passThroughRate,
        sector_sensitivity_normalised: sectorSensitivityNormalised,
        predicted_pct: predictedPct,
        actual_pct: actualPct,
        variance_pct: variancePct,
        timing_predicted_days: timingPredictedDays,
        timing_actual_days: timingActualDays,
        performance_label: performanceLabel,
        completed_at: nowIso,
        updated_at: nowIso,
      });
    }

    const { data: savedRows, error: upsertErr } = await supabase
      .from('impact_history')
      .upsert(recordsToUpsert, { onConflict: 'user_id,month' })
      .select();

    if (upsertErr) {
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      month: monthDate,
      brent_start: brentStart,
      brent_end: brentEnd,
      brent_actual_change_pct: actualMovePct,
      processed_users: savedRows?.length ?? 0,
      records: savedRows,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Backfill failed' },
      { status: 500 }
    );
  }
}