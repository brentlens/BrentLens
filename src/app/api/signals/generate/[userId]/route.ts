import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI, Schema } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import {
  SYSTEM_PROMPT,
  SIGNAL_RESPONSE_SCHEMA,
  GeopoliticalEvent,
  ParsedSignal,
  buildSignal1Prompt,
  buildSignal2Prompt,
  buildSignal3Prompt,
  buildSignal4Prompt,
  parseGeminiSignal,
} from '@/lib/prompts/prompts';
import {
  DRIVERS_SYSTEM_PROMPT,
  KEY_DRIVERS_SCHEMA,
  EXEC_RECOMMENDATION_SCHEMA,
  buildKeyDriversPrompt,
  parseKeyDriversResponse,
  buildExecutiveRecommendationPrompt,
  parseExecutiveRecommendationResponse,
} from '@/lib/prompts/driversPrompts';
import {
  ScenarioType,
  ScenarioAnalysisMap,
  SCENARIO_RESPONSE_SCHEMA,
  buildScenarioPrompt,
  parseScenarioResponse,
} from '@/lib/prompts/scenarioPrompts';
import {
  PROCUREMENT_RESPONSE_SCHEMA,
  buildProcurementPrompt,
  parseProcurementResponse,
} from '@/lib/prompts/procurementPrompts';
import {
  calculateUserCostImpacts,
  calculateFxMetrics,
  calculateDriverAdvisorInputs,
  calculateProcurementMetrics,
  FxCalculations,
} from '@/lib/math';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY!,
});

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const MAX_CONCURRENT_REQUESTS = 3;
let activeRequests = 0;
const waitQueue: Array<() => void> = [];

async function withConcurrencyLimit<T>(fn: () => Promise<T>): Promise<T> {
  if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeRequests++;
  try {
    return await fn();
  } finally {
    activeRequests--;
    const next = waitQueue.shift();
    if (next) next();
  }
}

const RETRY_DELAY_MS = 9000; // 9 seconds gap (use 8000 for 8s)
const MAX_RETRIES = 2;

