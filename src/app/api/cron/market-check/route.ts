import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { calculateBrentMetrics, calculate12mVolatility } from '@/lib/math';

const INTRADAY_THRESHOLD = 0.02; // 2% threshold per BrentLens caching rule
const SUPPORTED_CURRENCIES = ['EUR', 'INR', 'GBP', 'JPY', 'CAD', 'AUD', 'SGD'];

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

interface OilHistoryEntry {
  price: number | string;
  created_at?: string;
  date?: string;
}

async function fetchBrentHistory(brentCurrent: number): Promise<{
  dailyCloses: number[];
  volatility12mAvgPct: number;
}> {
  // Try past_year first; fall back to past_month if plan restricts 1y history
  let historyRes = await fetch(
    'https://api.oilpriceapi.com/v1/prices/past_year?by_code=BRENT_CRUDE_USD',
    {
      headers: {
        Authorization: `Token ${process.env.BRENT_API_AUTH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      cache: 'no-store',
    }
  );

  if (!historyRes.ok) {
    historyRes = await fetch(
      'https://api.oilpriceapi.com/v1/prices/past_month?by_code=BRENT_CRUDE_USD',
      {
        headers: {
          Authorization: `Token ${process.env.BRENT_API_AUTH_TOKEN}`,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
      }
    );
  }

  if (!historyRes.ok) {
    const errText = await historyRes.text();
    throw new Error(`Oil history endpoint failed (${historyRes.status}): ${errText}`);
  }

  const historyPayload = await historyRes.json();
  const rawPrices: OilHistoryEntry[] = Array.isArray(historyPayload?.data?.prices)
    ? historyPayload.data.prices
    : Array.isArray(historyPayload?.data)
      ? historyPayload.data
      : [];

  const dailyCloseMap = new Map<string, number>();
  const sortedEntries = [...rawPrices].sort((a, b) => {
    const tA = new Date(a.created_at ?? a.date ?? 0).getTime();
    const tB = new Date(b.created_at ?? b.date ?? 0).getTime();
    return tA - tB;
  });

  for (const entry of sortedEntries) {
    const rawDate = entry.created_at ?? entry.date;
    const price = Number(entry.price);
    if (!rawDate || Number.isNaN(price) || price <= 0) continue;
    const dayKey = new Date(rawDate).toISOString().split('T')[0];
    dailyCloseMap.set(dayKey, price);
  }

  const todayISO = new Date().toISOString().split('T')[0];
  dailyCloseMap.set(todayISO, brentCurrent);

  const allCloses = Array.from(dailyCloseMap.values());
  const dailyCloses = allCloses.slice(-31);

  if (dailyCloses.length < 8) {
    throw new Error(
      `At least 8 daily closing prices required (got ${dailyCloses.length})`
    );
  }

  const volatility12mAvgPct = calculate12mVolatility(allCloses);
  return { dailyCloses, volatility12mAvgPct };
}

const FRANKFURTER_CURRENCIES = ['EUR', 'INR', 'GBP', 'BRL', 'AUD'];
const USD_AED_PEGGED_RATE = 3.6725;

async function fetchUsdFxRates(date30dAgoISO: string): Promise<{
  fxRatesCurrent: Record<string, number>;
  fxRates30dAgo: Record<string, number>;
}> {
  const symbols = FRANKFURTER_CURRENCIES.join(',');

  const [latestRes, histRes] = await Promise.all([
    fetch(`https://api.frankfurter.app/latest?from=USD&to=${symbols}`, {
      cache: 'no-store',
    }),
    fetch(`https://api.frankfurter.app/${date30dAgoISO}?from=USD&to=${symbols}`, {
      cache: 'no-store',
    }),
  ]);

  if (!latestRes.ok || !histRes.ok) {
    const latestErr = !latestRes.ok ? await latestRes.text() : '';
    const histErr = !histRes.ok ? await histRes.text() : '';
    throw new Error(
      `Frankfurter FX error: latest=${latestRes.status} ${latestErr}, historical=${histRes.status} ${histErr}`
    );
  }

  const [latestJson, histJson] = await Promise.all([
    latestRes.json(),
    histRes.json(),
  ]);

  const fxRatesCurrent: Record<string, number> = {
    AED: USD_AED_PEGGED_RATE,
  };
  const fxRates30dAgo: Record<string, number> = {
    AED: USD_AED_PEGGED_RATE,
  };

  for (const code of FRANKFURTER_CURRENCIES) {
    if (latestJson?.rates?.[code] != null) {
      fxRatesCurrent[code] = Number(latestJson.rates[code]);
    }
    if (histJson?.rates?.[code] != null) {
      fxRates30dAgo[code] = Number(histJson.rates[code]);
    }
  }

  return { fxRatesCurrent, fxRates30dAgo };
}

