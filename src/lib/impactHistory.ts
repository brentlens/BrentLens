/* eslint-disable @typescript-eslint/no-explicit-any */
export type PerformanceLabel = 'Excellent' | 'Good' | 'Acceptable' | 'Poor';

export interface ImpactHistoryRow {
  id: string;
  user_id: string;
  month: string; // 'YYYY-MM-DD' (1st of month)
  status: 'in_progress' | 'complete';
  brent_start: number;
  brent_end: number | null;
  brent_change_forecast_30d: number;
  pass_through_rate: number;
  sector_sensitivity_normalised: number;
  predicted_pct: number;
  actual_pct: number | null;
  variance_pct: number | null;
  timing_predicted_days: number;
  timing_actual_days: number | null;
  performance_label: PerformanceLabel | null;
  completed_at: string | null;
}

const LABEL_RANK: Record<PerformanceLabel, number> = {
  Poor: 1,
  Acceptable: 2,
  Good: 3,
  Excellent: 4,
};

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function getMonthStartDate(dateInput = new Date()): string {
  const year = dateInput.getUTCFullYear();
  const month = String(dateInput.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}-01`;
}

export function computePredictedPct(
  brentChangeForecast30d: number,
  passThroughRate: number,
  sectorSensitivityNormalised: number
): number {
  return round2(
    brentChangeForecast30d * passThroughRate * sectorSensitivityNormalised
  );
}

export function computeActualPct(
  brentStart: number,
  brentEnd: number,
  passThroughRate: number,
  sectorSensitivityNormalised: number
): { actualPct: number; brentActualChangePct: number } {
  const safeStart = brentStart > 0 ? brentStart : 1;
  const brentActualChangePct = ((brentEnd - safeStart) / safeStart) * 100;
  const actualPct = round2(
    brentActualChangePct * passThroughRate * sectorSensitivityNormalised
  );
  return { actualPct, brentActualChangePct: round2(brentActualChangePct) };
}

export function computeRelativeErrorPct(
  variancePct: number,
  predictedPct: number
): number {
  const absVar = Math.abs(variancePct);
  const absPred = Math.abs(predictedPct);

  if (absPred < 0.1) {
    if (absVar <= 0.25) return 0;
    if (absVar <= 0.75) return 10;
    if (absVar <= 1.5) return 25;
    return 50;
  }

  return (absVar / absPred) * 100;
}

export function getPriceLabel(relativeErrorPct: number): PerformanceLabel {
  if (relativeErrorPct < 5) return 'Excellent';
  if (relativeErrorPct <= 15) return 'Good';
  if (relativeErrorPct <= 40) return 'Acceptable';
  return 'Poor';
}

export function getTimingLabel(
  timingPredictedDays: number,
  timingActualDays: number
): { timingErrorDays: number; timingLabel: PerformanceLabel } {
  const timingErrorDays = Math.abs(timingActualDays - timingPredictedDays);
  if (timingErrorDays === 0) return { timingErrorDays, timingLabel: 'Excellent' };
  if (timingErrorDays === 1) return { timingErrorDays, timingLabel: 'Good' };
  if (timingErrorDays === 2) return { timingErrorDays, timingLabel: 'Acceptable' };
  return { timingErrorDays, timingLabel: 'Poor' };
}

export function computeFinalLabel(
  variancePct: number,
  predictedPct: number,
  timingPredictedDays: number,
  timingActualDays: number
): PerformanceLabel {
  const relErr = computeRelativeErrorPct(variancePct, predictedPct);
  const priceLabel = getPriceLabel(relErr);
  const { timingLabel } = getTimingLabel(timingPredictedDays, timingActualDays);

  return LABEL_RANK[priceLabel] <= LABEL_RANK[timingLabel]
    ? priceLabel
    : timingLabel;
}

export function computeMonthlyAccuracyScore(
  variancePct: number,
  predictedPct: number
): number {
  const relErr = computeRelativeErrorPct(variancePct, predictedPct);
  const score = 1 - relErr / 100;
  return Math.max(0, Math.min(1, score));
}
export async function fetchLatestBrentPrice(
  supabaseAdmin: any,
  _origin?: string
): Promise<{
  price: number;
  change30dPct: number;
  change24hPct: number;
  measuredAt: string | null;
  rawChanges: unknown;
}> {
  const { data, error } = await supabaseAdmin
    .from('brentLens_brent_crude')
    .select('price, changes, updated_at, created_at')
    .order('updated_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to query brentLens_brent_crude: ${error.message}`);
  }

  if (!data) {
    throw new Error('No rows found in brentLens_brent_crude table');
  }

  const price = Number(data.price ?? 0);
  const changes =
    typeof data.changes === 'string'
      ? JSON.parse(data.changes || '{}')
      : data.changes ?? {};

  const change30dPct = Number(changes?.['30d']?.percent ?? 0);
  const change24hPct = Number(changes?.['24h']?.percent ?? 0);
  const measuredAt =
    changes?.['30d']?.measured_at ??
    changes?.['24h']?.measured_at ??
    data.updated_at ??
    data.created_at ??
    null;

  if (!price || Number.isNaN(price)) {
    throw new Error('Invalid price value in brentLens_brent_crude');
  }

  return {
    price,
    change30dPct,
    change24hPct,
    measuredAt,
    rawChanges: changes,
  };
}
export function isDirectionCorrect(
  predictedPct: number,
  actualPct: number
): boolean {
  const flatThreshold = 0.1;
  const predFlat = Math.abs(predictedPct) < flatThreshold;
  const actFlat = Math.abs(actualPct) < flatThreshold;

  if (predFlat && actFlat) return true;
  if (predFlat || actFlat) return false;
  return (predictedPct > 0 && actualPct > 0) || (predictedPct < 0 && actualPct < 0);
}

