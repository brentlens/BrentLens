import { Type, Schema } from '@google/genai';
import { formatCurrency } from '../math';

export interface GeopoliticalEvent {
  name: string;
  severity: 'high' | 'medium' | 'low';
  since: string;
  brent_impact_pct: number;
  resolution_timeline: string;
}

export interface ParsedSignal {
  signal_type: 'brent_trend' | 'fx_rate' | 'market_volatility' | 'geopolitical_events';
  business_impact: string;
  context: string;
  action: string;
  tag: string;
}

export const SYSTEM_PROMPT = `You are BrentLens, an AI fuel cost intelligence advisor for businesses.
Rules:
- Always write in plain English with zero financial jargon.
- Never say "as an AI" or refer to yourself as an assistant.
- Be specific: use the exact numbers provided. Never round unless the difference is less than 0.1.
- Write directly from the perspective of this specific business in their country and industry.
- Keep each field concise. No padding, no repetition.
- Never fabricate data. Rely strictly on the variables provided.
- Tone: direct, calm, professional—like a trusted financial advisor, not a news anchor.`;

// Native Gemini schema guaranteeing exact JSON keys
export const SIGNAL_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    business_impact: {
      type: Type.STRING,
      description: '2-3 concise sentences explaining the direct cost impact on this specific business.',
    },
    context: {
      type: Type.STRING,
      description: '2-4 concise sentences explaining what is driving this metric and whether it will persist.',
    },
    action: {
      type: Type.STRING,
      description: '2-3 short, actionable phrases tailored to this business and industry.',
    },
    tag: {
      type: Type.STRING,
      description: 'The exact classification tag requested in the prompt.',
    },
  },
  required: ['business_impact', 'context', 'action', 'tag'],
};

export function parseGeminiSignal(
  signalType: ParsedSignal['signal_type'],
  rawText: string
): ParsedSignal {
  try {
    const cleaned = rawText.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(cleaned);
    return {
      signal_type: signalType,
      business_impact: String(parsed.business_impact ?? '').trim(),
      context: String(parsed.context ?? '').trim(),
      action: String(parsed.action ?? '').trim(),
      tag: String(parsed.tag ?? '').trim().toLowerCase(),
    };
  } catch {
    return {
      signal_type: signalType,
      business_impact: '',
      context: '',
      action: '',
      tag: '',
    };
  }
}

export function buildSignal1Prompt(vars: {
  industry: string;
  country: string;
  brent_current: number;
  brent_30d_ago: number;
  change_30d_pct: number;
  trend_direction: 'rising' | 'falling' | 'stable';
  momentum: 'accelerating' | 'plateauing' | 'reversing' | any;
  currency_symbol: string;
  cost_impact: number;
  time_to_impact: number;
}) {
  const formattedImpact = formatCurrency(vars.currency_symbol, vars.cost_impact);
  const formattedChange =
    vars.change_30d_pct > 0
      ? `+${vars.change_30d_pct}%`
      : `${vars.change_30d_pct}%`;

  return `Generate a Brent Trend signal for a ${vars.industry} business operating in ${vars.country}.

Data:
- Brent crude price today: $${vars.brent_current}
- Brent crude 30 days ago: $${vars.brent_30d_ago}
- 30-day change: ${formattedChange} (${vars.trend_direction}, ${vars.momentum})
- Projected monthly cost impact: ${formattedImpact}
- Time to impact: ${vars.time_to_impact} days

Output JSON instructions:
- business_impact: 2-3 sentences explaining what this Brent move means for their fuel costs in simple terms. State the projected cost change clearly in ${vars.currency_symbol} and whether costs are getting better or worse.
- context: 2-3 sentences explaining what is driving this trend (demand, supply, or speculation) and whether it is likely to continue or reverse. No jargon.
- action: 2-3 short, practical action phrases specific to a ${vars.industry} business right now.
- tag: Must be exactly one of: "rising", "falling", or "stable" (matching "${vars.trend_direction}").`;
}