export async function POST(req: NextRequest) {
  try {
    const now = new Date();
    const dbDate = now.toISOString().split('T')[0];
    const date30dAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split('T')[0];

    // 1. Fetch live Brent Crude spot price
    const priceRes = await fetch(
      'https://api.oilpriceapi.com/v1/prices/latest?by_code=BRENT_CRUDE_USD',
      {
        headers: {
          Authorization: `Token ${process.env.BRENT_API_AUTH_TOKEN}`,
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
      }
    );

    if (!priceRes.ok) {
      const errText = await priceRes.text();
      throw new Error(`Oil price provider responded with ${priceRes.status}: ${errText}`);
    }

    const priceData = await priceRes.json();
    const brentCurrent: number = Number(priceData.data.price);

    // 2. Fetch history & FX rates in parallel
    const [{ dailyCloses, volatility12mAvgPct }, { fxRatesCurrent, fxRates30dAgo }] =
      await Promise.all([
        fetchBrentHistory(brentCurrent),
        fetchUsdFxRates(date30dAgo),
      ]);

    const brent30dAgo = dailyCloses[0];
    const brentMetrics = calculateBrentMetrics(dailyCloses, volatility12mAvgPct);

    // Keep exact column names matching your Supabase `market_snapshots` table
    const marketMetricsPayload = {
      brent_current: brentCurrent,
      brent_30d_ago: brent30dAgo,
      change_30d_pct: brentMetrics.change_30d_pct,
      trend_direction: brentMetrics.trend_direction,
      momentum: brentMetrics.momentum,
      volatility_30d_pct: brentMetrics.volatility_30d_pct,
      volatility_12m_avg: volatility12mAvgPct,
      volatility_level: brentMetrics.volatility_level,
      forecast_reliability: brentMetrics.forecast_reliability,
      fx_rates_current: fxRatesCurrent,
      fx_rates_30d_ago: fxRates30dAgo,
    };

    // 3. Retrieve today's baseline Brent price from `market_snapshots`
    const { data: todaySnapshot, error: fetchError } = await supabase
      .from('market_snapshots')
      .select('brent_baseline')
      .eq('date', dbDate)
      .maybeSingle();

    if (fetchError) {
      throw new Error(`Supabase snapshot lookup failed: ${fetchError.message}`);
    }

    const brentBaseline: number | null =
      todaySnapshot?.brent_baseline != null
        ? Number(todaySnapshot.brent_baseline)
        : null;

    if (brentBaseline === null) {
      const { error: upsertError } = await supabase
        .from('market_snapshots')
        .upsert(
          {
            date: dbDate,
            brent_baseline: brentCurrent,
            ...marketMetricsPayload,
          },
          { onConflict: 'date' }
        );

      if (upsertError) {
        throw new Error(`Failed to record initial baseline: ${upsertError.message}`);
      }

      return NextResponse.json({
        success: true,
        action: 'baseline_recorded',
        date: dbDate,
        brent_current: brentCurrent,
        volatility_12m_avg: volatility12mAvgPct,
        metrics: brentMetrics,
      });
    }

    // 4. Check if intraday move exceeds 2%
    const pctMove = (brentCurrent - brentBaseline) / brentBaseline;
    const absPctMove = Math.abs(pctMove);

    if (absPctMove > INTRADAY_THRESHOLD) {
      const { error: updateError } = await supabase
        .from('market_snapshots')
        .update({
          brent_baseline: brentCurrent,
          ...marketMetricsPayload,
        })
        .eq('date', dbDate);

      if (updateError) {
        throw new Error(`Failed to update baseline price: ${updateError.message}`);
      }

      const { data: activeUsers, error: usersError } = await supabase
        .from('users_profile')
        .select('id')
        .not('brentObject', 'is', null);

      if (usersError) {
        throw new Error(`Failed to fetch users from users_profile: ${usersError.message}`);
      }

      const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;

      const fanOutResults = await Promise.allSettled(
        (activeUsers ?? []).map((u) =>
          fetch(`${baseUrl}/api/signals/generate/${u.id}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
          }).then((res) => {
            if (!res.ok) {
              throw new Error(`User ${u.id} failed with HTTP ${res.status}`);
            }
            return u.id;
          })
        )
      );

      const failedCount = fanOutResults.filter((r) => r.status === 'rejected').length;

      return NextResponse.json({
        success: true,
        triggered_regeneration: true,
        brent_baseline: brentBaseline,
        brent_current: brentCurrent,
        intraday_change_pct: Number((pctMove * 100).toFixed(2)),
        users_targeted: (activeUsers ?? []).length,
        users_failed: failedCount,
      });
    }

    const { error: refreshError } = await supabase
      .from('market_snapshots')
      .update(marketMetricsPayload)
      .eq('date', dbDate);

    if (refreshError) {
      throw new Error(`Failed to refresh market snapshot: ${refreshError.message}`);
    }

    return NextResponse.json({
      success: true,
      triggered_regeneration: false,
      brent_baseline: brentBaseline,
      brent_current: brentCurrent,
      volatility_12m_avg: volatility12mAvgPct,
      intraday_change_pct: Number((pctMove * 100).toFixed(2)),
    });
  } catch (error) {
    console.error('[market-check] Error:', error);
    return NextResponse.json(
      {
        error: 'Failed to run intraday market check',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}