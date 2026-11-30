/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  computeActualPct,
  computeFinalLabel,
  fetchLatestBrentPrice,
  getMonthStartDate,
  ImpactHistoryRow,
  round2,
} from '@/lib/impactHistory';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  const authHeader = req.headers.get('authorization');
  const querySecret = new URL(req.url).searchParams.get('secret');
  return authHeader === `Bearer ${secret}` || querySecret === secret;
}

function getLastDayOfMonthDate(monthFirstDay: string): string {
  const [y, m] = monthFirstDay.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0));
  const yyyy = lastDay.getUTCFullYear();
  const mm = String(lastDay.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(lastDay.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

async function handleMonthEnd(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const targetMonth: string = body?.month || getMonthStartDate(new Date());
    const lastDayDate = getLastDayOfMonthDate(targetMonth);

    const market = await fetchLatestBrentPrice(supabase);
    const brentEnd = round2(Number(body?.brent_end ?? market.price));
    const nowIso = new Date().toISOString();

    await supabase.from('brent_daily_prices').upsert(
      {
        recorded_date: lastDayDate,
        price_usd: brentEnd,
        change_30d_pct: market.change30dPct,
        change_24h_pct: market.change24hPct,
        measured_at: market.measuredAt,
        raw_changes: market.rawChanges,
      },
      { onConflict: 'recorded_date' }
    );

    const { data: rows, error: fetchErr } = await supabase
      .from('impact_history')
      .select('*')
      .eq('month', targetMonth);

    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }

    if (!rows || rows.length === 0) {
      return NextResponse.json({
        success: true,
        job: 'month_end',
        month: targetMonth,
        brent_end: brentEnd,
        settled_count: 0,
      });
    }

    const updatedRows = (rows as ImpactHistoryRow[]).map((row) => {
      const timingActualDays =
        body?.timing_actual_days !== undefined && body?.timing_actual_days !== null
          ? Number(body.timing_actual_days)
          : row.timing_actual_days ?? row.timing_predicted_days;

      const { actualPct } = computeActualPct(
        Number(row.brent_start),
        brentEnd,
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

      return {
        ...row,
        status: 'complete',
        brent_end: brentEnd,
        actual_pct: actualPct,
        variance_pct: variancePct,
        timing_actual_days: timingActualDays,
        performance_label: performanceLabel,
        completed_at: row.completed_at ?? nowIso,
        updated_at: nowIso,
      };
    });

    const { error: upsertErr } = await supabase
      .from('impact_history')
      .upsert(updatedRows, { onConflict: 'id' });

    if (upsertErr) {
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      job: 'month_end',
      month: targetMonth,
      month_end_date: lastDayDate,
      brent_end: brentEnd,
      settled_count: updatedRows.length,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Month end cron failed' },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleMonthEnd(req);
}

export async function POST(req: NextRequest) {
  return handleMonthEnd(req);
}