import { Type, Schema } from '@google/genai';
import { GeopoliticalEvent } from './prompts';

export type DriverVerdict = 'BEARISH' | 'BULLISH' | 'NEUTRAL' | 'ELEVATED';

export interface MarketDriverItem {
  name: string;
  verdict: DriverVerdict;
  card_text: string;
}

export const DRIVERS_SYSTEM_PROMPT = `You are BrentLens, an AI fuel cost intelligence advisor for businesses.
Rules:
- Always write in plain English with zero financial jargon.
- Never say "as an AI" or refer to yourself as an assistant.
- Be specific: use the exact numbers provided.
- Write directly for this specific business in their industry—never generic.
- Keep it concise. No padding, no repetition.
- Never fabricate data. Rely strictly on the variables provided.
- Tone: direct, calm, professional—like a trusted financial advisor.`;

export const KEY_DRIVERS_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    drivers: {
      type: Type.ARRAY,
      description: '2 to 5 active market drivers relevant to this operator.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: 'Short driver title (e.g., "Strait of Hormuz", "Market Volatility").',
          },
          verdict: {
            type: Type.STRING,
            enum: ['BEARISH', 'BULLISH', 'NEUTRAL', 'ELEVATED'],
            description:
              'BEARISH = costs UP, BULLISH = costs DOWN, ELEVATED = high risk/uncertainty, NEUTRAL = minimal impact.',
          },
          card_text: {
            type: Type.STRING,
            description:
              '2-3 factual, present-tense sentences tailored to the user industry with exact figures.',
          },
        },
        required: ['name', 'verdict', 'card_text'],
      },
    },
  },
  required: ['drivers'],
};

export const EXEC_RECOMMENDATION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    recommendation: {
      type: Type.STRING,
      description:
        'One flowing executive recommendation paragraph (3-4 sentences max), no bullet points.',
    },
  },
  required: ['recommendation'],
};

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

  return `Analyse the market variables below and generate the Key Market Drivers section for this user's Cost Outlook page.

Data:
- Brent today: $${input.brent_current} (${input.change_30d_pct}% over 30 days, ${input.momentum})
- Active geopolitical and supply events: ${eventsJson}
- FX: ${input.fx_pair} at ${input.fx_rate_current} (${input.fx_stability}), adds ${input.fx_cost_add_pct}% to cost
- 30-day volatility: ${input.volatility_30d_pct}% vs ${input.volatility_12m_avg_pct}% 12-month avg
- Forecast reliability: ${input.forecast_reliability}/100
- Monthly cost range: ${input.user_currency} ${input.cost_range_low}-${input.cost_range_high}
- User industry: ${input.user_industry}

Candidate drivers to evaluate:
1. Geopolitical Events — include only if geopolitical_events is non-empty.
2. USD / FX Rate — include only if fx_cost_add_pct is above 0.5%.
3. Market Volatility — always evaluate this driver.
4. Refinery Capacity — include only if an event in geopolitical_events mentions refinery, supply disruption, or capacity.
5. Brent Trend — include only if change_30d_pct is above +3% or below -3%.

Instructions:
1. Select only drivers actively relevant right now (min 2, max 5 drivers).
2. Classify each driver's verdict:
   - BEARISH = pushing fuel costs UP for the user
   - BULLISH = pushing fuel costs DOWN for the user
   - ELEVATED = high uncertainty or risk (use for volatility)
   - NEUTRAL = no meaningful directional impact right now
3. Write a 2-3 sentence card_text for each driver using exact figures, present tense, no jargon, written specifically for a ${input.user_industry} operator.
4. Never mention OPEC by name—fold any supply decision context into Geopolitical Events instead.`;
}

export function parseKeyDriversResponse(rawText: string): MarketDriverItem[] {
  const cleaned = rawText.replace(/```json|```/g, '').trim();
  const parsed = JSON.parse(cleaned);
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

  return `Write ONE Executive Recommendation paragraph (3-4 sentences max) for a CFO or procurement head in ${input.user_industry}.

Situation:
- Expected cost impact this month: ${input.user_currency} ${input.cost_impact_this_month} (${input.cost_direction})
- Budget risk: ${input.budget_risk_level}
- Time before this hits contracts: ${input.time_to_impact_days} days
- Key drivers: ${driverVerdictsJson}
- Suggested budget reserve: ${input.user_currency} ${input.reserve_amount}
- Suggested surcharge adjustment: ${input.surcharge_range}

Rules:
- Lead with the most urgent action and the deadline (${input.time_to_impact_days} days).
- Include at least one specific figure: surcharge %, reserve amount (${input.user_currency} ${input.reserve_amount}), or cost impact (${input.user_currency} ${input.cost_impact_this_month}).
- End with a board-ready framing line explaining that this is a market-driven variance, not an operational failure.
- Write as one flowing paragraph (no bullet points, no line breaks).
- Tone: confident, calm, senior advisor—never alarmist.
- Never mention OPEC by name.`;
}

export function parseExecutiveRecommendationResponse(rawText: string): string {
  const cleaned = rawText.replace(/```json|```/g, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (typeof parsed?.recommendation === 'string') {
      return parsed.recommendation.replace(/\s*\n+\s*/g, ' ').trim();
    }
  } catch {
    // Fallback if plain text is returned
  }
  return cleaned
    .replace(/^\*+|\*+$/g, '')
    .replace(/\s*\n+\s*/g, ' ')
    .trim();
}