async function callGemini(
  userPrompt: string,
  systemPrompt: string = SYSTEM_PROMPT,
  maxTokens: number = 600,
  responseSchema?: Schema
): Promise<string> {
  return withConcurrencyLimit(async () => {
    let lastError: unknown;

    for (const model of MODELS) {
      for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: userPrompt,
            config: {
              systemInstruction: systemPrompt,
              maxOutputTokens: maxTokens,
              temperature: 0.2,
              responseMimeType: 'application/json',
              ...(responseSchema ? { responseSchema } : {}),
              thinkingConfig: { thinkingBudget: 0 },
            },
          });

          if (!response.text) {
            throw new Error(`Empty response received from ${model}`);
          }

          return response.text;
        } catch (err: any) {
          lastError = err;
          const status = err?.status;

          if (status === 400 || status === 401 || status === 403) {
            throw err;
          }

          console.warn(
            `[callGemini] Model ${model} failed on attempt ${attempt}/${MAX_RETRIES}:`,
            err?.message ?? err
          );

          const isLastModel = model === MODELS[MODELS.length - 1];
          const isLastAttempt = attempt === MAX_RETRIES;

          if (!(isLastModel && isLastAttempt)) {
            await new Promise((res) => setTimeout(res, RETRY_DELAY_MS));
          }
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('All Gemini models failed after 3 retries.');
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { userId } = await params;

  try {
    const dbDate = new Date().toISOString().split('T')[0];

    // 1. Query all 3 tables in parallel via Supabase
    let [userRes, marketRes, geoRes] = await Promise.all([
      supabase
        .from('users_profile')
        .select('id, brentObject')
        .eq('id', userId)
        .maybeSingle(),
      supabase
        .from('market_snapshots')
        .select(
          'brent_current, brent_30d_ago, change_30d_pct, trend_direction, momentum, volatility_30d_pct, volatility_12m_avg, volatility_level, forecast_reliability, fx_rates_current, fx_rates_30d_ago'
        )
        .eq('date', dbDate)
        .maybeSingle(),
      supabase
        .from('geopolitical_snapshots')
        .select('active_events, primary_driver, price_premium_total')
        .eq('date', dbDate)
        .maybeSingle(),
    ]);

    if (userRes.error || !userRes.data) {
      return NextResponse.json(
        { error: `User ${userId} not found`, details: userRes.error?.message },
        { status: 404 }
      );
    }

    if (!userRes.data.brentObject) {
      return NextResponse.json(
        { error: `User ${userId} has no brentObject saved yet` },
        { status: 400 }
      );
    }

    // 2. Auto-populate market_snapshots if today's cron hasn't run yet
    if (!marketRes.data) {
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;
      const marketInitRes = await fetch(`${baseUrl}/api/cron/market-check`, {
        method: 'POST',
        cache: 'no-store',
      });

      if (!marketInitRes.ok) {
        const errDetail = await marketInitRes.text();
        return NextResponse.json(
          {
            error: `Failed to initialize market_snapshots for ${dbDate}`,
            details: errDetail,
          },
          { status: 502 }
        );
      }

      marketRes = await supabase
        .from('market_snapshots')
        .select(
          'brent_current, brent_30d_ago, change_30d_pct, trend_direction, momentum, volatility_30d_pct, volatility_12m_avg, volatility_level, forecast_reliability, fx_rates_current, fx_rates_30d_ago'
        )
        .eq('date', dbDate)
        .maybeSingle();
    }

    if (marketRes.error || !marketRes.data) {
      return NextResponse.json(
        {
          error: `No market_snapshots record found for ${dbDate}`,
          details: marketRes.error?.message,
        },
        { status: 404 }
      );
    }

    if (geoRes.error) {
      throw new Error(
        `Failed to read geopolitical_snapshots: ${geoRes.error.message}`
      );
    }

    // 3. Auto-populate geopolitical_snapshots if today's daily fetch hasn't run yet
    if (!geoRes.data) {
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;
      const geoInitRes = await fetch(`${baseUrl}/api/cron/fetch-geopolitics`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        cache: 'no-store',
      });

      if (geoInitRes.ok) {
        geoRes = await supabase
          .from('geopolitical_snapshots')
          .select('active_events, primary_driver, price_premium_total')
          .eq('date', dbDate)
          .maybeSingle();
      }
    }

    // 4. Construct geoRecord AFTER geoRes has been refreshed
    const geoRecord: {
      active_events: GeopoliticalEvent[];
      primary_driver: string;
      price_premium_total: number;
    } = {
      active_events: Array.isArray(geoRes.data?.active_events)
        ? (geoRes.data.active_events as GeopoliticalEvent[])
        : [],
      primary_driver:
        geoRes.data?.primary_driver ?? 'general market uncertainty',
      price_premium_total: Number(geoRes.data?.price_premium_total ?? 0),
    };

    const cfg = userRes.data.brentObject as Record<string, any>;

    const user = {
      id: userRes.data.id,
      industry: cfg.industry ?? cfg.sectorName ?? 'Logistics',
      country: cfg.country ?? 'Germany',
      currency: String(cfg.currency ?? 'USD').toUpperCase(),
      currency_symbol: cfg.currency_symbol ?? '$',
      monthly_fuel_spend: Number(
        cfg.monthly_fuel_spend ?? cfg.spend_bracket ?? 0
      ),
      pass_through_rate: Number(cfg.pass_through_rate ?? 1),
      sector_sensitivity: Number(cfg.sector_sensitivity ?? 1),
      time_to_impact: Number(cfg.time_to_impact ?? cfg.impactLag ?? 14),
      alert_threshold: Number(cfg.alert_threshold ?? 1.05),
    };

    const market = {
      brent_current: Number(marketRes.data.brent_current),
      brent_30d_ago: Number(marketRes.data.brent_30d_ago),
      change_30d_pct: Number(marketRes.data.change_30d_pct),
      trend_direction: marketRes.data.trend_direction,
      momentum: marketRes.data.momentum,
      volatility_30d_pct: Number(marketRes.data.volatility_30d_pct),
      volatility_12m_avg_pct: Number(marketRes.data.volatility_12m_avg),
      volatility_level: marketRes.data.volatility_level,
      forecast_reliability: Number(marketRes.data.forecast_reliability),
    };

    // 5. Run math.ts functions
    const isNonUsd = user.currency !== 'USD';
    const fxRatesCurrent =
      (marketRes.data.fx_rates_current as Record<string, number>) ?? {};
    const fxRates30dAgo =
      (marketRes.data.fx_rates_30d_ago as Record<string, number>) ?? {};

    const localPerUsdCurrent = Number(fxRatesCurrent[user.currency] ?? 1);
    const localPerUsd30dAgo = Number(fxRates30dAgo[user.currency] ?? 1);

    const fx: FxCalculations = isNonUsd
      ? calculateFxMetrics({
          localPerUsdCurrent,
          localPerUsd30dAgo,
          monthlyFuelSpend: user.monthly_fuel_spend,
          passThroughRate: user.pass_through_rate,
        })
      : {
          rate_direction: 'stable',
          fx_cost_add_pct: 0,
          fx_monthly_impact: 0,
        };

    const {
      brent_cost_impact: brentCostImpact,
      scenario_range_low: scenarioRangeLow,
      scenario_range_high: scenarioRangeHigh,
      geo_cost_impact: geoCostImpact,
    } = calculateUserCostImpacts({
      monthlyFuelSpend: user.monthly_fuel_spend,
      passThroughRate: user.pass_through_rate,
      sectorSensitivity: user.sector_sensitivity,
      brentChange30dPct: market.change_30d_pct,
      volatility30dPct: market.volatility_30d_pct,
      pricePremiumTotalPct: geoRecord.price_premium_total,
    });

    const advisorInputs = calculateDriverAdvisorInputs({
      costImpactThisMonth: brentCostImpact,
      passThroughRate: user.pass_through_rate,
      fxCostAddPct: fx.fx_cost_add_pct,
      volatilityLevel: market.volatility_level,
      change30dPct: market.change_30d_pct,
    });

    const procurementMetrics = calculateProcurementMetrics({
      brentChange30dPct: market.change_30d_pct,
      volatility30dPct: market.volatility_30d_pct,
      volatility12mAvgPct: market.volatility_12m_avg_pct,
      momentum: market.momentum,
      activeEvents: geoRecord.active_events,
      passThroughRate: user.pass_through_rate,
      sectorSensitivity: user.sector_sensitivity,
      timeToImpactDays: user.time_to_impact,
      industry: user.industry,
    });

    const contractsReviewDays =
      cfg.contracts_review_days != null
        ? Number(cfg.contracts_review_days)
        : procurementMetrics.contracts_review_days;

    const concreteTimelines = geoRecord.active_events
      .map((e) => e.resolution_timeline)
      .filter((t) => t !== 'none' && t !== 'unclear')
      .sort();
    const planningHorizon = concreteTimelines[0] ?? 'next 30 days';

    // 6. Build Conditional Market Signal Tasks (Structured JSON Schema)
    const signalTasks: Array<Promise<ParsedSignal>> = [];

    // SIGNAL 1: Brent Trend
    signalTasks.push(
      callGemini(
        buildSignal1Prompt({
          industry: user.industry,
          country: user.country,
          brent_current: market.brent_current,
          brent_30d_ago: market.brent_30d_ago,
          change_30d_pct: market.change_30d_pct,
          trend_direction: market.trend_direction,
          momentum: market.momentum,
          currency_symbol: user.currency_symbol,
          cost_impact: brentCostImpact,
          time_to_impact: user.time_to_impact,
        }),
        SYSTEM_PROMPT,
        600,
        SIGNAL_RESPONSE_SCHEMA
      ).then((text) => parseGeminiSignal('brent_trend', text))
    );

    // SIGNAL 2: FX Rate (Skip entirely for USD users)
    if (isNonUsd) {
      signalTasks.push(
        callGemini(
          buildSignal2Prompt({
            user_currency: user.currency,
            industry: user.industry,
            country: user.country,
            usd_rate_current: localPerUsdCurrent,
            usd_rate_30d_ago: localPerUsd30dAgo,
            rate_direction: fx.rate_direction,
            fx_cost_add_pct: fx.fx_cost_add_pct,
            currency_symbol: user.currency_symbol,
            fx_monthly_impact: fx.fx_monthly_impact,
            alert_threshold: user.alert_threshold,
          }),
          SYSTEM_PROMPT,
          600,
          SIGNAL_RESPONSE_SCHEMA
        ).then((text) => parseGeminiSignal('fx_rate', text))
      );
    }

    // SIGNAL 3: Market Volatility
    signalTasks.push(
      callGemini(
        buildSignal3Prompt({
          industry: user.industry,
          country: user.country,
          volatility_30d_pct: market.volatility_30d_pct,
          volatility_12m_avg_pct: market.volatility_12m_avg_pct,
          volatility_level: market.volatility_level,
          volatility_driver:
            geoRecord.active_events.length > 0
              ? geoRecord.primary_driver
              : 'general market uncertainty',
          forecast_reliability: market.forecast_reliability,
          currency_symbol: user.currency_symbol,
          scenario_range_low: scenarioRangeLow,
          scenario_range_high: scenarioRangeHigh,
        }),
        SYSTEM_PROMPT,
        600,
        SIGNAL_RESPONSE_SCHEMA
      ).then((text) => parseGeminiSignal('market_volatility', text))
    );

    // SIGNAL 4: Geopolitical Events
    if (geoRecord.active_events.length > 0) {
      signalTasks.push(
        callGemini(
          buildSignal4Prompt({
            industry: user.industry,
            country: user.country,
            active_events: geoRecord.active_events,
            primary_driver: geoRecord.primary_driver,
            price_premium_total: geoRecord.price_premium_total,
            currency_symbol: user.currency_symbol,
            cost_impact: geoCostImpact,
            planning_horizon: planningHorizon,
          }),
          SYSTEM_PROMPT,
          600,
          SIGNAL_RESPONSE_SCHEMA
        ).then((text) => parseGeminiSignal('geopolitical_events', text))
      );
    }

    // 7. Build Key Market Drivers Prompt 1, 3 Scenario Tasks, & Procurement Signal Task
    const driversPrompt1 = buildKeyDriversPrompt({
      brent_current: market.brent_current,
      change_30d_pct: market.change_30d_pct,
      momentum: market.momentum,
      geopolitical_events: geoRecord.active_events,
      fx_pair: `USD/${user.currency}`,
      fx_rate_current: localPerUsdCurrent,
      fx_stability: advisorInputs.fx_stability,
      fx_cost_add_pct: fx.fx_cost_add_pct,
      volatility_30d_pct: market.volatility_30d_pct,
      volatility_12m_avg_pct: market.volatility_12m_avg_pct,
      forecast_reliability: market.forecast_reliability,
      cost_range_low: scenarioRangeLow,
      cost_range_high: scenarioRangeHigh,
      user_currency: user.currency,
      user_industry: user.industry,
    });

    const baseBrentTarget = Number(
      (market.brent_current * (1 + market.change_30d_pct / 100)).toFixed(2)
    );
    const volSpread = market.brent_current * (market.volatility_30d_pct / 100);
    const bearBrentTarget = Number((baseBrentTarget + volSpread).toFixed(2));
    const bullBrentTarget = Number(
      Math.max(20, baseBrentTarget - volSpread).toFixed(2)
    );

    const calcImpactForTarget = (targetPrice: number) => {
      const pctMove =
        ((targetPrice - market.brent_current) / market.brent_current) * 100;
      return Math.round(
        user.monthly_fuel_spend *
          (pctMove / 100) *
          user.pass_through_rate *
          user.sector_sensitivity
      );
    };

    const scenarioTargets: Record<
      ScenarioType,
      { brent_target: number; cost_impact: number }
    > = {
      base: {
        brent_target: baseBrentTarget,
        cost_impact: calcImpactForTarget(baseBrentTarget),
      },
      bear: {
        brent_target: bearBrentTarget,
        cost_impact: calcImpactForTarget(bearBrentTarget),
      },
      bull: {
        brent_target: bullBrentTarget,
        cost_impact: calcImpactForTarget(bullBrentTarget),
      },
    };

    const demandOutlook: 'rising' | 'steady' | 'softening' =
      market.change_30d_pct > 3
        ? 'rising'
        : market.change_30d_pct < -3
          ? 'softening'
          : 'steady';

    const opecCurrentStance =
      geoRecord.active_events.length > 0
        ? 'supply discipline maintained, no immediate output increase signalled'
        : 'current production quotas unchanged';

    const scenarioTypes: ScenarioType[] = ['base', 'bear', 'bull'];
    const scenarioTasks = scenarioTypes.map((scenarioType) =>
      callGemini(
        buildScenarioPrompt({
          scenario_type: scenarioType,
          brent_target: scenarioTargets[scenarioType].brent_target,
          active_geopolitical_events: geoRecord.active_events,
          opec_current_stance: opecCurrentStance,
          demand_outlook: demandOutlook,
          user_industry: user.industry,
          user_country: user.country,
          user_currency: user.currency,
          cost_impact: scenarioTargets[scenarioType].cost_impact,
          reserve_amount: advisorInputs.reserve_amount,
          contracts_review_days: contractsReviewDays,
        }),
        DRIVERS_SYSTEM_PROMPT,
        400,
        SCENARIO_RESPONSE_SCHEMA
      ).then((text) => [scenarioType, parseScenarioResponse(text)] as const)
    );

    const procurementPrompt = buildProcurementPrompt({
      user_industry: user.industry,
      user_country: user.country,
      user_currency: user.currency,
      cost_impact_amount: brentCostImpact,
      action_window_days: user.time_to_impact,
      brent_change_30d_pct: market.change_30d_pct,
      brent_momentum: market.momentum,
      shock_index: procurementMetrics.shock_index,
      pass_through_rate_pct: procurementMetrics.pass_through_rate_pct,
      local_lag_days_min: procurementMetrics.local_lag_days_min,
      local_lag_days_max: procurementMetrics.local_lag_days_max,
      sector_sensitivity: procurementMetrics.sector_sensitivity_score,
      budget_risk_level: advisorInputs.budget_risk_level,
      reserve_amount: advisorInputs.reserve_amount,
      surcharge_range: advisorInputs.surcharge_range,
      contracts_review_days: contractsReviewDays,
    });

    // 8. Execute all independent Gemini tasks in parallel
    const [generatedSignals, keyDriversRaw, scenarioEntries, procurementRaw] =
      await Promise.all([
        Promise.all(signalTasks),
        callGemini(driversPrompt1, DRIVERS_SYSTEM_PROMPT, 800, KEY_DRIVERS_SCHEMA),
        Promise.all(scenarioTasks),
        callGemini(
          procurementPrompt,
          DRIVERS_SYSTEM_PROMPT,
          600,
          PROCUREMENT_RESPONSE_SCHEMA
        ),
      ]);

    const keyDrivers = parseKeyDriversResponse(keyDriversRaw);
    const scenarioAnalysis = Object.fromEntries(
      scenarioEntries
    ) as ScenarioAnalysisMap;
    const procurementSignal = parseProcurementResponse(
      procurementRaw,
      user.time_to_impact
    );

    // 9. Run Key Market Drivers Prompt 2 (Sequential, passing Prompt 1's output)
    const driversPrompt2 = buildExecutiveRecommendationPrompt({
      cost_impact_this_month: brentCostImpact,
      cost_direction: advisorInputs.cost_direction,
      budget_risk_level: advisorInputs.budget_risk_level,
      time_to_impact_days: user.time_to_impact,
      drivers: keyDrivers,
      user_currency: user.currency,
      user_industry: user.industry,
      reserve_amount: advisorInputs.reserve_amount,
      surcharge_range: advisorInputs.surcharge_range,
    });

    const execRecRaw = await callGemini(
      driversPrompt2,
      DRIVERS_SYSTEM_PROMPT,
      350,
      EXEC_RECOMMENDATION_SCHEMA
    );
    const executiveRecommendation =
      parseExecutiveRecommendationResponse(execRecRaw);

    const updatedAt = new Date().toISOString();

    // 10. Upsert everything into `user_signals`
    const { error: upsertError } = await supabase
      .from('user_signals')
      .upsert(
        {
          user_id: userId,
          date: dbDate,
          signals: generatedSignals,
          key_drivers: keyDrivers,
          executive_recommendation: executiveRecommendation,
          scenario_analysis: scenarioAnalysis,
          procurement_signal: procurementSignal,
          brent_price_at_gen: market.brent_current,
          updated_at: updatedAt,
        },
        { onConflict: 'user_id,date' }
      );

    if (upsertError) {
      throw new Error(`Failed to upsert user_signals: ${upsertError.message}`);
    }

    return NextResponse.json({
      success: true,
      user_id: userId,
      date: dbDate,
      signal_count: generatedSignals.length,
      signals: generatedSignals,
      key_drivers: keyDrivers,
      executive_recommendation: executiveRecommendation,
      scenario_analysis: scenarioAnalysis,
      procurement_signal: procurementSignal,
      cost_impact_amount: brentCostImpact,
      updated_at: updatedAt,
    });
  } catch (error) {
    console.error(`[signals/generate/${userId}] Error:`, error);
    return NextResponse.json(
      {
        error: 'Failed to generate user signals',
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}