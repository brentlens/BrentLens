export interface ProcurementSignalData {
  urgency_banner: string;
  action_window_days: number;
  actions: string[];
  why_now: string;
}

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

  return `You are a senior procurement advisor for BrentLens, writing for a decision-maker in the ${input.user_industry} industry based in ${input.user_country}.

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

Generate the Procurement Action Signal in this exact JSON format (no markdown fences, no commentary):
{
  "urgency_banner": "One sentence explaining the action window and why it's shrinking or stable.",
  "action_window_days": ${input.action_window_days},
  "actions": [
    "Action 1 - specific, with a number or deadline where possible",
    "Action 2 - specific, with a number or deadline where possible",
    "Action 3 - specific, with a number or deadline where possible",
    "Action 4 - specific, with a number or deadline where possible"
  ],
  "why_now": "2-3 sentences explaining the data behind the urgency: Brent move, Shock Index, lag, pass-through rate, sector sensitivity."
}

Rules for actions:
- Write 3-5 actions. No more.
- Each action must be specific to ${input.user_industry} operations in ${input.user_country}.
- Include real numbers: ${input.user_currency} amounts, %, days - not vague instructions.
- Order by urgency: most time-sensitive action first.
- Industry-specific action logic:
  - logistics -> surcharge on customer quotes, budget reserve, freight contract review, finance notification
  - aviation -> fuel hedging evaluation, ticket pricing review, treasury briefing, route cost reassessment
  - manufacturing -> energy procurement contract review, production cost per unit recalculation, finance briefing, supplier negotiation
  - shipping -> bunker fuel clause review, voyage profitability check, vessel operator notification, charter rate assessment
  - agriculture -> equipment usage timing, harvest logistics cost review, seasonal demand overlay check
  - construction -> project cost estimate update, equipment hire rate review, project manager notification, tender pricing adjustment
- Last action should always be an internal communication action (notify finance / procurement / relevant team).

Rules for why_now:
- Always include: Brent % change + momentum, Shock Index, local lag days, pass-through rate, sector sensitivity score.
- Write as 2 sentences max. Factual, no fluff.
- Format: "Brent [change] over 30 days and [momentum]. [Country] [industry] fuel follows within [lag] days at [pass-through]% pass-through. [Industry] sensitivity [score]/100 - [rank among sectors if HIGH]."

Rules for urgency_banner:
- One sentence only.
- Always end with why the window is shrinking or holding: tie it to momentum.
- Example (accelerating): "Optimal action window before full cost impact arrives. Window shrinks as Brent accelerates."
- Example (decelerating): "Cost impact is incoming but easing. Act this week to protect your budget."
- Example (flat): "Cost impact is locked in. Act within ${input.action_window_days} days before it reaches your contracts."`;
}

export function parseProcurementResponse(
  rawText: string,
  fallbackWindowDays: number
): ProcurementSignalData {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error(
      'Claude did not return valid JSON for Procurement Action Signal'
    );
  }

  const parsed = JSON.parse(jsonMatch[0]);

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