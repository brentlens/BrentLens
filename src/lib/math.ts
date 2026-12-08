import { GeopoliticalEvent } from './prompts/prompts';

export interface MarketCalculations {
  change_30d_pct: number;
  trend_direction: 'rising' | 'falling' | 'stable';
  momentum: 'accelerating' | 'plateauing' | 'reversing';
  volatility_30d_pct: number;
  volatility_level: 'low' | 'normal' | 'elevated' | 'extreme';
  forecast_reliability: number;
}

export interface FxCalculations {
  rate_direction: 'strengthening_usd' | 'weakening_usd' | 'stable';
  fx_cost_add_pct: number;
  fx_monthly_impact: number;
}

/**
 * Computes Brent 30-day trend, momentum (comparing last 7d vs prior 23d),
 * annualized 30-day volatility, and forecast reliability score.
 * @param dailyCloses Array of daily Brent closing prices ordered oldest -> newest (at least 8 points)
 */
export function calculateBrentMetrics(
  dailyCloses: number[],
  volatility12mAvgPct: number
): MarketCalculations {
  const n = dailyCloses.length;
  if (n < 8) {
    throw new Error('At least 8 daily closing prices are required to compute trend and momentum.');
  }

  const current = dailyCloses[n - 1];
  const price30dAgo = dailyCloses[0];
  const price7dAgo = dailyCloses[n - 8];

  // 1. 30-day percentage change
  const rawChangePct =
    price30dAgo > 0 ? ((current - price30dAgo) / price30dAgo) * 100 : 0;
  const change30dPct = Number(rawChangePct.toFixed(1));

  // 2. Trend direction
  let trendDirection: MarketCalculations['trend_direction'] = 'stable';
  if (change30dPct > 0.5) trendDirection = 'rising';
  else if (change30dPct < -0.5) trendDirection = 'falling';

  // 3. Momentum (compare 7-day pace vs 30-day pace)
  const change7dPct =
    price7dAgo > 0 ? ((current - price7dAgo) / price7dAgo) * 100 : 0;
  const pace30d = rawChangePct / 30;
  const pace7d = change7dPct / 7;

  let momentum: MarketCalculations['momentum'] = 'plateauing';
  if (Math.sign(pace7d) !== Math.sign(pace30d) && Math.abs(change7dPct) > 0.5) {
    momentum = 'reversing';
  } else if (Math.abs(pace7d) > Math.abs(pace30d) * 1.2) {
    momentum = 'accelerating';
  }

  // 4. Annualized 30-day volatility (std dev of daily log returns * sqrt(252))
  const logReturns: number[] = [];
  for (let i = 1; i < n; i++) {
    if (dailyCloses[i] > 0 && dailyCloses[i - 1] > 0) {
      logReturns.push(Math.log(dailyCloses[i] / dailyCloses[i - 1]));
    }
  }
  const meanReturn =
    logReturns.length > 0
      ? logReturns.reduce((a, b) => a + b, 0) / logReturns.length
      : 0;
  const variance =
    logReturns.length > 1
      ? logReturns.reduce((sum, r) => sum + Math.pow(r - meanReturn, 2), 0) /
        (logReturns.length - 1)
      : 0;
  const annualizedVolPct = Math.round(Math.sqrt(variance) * Math.sqrt(252) * 100);

  // 5. Volatility regime relative to 12-month average
  const volRatio = annualizedVolPct / (volatility12mAvgPct || 20);
  let volatilityLevel: MarketCalculations['volatility_level'] = 'normal';
  if (volRatio < 0.8) volatilityLevel = 'low';
  else if (volRatio <= 1.15) volatilityLevel = 'normal';
  else if (volRatio <= 1.5) volatilityLevel = 'elevated';
  else volatilityLevel = 'extreme';

  // 6. Forecast reliability heuristic (inversely proportional to volatility, bounded 40% - 92%)
  const forecastReliability = Math.max(40, Math.min(92, Math.round(100 - annualizedVolPct)));

  return {
    change_30d_pct: change30dPct,
    trend_direction: trendDirection,
    momentum,
    volatility_30d_pct: annualizedVolPct,
    volatility_level: volatilityLevel,
    forecast_reliability: forecastReliability,
  };
}

/**
 * Isolates the FX impact on fuel costs for non-USD businesses.
 * Note: Rates are expressed as units of local currency per 1 USD (e.g., 1 USD = 0.92 EUR or 84.1 INR).
 * If your FX provider quotes EUR/USD (1 EUR = 1.08 USD), invert it (1 / rate) before passing in.
 */