export function computeSummaryStats(completedRows: ImpactHistoryRow[]) {
  const monthsTracked = completedRows.length;

  if (monthsTracked === 0) {
    return {
      overall_accuracy_pct: null,
      avg_timing_error_days: null,
      correct_direction_count: 0,
      correct_direction_label: '0/0',
      months_tracked: 0,
      filters_enabled: {
        last_3_months: false,
        last_6_months: false,
        all_time: false,
      },
    };
  }

  let accuracySum = 0;
  let timingSum = 0;
  let timingCount = 0;
  let directionCorrectCount = 0;

  for (const row of completedRows) {
    const actual = row.actual_pct ?? 0;
    const variance = row.variance_pct ?? round2(actual - row.predicted_pct);

    accuracySum += computeMonthlyAccuracyScore(variance, row.predicted_pct);

    if (row.timing_actual_days !== null && row.timing_actual_days !== undefined) {
      timingSum += Math.abs(row.timing_actual_days - row.timing_predicted_days);
      timingCount += 1;
    }

    if (isDirectionCorrect(row.predicted_pct, actual)) {
      directionCorrectCount += 1;
    }
  }

  const overallAccuracyPct = Math.round((accuracySum / monthsTracked) * 100);
  const avgTimingErrorDays =
    timingCount > 0 ? round2(timingSum / timingCount) : null;

  return {
    overall_accuracy_pct: overallAccuracyPct,
    avg_timing_error_days: avgTimingErrorDays,
    correct_direction_count: directionCorrectCount,
    correct_direction_label: `${directionCorrectCount}/${monthsTracked}`,
    months_tracked: monthsTracked,
    filters_enabled: {
      last_3_months: monthsTracked >= 3,
      last_6_months: monthsTracked >= 6,
      all_time: monthsTracked >= 1,
    },
  };
}

// export async function fetchLatestBrentPrice(origin: string): Promise<{
//   price: number;
//   change30dPct: number;
//   change24hPct: number;
//   measuredAt: string | null;
//   rawChanges: unknown;
// }> {
//   // Replace or point to your internal /api/oilprice or oilprice API route
//   const endpoint = process.env.OILPRICE_API_URL || `${origin}/api/oilprice`;
//   const headers: Record<string, string> = {};
//   if (process.env.OILPRICE_API_KEY) {
//     headers['Authorization'] = `Bearer ${process.env.OILPRICE_API_KEY}`;
//   }

//   const res = await fetch(endpoint, { headers, cache: 'no-store' });
//   if (!res.ok) {
//     throw new Error(`Failed to fetch oilprice data: ${res.status}`);
//   }

//   const json = await res.json();
//   const payload = json?.data ?? json;

//   const price = Number(
//     payload?.price ?? payload?.Price ?? payload?.brent_price ?? 0
//   );
//   const changes = payload?.changes ?? {};
//   const change30dPct = Number(changes?.['30d']?.percent ?? 0);
//   const change24hPct = Number(changes?.['24h']?.percent ?? 0);
//   const measuredAt =
//     changes?.['30d']?.measured_at ??
//     changes?.['24h']?.measured_at ??
//     payload?.measured_at ??
//     null;

//   if (!price || Number.isNaN(price)) {
//     throw new Error('Invalid Brent price received from oilprice API');
//   }

//   return {
//     price,
//     change30dPct,
//     change24hPct,
//     measuredAt,
//     rawChanges: changes,
//   };
// }