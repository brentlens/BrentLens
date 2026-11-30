/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  computeActualPct,
  computeFinalLabel,
  fetchLatestBrentPrice,
  ImpactHistoryRow,
  round2,
} from '@/lib/impactHistory';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const userId = body?.userId || body?.user_id;
    const month = body?.month; // Expected 'YYYY-MM-01'
    const reason =
      body?.reason || 'Month settlement / retroactive price recalculation';

    if (!userId || !month) {
      return NextResponse.json(
        { error: 'userId and month (YYYY-MM-01) are required' },
        { status: 400 }
      );
    }

    const { data: existing, error: fetchErr } = await supabase
      .from('impact_history')
      .select('*')
      .eq('user_id', userId)
      .eq('month', month)
      .maybeSingle();

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json(
        { error: 'No impact_history record found for this user and month' },
        { status: 404 }
      );
    }

    const row = existing as ImpactHistoryRow;

    // Resolve brent_end: explicit body param -> brent_daily_prices for month end -> latest oilprice API
    let brentEnd =
      body?.brent_end !== undefined && body?.brent_end !== null
        ? Number(body.brent_end)
        : row.brent_end;

    if (!brentEnd || Number.isNaN(brentEnd)) {
      const origin = new URL(req.url).origin;
      const market = await fetchLatestBrentPrice(supabase, origin);
      brentEnd = market.price;
    }

    const timingActualDays =
      body?.timing_actual_days !== undefined && body?.timing_actual_days !== null
        ? Number(body.timing_actual_days)
        : row.timing_actual_days ?? row.timing_predicted_days;

    const { actualPct } = computeActualPct(
      Number(row.brent_start),
      Number(brentEnd),
      Number(row.pass_through_rate),
      Number(row.sector_sensitivity_normalised)
    );

    const variancePct = round2(actualPct - Number(row.predicted_pct));
    const performanceLabel = computeFinalLabel(
      variancePct,
      Number(row.predicted_pct),
      Number(row.timing_predicted_days),
      timingActualDays
    );

    const nowIso = new Date().toISOString();

    const oldValues = {
      status: row.status,
      brent_end: row.brent_end,
      actual_pct: row.actual_pct,
      variance_pct: row.variance_pct,
      timing_actual_days: row.timing_actual_days,
      performance_label: row.performance_label,
    };

    const newValues = {
      status: 'complete' as const,
      brent_end: round2(Number(brentEnd)),
      actual_pct: actualPct,
      variance_pct: variancePct,
      timing_actual_days: timingActualDays,
      performance_label: performanceLabel,
    };

    const { data: updated, error: updateErr } = await supabase
      .from('impact_history')
      .update({
        ...newValues,
        completed_at: row.completed_at ?? nowIso,
        updated_at: nowIso,
      })
      .eq('id', row.id)
      .select()
      .single();

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    await supabase.from('impact_history_audit_log').insert({
      impact_history_id: row.id,
      user_id: userId,
      month,
      reason,
      old_values: oldValues,
      new_values: newValues,
    });

    return NextResponse.json({
      recalculated: true,
      record: updated,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}