export function calculateFxMetrics(params: {
  localPerUsdCurrent: number;
  localPerUsd30dAgo: number;
  monthlyFuelSpend: number;
  passThroughRate: number;
}): FxCalculations {
  const { localPerUsdCurrent, localPerUsd30dAgo, monthlyFuelSpend, passThroughRate } = params;

  // Positive pct means more local currency is needed to buy 1 USD (USD strengthened)
  const fxMovePct =
    localPerUsd30dAgo > 0
      ? ((localPerUsdCurrent - localPerUsd30dAgo) / localPerUsd30dAgo) * 100
      : 0;

  let rateDirection: FxCalculations['rate_direction'] = 'stable';
  if (fxMovePct > 0.3) rateDirection = 'strengthening_usd';
  else if (fxMovePct < -0.3) rateDirection = 'weakening_usd';

  const effectiveFxAddPct = Number((fxMovePct * passThroughRate).toFixed(1));
  const fxMonthlyImpact = Math.round(monthlyFuelSpend * (effectiveFxAddPct / 100));

  return {
    rate_direction: rateDirection,
    fx_cost_add_pct: effectiveFxAddPct,
    fx_monthly_impact: fxMonthlyImpact,
  };
}

/**
 * Computes user-specific cost impacts for Signal 1, Signal 3, and Signal 4.
 */
export function calculateUserCostImpacts(params: {
  monthlyFuelSpend: number;
  passThroughRate: number;
  sectorSensitivity: number;
  brentChange30dPct: number;
  volatility30dPct: number;
  pricePremiumTotalPct: number;
}) {
  const {
    monthlyFuelSpend,
    passThroughRate,
    sectorSensitivity,
    brentChange30dPct,
    volatility30dPct,
    pricePremiumTotalPct,
  } = params;

  const multiplier = passThroughRate * sectorSensitivity;

  // Signal 1: Projected monthly cost change from 30-day Brent move
  const brentCostImpact = Math.round(
    monthlyFuelSpend * (brentChange30dPct / 100) * multiplier
  );

  // Signal 3: Monthly 1-standard-deviation bear/bull cost scenario range
  const monthlyVolFraction = volatility30dPct / 100 / Math.sqrt(12);
  const swingAmount = monthlyFuelSpend * monthlyVolFraction * multiplier;
  const scenarioRangeLow = Math.round(brentCostImpact - swingAmount);
  const scenarioRangeHigh = Math.round(brentCostImpact + swingAmount);

  // Signal 4: Cost exposure attributable to active geopolitical price premium
  const geoCostImpact = Math.round(
    monthlyFuelSpend * (pricePremiumTotalPct / 100) * multiplier
  );

  return {
    brent_cost_impact: brentCostImpact,
    scenario_range_low: scenarioRangeLow,
    scenario_range_high: scenarioRangeHigh,
    geo_cost_impact: geoCostImpact,
  };
}

export function formatCurrency(symbol: string, amount: number): string {
  const formatted = Math.abs(Math.round(amount)).toLocaleString('en-US');
  return amount < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}

const DEFAULT_VOLATILITY_12M_AVG_PCT = 21;

/**
 * Computes trailing 12-month annualized volatility (%) from up to 1 year of daily closes.
 * Falls back to 21% if fewer than 60 daily observations are available.
 */
export function calculate12mVolatility(yearlyCloses: number[]): number {
  if (yearlyCloses.length < 60) {
    return DEFAULT_VOLATILITY_12M_AVG_PCT;
  }

  const logReturns: number[] = [];
  for (let i = 1; i < yearlyCloses.length; i++) {
    if (yearlyCloses[i] > 0 && yearlyCloses[i - 1] > 0) {
      logReturns.push(Math.log(yearlyCloses[i] / yearlyCloses[i - 1]));
    }
  }

  if (logReturns.length < 30) {
    return DEFAULT_VOLATILITY_12M_AVG_PCT;
  }

  const meanReturn = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
  const variance =
    logReturns.reduce((sum, r) => sum + Math.pow(r - meanReturn, 2), 0) /
    (logReturns.length - 1);

  return Math.round(Math.sqrt(variance) * Math.sqrt(252) * 100);
}

export interface DriverAdvisorInputs {
  reserve_amount: number;
  cost_direction: 'increase' | 'decrease';
  surcharge_range: string;
  fx_stability: 'stable' | 'volatile';
  budget_risk_level: 'HIGH' | 'MEDIUM' | 'LOW';
}

