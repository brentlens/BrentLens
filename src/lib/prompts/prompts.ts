import { formatCurrency } from "../math";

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
  tag:string;
}

export const SYSTEM_PROMPT = `You are BrentLens, an AI fuel cost intelligence assistant for businesses.
Rules:
Always write in plain English. No financial jargon.
Never say "as an AI" or refer to yourself as an assistant.
Always be specific: use the exact numbers provided. Never round unless the difference is less than 0.1.
Always write from the perspective of this specific business in their specific country and industry.
Keep each section concise. No padding, no repetition.
Never make up data. Only use the variables provided.
Tone: direct, calm, professional. Like a trusted financial advisor, not a news anchor.`;

export function parseClaudeSignal(
  signalType: ParsedSignal['signal_type'],
  rawText: string
): ParsedSignal {
  const text = rawText.replace(/\r\n/g, '\n').trim();

  const impactMatch = text.match(
    /\*{0,2}BUSINESS[_ ]IMPACT:?\*{0,2}\s*([\s\S]*?)(?=\n\s*\*{0,2}CONTEXT:?\*{0,2}|$)/i
  );
  const contextMatch = text.match(
    /\*{0,2}CONTEXT:?\*{0,2}\s*([\s\S]*?)(?=\n\s*\*{0,2}ACTION:?\*{0,2}|$)/i
  );
  const actionMatch = text.match(
    /\*{0,2}ACTION:?\*{0,2}\s*([\s\S]*?)(?=\n\s*\*{0,2}TAG:?\*{0,2}|$)/i
  );
  const tagMatch = text.match(/\*{0,2}TAG:?\*{0,2}\s*([^\n*]+)/i);

  const clean = (str?: string) =>
    (str ?? '')
      .replace(/^\*+\s*/, '')
      .replace(/\s*\*+$/, '')
      .trim();

  return {
    signal_type: signalType,
    business_impact: clean(impactMatch?.[1]),
    context: clean(contextMatch?.[1]),
    action: clean(actionMatch?.[1]),
    tag: clean(tagMatch?.[1]).toLowerCase(),
  };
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
Brent crude price today: $${vars.brent_current}
Brent crude 30 days ago: $${vars.brent_30d_ago}
30-day change: ${formattedChange} % (${vars.trend_direction}, ${vars.momentum})
This business's projected cost impact:  ${formattedImpact}
Time to impact: ${vars.time_to_impact} days

Return exactly 4 sections:
BUSINESS_IMPACT: [2-3 sentences. Tell this business what this Brent move means for their fuel costs in simple terms. State the projected cost change clearly in ${vars.currency_symbol}. Tell them whether it is getting better or worse.]
CONTEXT: [2-3 sentences. Explain what is driving this trend is it demand, supply, speculation? Is this trend likely to continue or reverse? No jargon.]
ACTION: [2-3 short action phrases. What should this business do right now based on this trend? Be specific to their industry.]
TAG: the direction of trend one from ('rising' | 'falling' | 'stable')
`;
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
Current USD/${vars.user_currency} rate: ${vars.usd_rate_current}
Rate 30 days ago: ${vars.usd_rate_30d_ago}
Direction: ${vars.rate_direction}
Additional fuel cost from FX movement alone: +${vars.fx_cost_add_pct}%
Monthly currency impact in ${vars.user_currency}: ${vars.currency_symbol}${vars.fx_monthly_impact}
Alert threshold: ${vars.alert_threshold}
Important context: Crude oil is priced globally in USD. Any business paying for fuel in a non-USD currency absorbs both the Brent price move AND the exchange rate move. This signal isolates the FX component only.

Return exactly 3 sections:
BUSINESS_IMPACT: [2-3 sentences. Explain that beyond the Brent move, this business is absorbing an FX impact. State the extra monthly cost clearly in ${vars.currency_symbol}. Tell them if this is making their situation better or worse.]
CONTEXT: [2-3 sentences. What is driving the USD move? Is this a short-term fluctuation or a structural shift? What should they watch?]
ACTION: [2-3 short action phrases. What can this business do to reduce their FX exposure? Be practical.]
TAG: the direction of rate one from ('strengthening_usd' | 'weakening_usd' | 'stable')
`;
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
Current 30-day annualised volatility: ${vars.volatility_30d_pct}%
12-month average volatility: ${vars.volatility_12m_avg_pct}%
Volatility level: ${vars.volatility_level}
Primary driver: ${vars.volatility_driver}
BrentLens forecast reliability this month: ${vars.forecast_reliability}%
This business's cost scenario range: ${vars.currency_symbol}${vars.scenario_range_low} to ${vars.currency_symbol}${vars.scenario_range_high}

Return exactly 3 sections:
BUSINESS_IMPACT: [2-3 sentences. Tell this business what elevated/low volatility means for THEIR planning. Connect it to the forecast reliability score and scenario range. Do not explain what volatility is they know. Explain what it means for their decisions.]
CONTEXT: [3-4 sentences. Where is volatility relative to historical norms, what is driving it, and is it speculative or structural?]
ACTION: [2-3 short action phrases. Should they lock in prices now, wait, hedge, or widen their budget buffer? Be specific.]
TAG: the level of volatility one from ('low' | 'normal' | 'elevated' | 'extreme')
`;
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
Active geopolitical events affecting oil supply: ${JSON.stringify(vars.active_events)}
Primary driver: ${vars.primary_driver}
Estimated Brent price premium from all geopolitical factors combined: $${vars.price_premium_total}/BBL
This business's cost impact from geopolitical premium: ${vars.currency_symbol}${vars.cost_impact}
Planning horizon: ${vars.planning_horizon}

Return exactly 3 sections:
BUSINESS_IMPACT: [2-3 sentences. Tell this business which geopolitical event is the single biggest factor in their current cost exposure. Quantify it. Tell them whether to plan for it to continue or resolve.]
CONTEXT: [3-4 sentences. What are the active events, how serious are they, and what would need to happen for prices to normalise? Be factual, not alarmist.]
ACTION: [2-3 short action phrases. What should this business do given this geopolitical risk? Focus on their planning window.]
TAG: primary driver passed in data
`;
}