import { GeopoliticalEvent } from './prompts';

export type ScenarioType = 'base' | 'bear' | 'bull';

export interface ScenarioContent {
  trigger_conditions: string;
  recommended_action: string;
}

export type ScenarioAnalysisMap = Record<ScenarioType, ScenarioContent>;

export interface ScenarioPromptInput {
  scenario_type: ScenarioType;
  brent_target: number;
  active_geopolitical_events: GeopoliticalEvent[];
  opec_current_stance: string;
  demand_outlook: 'rising' | 'steady' | 'softening';
  user_industry: string;
  user_country: string;
  user_currency: string;
  cost_impact: number;
  reserve_amount: number;
  contracts_review_days: number;
}

export function buildScenarioPrompt(input: ScenarioPromptInput): string {
  const eventNames =
    input.active_geopolitical_events.length > 0
      ? JSON.stringify(input.active_geopolitical_events.map((e) => e.name))
      : '[]';

  return `You are a fuel cost scenario analyst for BrentLens.
You are writing for a ${input.scenario_type} scenario where Brent reaches $${input.brent_target}.

Current market context:
Active geopolitical events: ${eventNames}
OPEC+ stance: ${input.opec_current_stance}
Demand outlook: ${input.demand_outlook}

User profile:
- Industry: ${input.user_industry}
- Country: ${input.user_country}
- Currency: ${input.user_currency}
- Cost impact in this scenario: ${input.user_currency} ${input.cost_impact}
- Budget reserve suggestion: ${input.user_currency} ${input.reserve_amount}
- Contracts expiring within: ${input.contracts_review_days} days

Generate both fields in this exact JSON format (no markdown fences, no extra text):
{
  "trigger_conditions": "2-3 short sentences. What market events would need to happen for Brent to reach $${input.brent_target}. Reference the actual active events where relevant. Present tense.",
  "recommended_action": "3-4 short action phrases separated by periods. Specific to ${input.user_industry}. Include a number (%, ${input.user_currency} amount, or days) in at least one action. No bullet points - short punchy phrases only."
}

Scenario rules:
- base -> Trigger conditions describe continuation of current status quo. Actions are proactive but not urgent.
- bear -> Trigger conditions describe escalation of current risks. Actions are defensive and urgent.
- bull -> Trigger conditions describe resolution of current risks. Actions are opportunistic: lock in low rates, delay purchases.

Industry action rules (apply to recommended_action):
- logistics -> surcharge adjustment, budget reserve, contract review, finance notification
- aviation -> hedging, route pricing, treasury briefing, unhedged purchase pause
- manufacturing -> energy contract review, production cost update, supplier negotiation, finance briefing
- shipping -> bunker clause review, voyage profitability check, spot booking pause, operator notification
- agriculture -> equipment timing, logistics cost review, spot purchase timing
- construction -> project estimate update, tender pricing, equipment hire rate review

Keep trigger_conditions factual and grounded in the actual events provided - do not invent geopolitical events.
Keep recommended_action to 3-4 phrases max. Short. CFO-readable in 5 seconds.`;
}

export function parseScenarioResponse(rawText: string): ScenarioContent {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('Claude did not return valid JSON for Scenario Analysis');
  }

  const parsed = JSON.parse(jsonMatch[0]);

  return {
    trigger_conditions: String(parsed?.trigger_conditions ?? '').trim(),
    recommended_action: String(parsed?.recommended_action ?? '').trim(),
  };
}