export function calculateDriverAdvisorInputs(params: {
  costImpactThisMonth: number;
  passThroughRate: number; // decimal e.g. 0.78
  fxCostAddPct: number;
  volatilityLevel: string;
  change30dPct: number;
}): DriverAdvisorInputs {
  const absImpact = Math.abs(params.costImpactThisMonth);
  const reserve_amount = Math.round(absImpact * 0.38);
  const cost_direction: 'increase' | 'decrease' =
    params.costImpactThisMonth >= 0 ? 'increase' : 'decrease';

  let surcharge_range = '1-2%';
  if (params.passThroughRate >= 0.8) surcharge_range = '4-6%';
  else if (params.passThroughRate >= 0.6) surcharge_range = '3-5%';
  else if (params.passThroughRate >= 0.4) surcharge_range = '2-3%';

  const fx_stability: 'stable' | 'volatile' =
    Math.abs(params.fxCostAddPct) > 1.0 ? 'volatile' : 'stable';

  const normalizedVol = params.volatilityLevel.toLowerCase();
  let budget_risk_level: 'HIGH' | 'MEDIUM' | 'LOW' = 'LOW';
  if (
    normalizedVol === 'extreme' ||
    normalizedVol === 'high' ||
    Math.abs(params.change30dPct) >= 8
  ) {
    budget_risk_level = 'HIGH';
  } else if (
    normalizedVol === 'elevated' ||
    Math.abs(params.change30dPct) >= 4
  ) {
    budget_risk_level = 'MEDIUM';
  }

  return {
    reserve_amount,
    cost_direction,
    surcharge_range,
    fx_stability,
    budget_risk_level,
  };
}

export const INDUSTRY_CONTRACTS_REVIEW_DAYS: Record<string, number> = {
  logistics: 30,
  aviation: 45,
  manufacturing: 60,
  shipping: 30,
  agriculture: 30,
  construction: 45,
};

export interface ProcurementMetrics {
  shock_index: number;
  pass_through_rate_pct: number;
  sector_sensitivity_score: number;
  local_lag_days_min: number;
  local_lag_days_max: number;
  contracts_review_days: number;
}

export function calculateProcurementMetrics(params: {
  brentChange30dPct: number;
  volatility30dPct: number;
  volatility12mAvgPct: number;
  momentum: string;
  activeEvents: GeopoliticalEvent[];
  passThroughRate: number; // decimal e.g. 0.78 or 78
  sectorSensitivity: number; // decimal e.g. 0.92 or 92
  timeToImpactDays: number;
  industry: string;
}): ProcurementMetrics {
  // 1. brent_30d_change_pct (40%): 15%+ move = 100
  const brentMoveScore = Math.min(
    100,
    (Math.abs(params.brentChange30dPct) / 15) * 100
  );

  // 2. volatility_vs_12m_avg (30%): ratio >= 1.5x avg = 100
  const volRatio =
    params.volatility12mAvgPct > 0
      ? params.volatility30dPct / params.volatility12mAvgPct
      : 1;
  const volScore = Math.min(100, Math.max(0, ((volRatio - 0.8) / 0.7) * 100));

  // 3. geopolitical_severity (20%)
  const hasHigh = params.activeEvents.some((e) => e.severity === 'high');
  const hasMed = params.activeEvents.some((e) => e.severity === 'medium');
  const geoScore = hasHigh
    ? 90
    : hasMed
      ? 60
      : params.activeEvents.length > 0
        ? 35
        : 10;

  // 4. momentum score (10%)
  const mom = params.momentum.toLowerCase();
  const momentumScore =
    mom === 'accelerating'
      ? 90
      : mom === 'plateauing' || mom === 'flat'
        ? 50
        : 25;

  const shock_index = Math.round(
    brentMoveScore * 0.4 +
      volScore * 0.3 +
      geoScore * 0.2 +
      momentumScore * 0.1
  );

  // Normalize pass-through & sensitivity to 0–100 integers
  const pass_through_rate_pct = Math.round(
    params.passThroughRate <= 1
      ? params.passThroughRate * 100
      : params.passThroughRate
  );
  const sector_sensitivity_score = Math.round(
    params.sectorSensitivity <= 1
      ? params.sectorSensitivity * 100
      : params.sectorSensitivity
  );

  const local_lag_days_min = Math.max(1, Math.round(params.timeToImpactDays));
  const local_lag_days_max = local_lag_days_min + 2;

  const normalizedIndustry = params.industry.toLowerCase().trim();
  const contracts_review_days =
    INDUSTRY_CONTRACTS_REVIEW_DAYS[normalizedIndustry] ?? 30;

  return {
    shock_index,
    pass_through_rate_pct,
    sector_sensitivity_score,
    local_lag_days_min,
    local_lag_days_max,
    contracts_review_days,
  };
}