/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  computePredictedPct,
  fetchLatestBrentPrice,
  getMonthStartDate,
} from '@/lib/impactHistory';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Map both ISO codes (DE, IN, JP, SG, FR, US) and full country names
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

// Map sector keys/labels to normalised sensitivity and lag adjustments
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
    const body = await req.json().catch(() => ({}));
    const targetMonth: string = body?.month || getMonthStartDate(new Date());
    const overwriteExisting: boolean = Boolean(body?.overwrite ?? false);

    // 1. Fetch all users from users_profile
    const { data: users, error: usersErr } = await supabase
      .from('users_profile')
      .select('id, email, name, preference');

    if (usersErr) {
      return NextResponse.json({ error: usersErr.message }, { status: 500 });
    }

    if (!users || users.length === 0) {
      return NextResponse.json({
        success: true,
        month: targetMonth,
        total_users: 0,
        created_count: 0,
        skipped_count: 0,
      });
    }

    // 2. Fetch latest Brent price & 30d change once for the bulk run
    const origin = new URL(req.url).origin;
    const market = await fetchLatestBrentPrice(supabase, origin);

    const brentStart = Number(body?.brent_start ?? market.price);
    const brentChangeForecast30d = Number(
      body?.brent_change_forecast_30d ?? market.change30dPct
    );

    // Save daily Brent snapshot
    await supabase.from('brent_daily_prices').upsert(
      {
        recorded_date: targetMonth,
        price_usd: brentStart,
        change_30d_pct: market.change30dPct,
        change_24h_pct: market.change24hPct,
        measured_at: market.measuredAt,
        raw_changes: market.rawChanges,
      },
      { onConflict: 'brentLens_brent_crude' }
    );

    // 3. Find existing records for this month so we don't overwrite unless requested
    const { data: existingRows, error: existingErr } = await supabase
      .from('impact_history')
      .select('user_id')
      .eq('month', targetMonth);

    if (existingErr) {
      return NextResponse.json({ error: existingErr.message }, { status: 500 });
    }

    const existingUserIds = new Set(
      (existingRows ?? []).map((r: { user_id: string }) => r.user_id)
    );

    const rowsToInsert: any[] = [];
    let skippedCount = 0;

    for (const user of users) {
      if (!overwriteExisting && existingUserIds.has(user.id)) {
        skippedCount += 1;
        continue;
      }

      const pref =
        typeof user.preference === 'string'
          ? JSON.parse(user.preference || '{}')
          : user.preference || {};

      const countryCfg = resolveCountryModel(pref);
      const sectorCfg = resolveSectorModel(pref);

      const passThroughRate = countryCfg.pass_through_rate;
      const sectorSensitivityNormalised = sectorCfg.sensitivity_normalised;
      const timingPredictedDays =
        countryCfg.lag_midpoint_days + sectorCfg.lag_adjustment_days;

      const predictedPct = computePredictedPct(
        brentChangeForecast30d,
        passThroughRate,
        sectorSensitivityNormalised
      );

      rowsToInsert.push({
        user_id: user.id,
        month: targetMonth,
        status: 'in_progress',
        brent_start: brentStart,
        brent_end: null,
        brent_change_forecast_30d: brentChangeForecast30d,
        pass_through_rate: passThroughRate,
        sector_sensitivity_normalised: sectorSensitivityNormalised,
        predicted_pct: predictedPct,
        actual_pct: null,
        variance_pct: null,
        timing_predicted_days: timingPredictedDays,
        timing_actual_days: null,
        performance_label: null,
        completed_at: null,
      });
    }

    let insertedRecords: any[] = [];
    if (rowsToInsert.length > 0) {
      const query = overwriteExisting
        ? supabase
            .from('impact_history')
            .upsert(rowsToInsert, { onConflict: 'user_id,month' })
            .select()
        : supabase
            .from('impact_history')
            .upsert(rowsToInsert, {
              onConflict: 'user_id,month',
              ignoreDuplicates: true,
            })
            .select();

      const { data: upserted, error: upsertErr } = await query;
      if (upsertErr) {
        return NextResponse.json({ error: upsertErr.message }, { status: 500 });
      }
      insertedRecords = upserted ?? [];
    }

    return NextResponse.json({
      success: true,
      month: targetMonth,
      brent_start: brentStart,
      brent_change_forecast_30d: brentChangeForecast30d,
      total_users: users.length,
      created_count: insertedRecords.length,
      skipped_count: skippedCount,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Bulk creation failed' },
      { status: 500 }
    );
  }
}