import { Type, Schema } from '@google/genai';

export interface ProcurementSignalData {
  urgency_banner: string;
  action_window_days: number;
  actions: string[];
  why_now: string;
}

export const PROCUREMENT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    urgency_banner: {
      type: Type.STRING,
      description:
        'One sentence explaining the action window and why it is shrinking or holding based on Brent momentum.',
    },
    action_window_days: {
      type: Type.INTEGER,
      description: 'Number of days in the action window.',
    },
    actions: {
      type: Type.ARRAY,
      description:
        '3 to 5 specific procurement actions ordered by urgency, ending with an internal team communication action.',
      items: {
        type: Type.STRING,
      },
    },
    why_now: {
      type: Type.STRING,
      description:
        'Max 2 factual sentences citing Brent % change, momentum, Shock Index, local lag days, pass-through rate, and sector sensitivity.',
    },
  },
  required: ['urgency_banner', 'action_window_days', 'actions', 'why_now'],
};

export interface ProcurementPromptInput {
  user_industry: string;
  user_country: string;
  user_currency: string;
  cost_impact_amount: number;
  action_window_days: number;
  brent_change_30d_pct: number;
  brent_momentum: string;
  shock_index: number;
  pass_through_rate_pct: number;
  local_lag_days_min: number;
  local_lag_days_max: number;
  sector_sensitivity: number;
  budget_risk_level: 'HIGH' | 'MEDIUM' | 'LOW';
  reserve_amount: number;
  surcharge_range: string;
  contracts_review_days: number;
}

export function buildProcurementPrompt(input: ProcurementPromptInput): string {
  const signedChange =
    input.brent_change_30d_pct >= 0
      ? `+${input.brent_change_30d_pct}`
      : `${input.brent_change_30d_pct}`;

  return `Generate a Procurement Action Signal for a decision-maker in the ${input.user_industry} industry based in ${input.user_country}.

Situation:
- Expected cost impact this month: ${input.user_currency} ${input.cost_impact_amount}
- Action window: ${input.action_window_days} days before full cost impact arrives
- Brent: ${signedChange}% over 30 days and ${input.brent_momentum}
- Shock Index: ${input.shock_index}/100
- Local fuel lag: Brent changes hit ${input.user_country} ${input.user_industry} fuel within ${input.local_lag_days_min}-${input.local_lag_days_max} days
- Pass-through rate: ${input.pass_through_rate_pct}% (how much of Brent's move hits local fuel prices)
- Sector sensitivity: ${input.sector_sensitivity}/100
- Budget risk: ${input.budget_risk_level}
- Suggested reserve: ${input.user_currency} ${input.reserve_amount}
- Suggested surcharge adjustment: ${input.surcharge_range} (if applicable to industry)
- Contracts to review: expiring within ${input.contracts_review_days} days

Field instructions:
- action_window_days: Return ${input.action_window_days}.
- urgency_banner: One sentence only. Always end with why the window is shrinking or holding, tied to "${input.brent_momentum}".
  - Example (accelerating): "Optimal action window before full cost impact arrives. Window shrinks as Brent accelerates."
  - Example (decelerating): "Cost impact is incoming but easing. Act this week to protect your budget."
  - Example (flat): "Cost impact is locked in. Act within ${input.action_window_days} days before it reaches your contracts."
- actions (3 to 5 items max, ordered most urgent first):
  - Each action must be specific to ${input.user_industry} operations in ${input.user_country}.
  - Include real numbers (${input.user_currency} amounts, %, or days)—no vague instructions.
  - Apply industry-specific action focus:
    - logistics: surcharge on customer quotes, budget reserve, freight contract review, finance notification
    - aviation: fuel hedging evaluation, ticket pricing review, treasury briefing, route cost reassessment
    - manufacturing: energy procurement contract review, production cost per unit recalculation, finance briefing, supplier negotiation
    - shipping: bunker fuel clause review, voyage profitability check, vessel operator notification, charter rate assessment
    - agriculture: equipment usage timing, harvest logistics cost review, seasonal demand overlay check
    - construction: project cost estimate update, equipment hire rate review, project manager notification, tender pricing adjustment
  - The final action must always be an internal communication step (notify finance, procurement, or relevant team).
- why_now (max 2 factual sentences, no fluff):
  - Must include Brent % change (${signedChange}%), momentum (${input.brent_momentum}), Shock Index (${input.shock_index}/100), local lag (${input.local_lag_days_min}-${input.local_lag_days_max} days), pass-through rate (${input.pass_through_rate_pct}%), and sector sensitivity (${input.sector_sensitivity}/100).
  - Format: "Brent ${signedChange}% over 30 days and ${input.brent_momentum}. ${input.user_country} ${input.user_industry} fuel follows within ${input.local_lag_days_min}-${input.local_lag_days_max} days at ${input.pass_through_rate_pct}% pass-through. ${input.user_industry} sensitivity ${input.sector_sensitivity}/100."`;
}

export function parseProcurementResponse(
  rawText: string,
  fallbackWindowDays: number
): ProcurementSignalData {
  const cleaned = rawText.replace(/```json|```/g, '').trim();
  const parsed = JSON.parse(cleaned);

  const actions = Array.isArray(parsed?.actions)
    ? parsed.actions
        .map((a: unknown) => String(a ?? '').trim())
        .filter(Boolean)
        .slice(0, 5)
    : [];

  return {
    urgency_banner: String(parsed?.urgency_banner ?? '').trim(),
    action_window_days: Number(
      parsed?.action_window_days ?? fallbackWindowDays
    ),
    actions,
    why_now: String(parsed?.why_now ?? '').trim(),
  };
}