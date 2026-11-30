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

// Mirror your DashboardHome country & sector configs here or import from shared config
const COUNTRY_CONFIG: Record<
  string,
  { pass_through_rate: number; lag_midpoint_days: number }
> = {
  Germany: { pass_through_rate: 0.78, lag_midpoint_days: 7 },
  DEFAULT: { pass_through_rate: 0.65, lag_midpoint_days: 7 },
};

const SECTOR_CONFIG: Record<
  string,
  { sensitivity_normalised: number; lag_adjustment_days: number }
> = {
  logistics: { sensitivity_normalised: 1.0, lag_adjustment_days: 2 },
  DEFAULT: { sensitivity_normalised: 0.8, lag_adjustment_days: 0 },
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const userId = body?.userId || body?.user_id;

    if (!userId) {
      return NextResponse.json(
        { error: 'userId is required' },
        { status: 400 }
      );
    }

    const currentMonth = getMonthStartDate(new Date());

    // Check if current month record already exists
    const { data: existing, error: existingErr } = await supabase
      .from('impact_history')
      .select('*')
      .eq('user_id', userId)
      .eq('month', currentMonth)
      .maybeSingle();

    if (existingErr) {
      return NextResponse.json({ error: existingErr.message }, { status: 500 });
    }

    if (existing) {
      return NextResponse.json({
        created: false,
        record: existing,
      });
    }

    // Fetch user settings (country, sector, optional overrides)
    const { data: userSettings, error: userErr } = await supabase
      .from('user_settings') // Replace with your actual user settings table name
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (userErr) {
      return NextResponse.json({ error: userErr.message }, { status: 500 });
    }

    const countryKey = userSettings?.country || 'Germany';
    const sectorKey = (userSettings?.sector || 'logistics').toLowerCase();

    const countryCfg =
      COUNTRY_CONFIG[countryKey] ?? COUNTRY_CONFIG.DEFAULT;
    const sectorCfg =
      SECTOR_CONFIG[sectorKey] ?? SECTOR_CONFIG.DEFAULT;

    const passThroughRate = Number(
      body?.pass_through_rate ??
        userSettings?.pass_through_rate ??
        countryCfg.pass_through_rate
    );
    const sectorSensitivityNormalised = Number(
      body?.sector_sensitivity_normalised ??
        userSettings?.sensitivity_normalised ??
        sectorCfg.sensitivity_normalised
    );
    const timingPredictedDays = Number(
      body?.timing_predicted_days ??
        countryCfg.lag_midpoint_days + sectorCfg.lag_adjustment_days
    );

    const origin = new URL(req.url).origin;
    const market = await fetchLatestBrentPrice(supabase, origin);

    const brentStart = Number(body?.brent_start ?? market.price);
    const brentChangeForecast30d = Number(
      body?.brent_change_forecast_30d ?? market.change30dPct
    );

    const predictedPct = computePredictedPct(
      brentChangeForecast30d,
      passThroughRate,
      sectorSensitivityNormalised
    );

    // Record daily price snapshot if not already present
    await supabase.from('brent_daily_prices').upsert(
      {
        recorded_date: currentMonth,
        price_usd: brentStart,
        change_30d_pct: market.change30dPct,
        change_24h_pct: market.change24hPct,
        measured_at: market.measuredAt,
        raw_changes: market.rawChanges,
      },
      { onConflict: 'recorded_date' }
    );

    const { data: inserted, error: insertErr } = await supabase
      .from('impact_history')
      .insert({
        user_id: userId,
        month: currentMonth,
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
      })
      .select()
      .single();

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    return NextResponse.json(
      { created: true, record: inserted },
      { status: 201 }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}