export function buildSignal2Prompt(vars: {
  user_currency: string;
  industry: string;
  country: string;
  usd_rate_current: number;
  usd_rate_30d_ago: number;
  rate_direction: 'strengthening_usd' | 'weakening_usd' | 'stable';
  fx_cost_add_pct: number;
  currency_symbol: string;
  fx_monthly_impact: number;
  alert_threshold: number;
}) {
  return `Generate a USD/${vars.user_currency} Exchange Rate signal for a ${vars.industry} business in ${vars.country}.

Data:
- Current USD/${vars.user_currency} rate: ${vars.usd_rate_current}
- Rate 30 days ago: ${vars.usd_rate_30d_ago}
- Direction: ${vars.rate_direction}
- Additional fuel cost from FX movement alone: +${vars.fx_cost_add_pct}%
- Monthly currency impact in ${vars.user_currency}: ${vars.currency_symbol}${vars.fx_monthly_impact}
- Alert threshold: ${vars.alert_threshold}
- Context note: Crude oil is priced globally in USD. Paying for fuel in ${vars.user_currency} absorbs both the Brent price move AND the exchange rate move. Isolate the FX component only.

Output JSON instructions:
- business_impact: 2-3 sentences explaining that beyond the Brent move, this business absorbs an FX impact. State the extra monthly cost clearly in ${vars.currency_symbol} and whether this makes their situation better or worse.
- context: 2-3 sentences explaining what is driving the USD move, whether it is a short-term fluctuation or structural shift, and what to watch.
- action: 2-3 short, practical action phrases to reduce FX exposure for a ${vars.industry} business.
- tag: Must be exactly one of: "strengthening_usd", "weakening_usd", or "stable" (matching "${vars.rate_direction}").`;
}

export function buildSignal3Prompt(vars: {
  industry: string;
  country: string;
  volatility_30d_pct: number;
  volatility_12m_avg_pct: number;
  volatility_level: 'low' | 'normal' | 'elevated' | 'extreme' | any;
  volatility_driver: string;
  forecast_reliability: number;
  currency_symbol: string;
  scenario_range_low: number;
  scenario_range_high: number;
}) {
  return `Generate a Market Volatility signal for a ${vars.industry} business in ${vars.country}.

Data:
- Current 30-day annualised volatility: ${vars.volatility_30d_pct}%
- 12-month average volatility: ${vars.volatility_12m_avg_pct}%
- Volatility level: ${vars.volatility_level}
- Primary driver: ${vars.volatility_driver}
- BrentLens forecast reliability this month: ${vars.forecast_reliability}%
- Cost scenario range: ${vars.currency_symbol}${vars.scenario_range_low} to ${vars.currency_symbol}${vars.scenario_range_high}

Output JSON instructions:
- business_impact: 2-3 sentences explaining what ${vars.volatility_level} volatility means for their budget planning, connecting the ${vars.forecast_reliability}% forecast reliability score and the ${vars.currency_symbol}${vars.scenario_range_low}–${vars.currency_symbol}${vars.scenario_range_high} scenario range. Do not define what volatility is.
- context: 3-4 sentences comparing current volatility to the 12-month average (${vars.volatility_12m_avg_pct}%), what is driving it, and whether it is speculative or structural.
- action: 2-3 short, specific action phrases (e.g., whether to lock in prices now, wait, hedge, or widen their budget buffer).
- tag: Must be exactly one of: "low", "normal", "elevated", or "extreme" (matching "${vars.volatility_level}").`;
}

export function buildSignal4Prompt(vars: {
  industry: string;
  country: string;
  active_events: GeopoliticalEvent[];
  primary_driver: string;
  price_premium_total: number;
  currency_symbol: string;
  cost_impact: number;
  planning_horizon: string;
}) {
  return `Generate a Geopolitical Events signal for a ${vars.industry} business in ${vars.country}.

Data:
- Active geopolitical events affecting oil supply: ${JSON.stringify(vars.active_events)}
- Primary driver: ${vars.primary_driver}
- Estimated Brent price premium from all geopolitical factors combined: $${vars.price_premium_total}/BBL
- Business cost impact from geopolitical premium: ${vars.currency_symbol}${vars.cost_impact}
- Planning horizon: ${vars.planning_horizon}

Output JSON instructions:
- business_impact: 2-3 sentences identifying the single biggest geopolitical event in their current cost exposure, quantifying the ${vars.currency_symbol}${vars.cost_impact} impact, and stating whether to plan for it to continue or resolve within ${vars.planning_horizon}.
- context: 3-4 sentences summarizing the active events, their severity, and what needs to happen for prices to normalise. Be factual, not alarmist.
- action: 2-3 short, practical action phrases focused on their ${vars.planning_horizon} planning window.
- tag: Return "${vars.primary_driver}".`;
}