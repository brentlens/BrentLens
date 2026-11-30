import { GeopoliticalEvent } from './prompts';

export type DriverVerdict = 'BEARISH' | 'BULLISH' | 'NEUTRAL' | 'ELEVATED';

export interface MarketDriverItem {
  name: string;
  verdict: DriverVerdict;
  card_text: string;
}

export const DRIVERS_SYSTEM_PROMPT = `You are BrentLens, an AI fuel cost intelligence assistant for businesses.
Rules:
Always write in plain English. No financial jargon.
Never say "as an AI" or refer to yourself as an assistant.
Always be specific use the exact numbers provided.
Write for this specific business in their specific industry. Not generic.
Keep it concise. No padding, no repetition.
Never make up data. Only use the variables provided.
Tone: direct, calm, professional. Like a trusted financial advisor.`;

export interface KeyDriversPromptInput {
  brent_current: number;
  change_30d_pct: number;
  momentum: string;
  geopolitical_events: GeopoliticalEvent[];
  fx_pair: string;
  fx_rate_current: number;
  fx_stability: 'stable' | 'volatile';
  fx_cost_add_pct: number;
  volatility_30d_pct: number;
  volatility_12m_avg_pct: number;
  forecast_reliability: number;
  cost_range_low: number;
  cost_range_high: number;
  user_currency: string;
  user_industry: string;
}

export function buildKeyDriversPrompt(input: KeyDriversPromptInput): string {
  const eventsJson =
    input.geopolitical_events.length > 0
      ? JSON.stringify(input.geopolitical_events)
      : '[]';

  return `You are a fuel cost analyst for BrentLens. Analyse the market variables below and generate the Key Market Drivers section for this user's Cost Outlook page.

Data:
Brent today: $${input.brent_current} (${input.change_30d_pct}% over 30 days, ${input.momentum})
Active geopolitical and supply events: ${eventsJson}
FX: ${input.fx_pair} at ${input.fx_rate_current} (${input.fx_stability}), adds ${input.fx_cost_add_pct}% to cost
30-day volatility: ${input.volatility_30d_pct}% vs ${input.volatility_12m_avg_pct}% 12-month avg
Forecast reliability: ${input.forecast_reliability}/100
Monthly cost range: ${input.user_currency} ${input.cost_range_low}-${input.cost_range_high}
User industry: ${input.user_industry}

Possible drivers to evaluate:
1. Geopolitical Events - only include if geopolitical_events array is not empty
2. USD / FX Rate - only include if fx_cost_add_pct is above 0.5%
3. Market Volatility - always evaluate this one
4. Refinery Capacity - only include if any event in geopolitical_events mentions refinery, supply disruption, or capacity
5. Brent Trend - only include if change_30d_pct is above +3% or below -3%

Your job:
1. Decide which drivers are actively relevant for this user right now
2. Classify each relevant driver as: BEARISH / BULLISH / NEUTRAL / ELEVATED
3. Write a 2-3 sentence card for each driver. Use the exact numbers provided. Write for a ${input.user_industry} operator, not a generic audience.

Verdict meaning:
BEARISH = this driver is pushing costs UP for the user
BULLISH = this driver is pushing costs DOWN for the user
ELEVATED = uncertainty or risk is high (use for volatility)
NEUTRAL = no meaningful directional impact right now

Rules:
Only include drivers worth the user's attention. Skip drivers where nothing meaningful is happening.
Min 2 drivers. Max 5 drivers.
Keep card text factual, present tense, no jargon.
Never mention OPEC by name fold any supply decision context into Geopolitical Events instead.
Return valid JSON only (no markdown fences, no commentary) in this exact format:
{
  "drivers": [
    {
      "name": "Strait of Hormuz",
      "verdict": "BEARISH",
      "card_text": "Partial closure continues. ~18-20% of global seaborne oil affected. No resolution timeline confirmed."
    },
    {
      "name": "Market Volatility",
      "verdict": "ELEVATED",
      "card_text": "30-day volatility at 28% vs 21% 12-month average. Reduces forecast reliability to 72%. Use the full cost range (${input.user_currency} ${input.cost_range_low}-${input.cost_range_high}) for budget planning."
    }
  ]
}`;
}

export function parseKeyDriversResponse(rawText: string): MarketDriverItem[] {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('Claude did not return valid JSON for Key Market Drivers');
  }

  const parsed = JSON.parse(jsonMatch[0]);
  const rawDrivers: any[] = Array.isArray(parsed?.drivers) ? parsed.drivers : [];

  const validVerdicts: DriverVerdict[] = [
    'BEARISH',
    'BULLISH',
    'NEUTRAL',
    'ELEVATED',
  ];

  return rawDrivers
    .filter(
      (d) =>
        d &&
        typeof d.name === 'string' &&
        typeof d.card_text === 'string' &&
        d.name.trim().length > 0 &&
        d.card_text.trim().length > 0
    )
    .map((d) => {
      const upperVerdict = String(d.verdict ?? 'NEUTRAL').toUpperCase().trim();
      const verdict: DriverVerdict = validVerdicts.includes(
        upperVerdict as DriverVerdict
      )
        ? (upperVerdict as DriverVerdict)
        : 'NEUTRAL';

      return {
        name: d.name.trim(),
        verdict,
        card_text: d.card_text.trim(),
      };
    })
    .slice(0, 5);
}

export interface ExecutiveRecommendationPromptInput {
  cost_impact_this_month: number;
  cost_direction: 'increase' | 'decrease';
  budget_risk_level: 'HIGH' | 'MEDIUM' | 'LOW';
  time_to_impact_days: number;
  drivers: MarketDriverItem[];
  user_currency: string;
  user_industry: string;
  reserve_amount: number;
  surcharge_range: string;
}

export function buildExecutiveRecommendationPrompt(
  input: ExecutiveRecommendationPromptInput
): string {
  const driverVerdictsJson = JSON.stringify({ drivers: input.drivers });

  return `You are a senior fuel cost advisor writing for a CFO or procurement head in ${input.user_industry}.

Situation:
Expected cost impact this month: ${input.user_currency} ${input.cost_impact_this_month} (${input.cost_direction})
Budget risk: ${input.budget_risk_level}
Time before this hits contracts: ${input.time_to_impact_days} days
Key drivers: ${driverVerdictsJson}
Suggested budget reserve: ${input.user_currency} ${input.reserve_amount}
Suggested surcharge adjustment: ${input.surcharge_range}

Write ONE Executive Recommendation paragraph (3-4 sentences max).
Rules:
Lead with the most urgent action and the deadline (use ${input.time_to_impact_days} days).
Include a specific number surcharge %, reserve amount, or cost figure.
End with a framing line that helps the user explain this to their board or finance team.
Example ending: "this is a market-driven variance, not an operational failure."
Do NOT use bullet points. Write as one flowing paragraph.
Tone: confident, calm, senior advisor. Not alarming.
Never mention OPEC by name.
Return plain text only. No JSON wrapper.`;
}

export function parseExecutiveRecommendationResponse(rawText: string): string {
  return rawText
    .replace(/^```[\s\S]*?\n/i, '')
    .replace(/\s*```$/i, '')
    .replace(/^\*+|\*+$/g, '')
    .replace(/\s*\n+\s*/g, ' ')
    .trim();
}