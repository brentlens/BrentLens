import { Type, Schema } from '@google/genai';
import { GeopoliticalEvent } from './prompts';

export type ScenarioType = 'base' | 'bear' | 'bull';

export interface ScenarioContent {
  trigger_conditions: string;
  recommended_action: string;
}

export type ScenarioAnalysisMap = Record<ScenarioType, ScenarioContent>;

export const SCENARIO_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    trigger_conditions: {
      type: Type.STRING,
      description:
        '2-3 short, factual, present-tense sentences describing what market events must occur for Brent to reach the target price.',
    },
    recommended_action: {
      type: Type.STRING,
      description:
        '3-4 short, punchy action phrases separated by periods (no bullet points), including at least one specific figure (%, currency amount, or days).',
    },
  },
  required: ['trigger_conditions', 'recommended_action'],
};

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

  return `Generate a ${input.scenario_type} fuel cost scenario analysis where Brent reaches $${input.brent_target}.

Current market context:
- Active geopolitical events: ${eventNames}
- OPEC+ stance: ${input.opec_current_stance}
- Demand outlook: ${input.demand_outlook}

User profile:
- Industry: ${input.user_industry}
- Country: ${input.user_country}
- Currency: ${input.user_currency}
- Cost impact in this scenario: ${input.user_currency} ${input.cost_impact}
- Budget reserve suggestion: ${input.user_currency} ${input.reserve_amount}
- Contracts expiring within: ${input.contracts_review_days} days

Field instructions:
- trigger_conditions: 2-3 short, present-tense sentences explaining what market events must happen for Brent to reach $${input.brent_target}. Reference the actual active events where relevant—do not invent geopolitical events.
- recommended_action: 3-4 short action phrases separated by periods (no bullet points), specific to ${input.user_industry}, including at least one exact number (%, ${input.user_currency} amount, or days). CFO-readable in 5 seconds.

Scenario rules:
- base: Trigger conditions describe continuation of the current status quo. Actions are proactive but not urgent.
- bear: Trigger conditions describe escalation of current risks. Actions are defensive and urgent.
- bull: Trigger conditions describe resolution of current risks. Actions are opportunistic (lock in low rates, delay purchases).

Industry action focus (apply to recommended_action):
- logistics: surcharge adjustment, budget reserve, contract review, finance notification
- aviation: hedging, route pricing, treasury briefing, unhedged purchase pause
- manufacturing: energy contract review, production cost update, supplier negotiation, finance briefing
- shipping: bunker clause review, voyage profitability check, spot booking pause, operator notification
- agriculture: equipment timing, logistics cost review, spot purchase timing
- construction: project estimate update, tender pricing, equipment hire rate review`;
}

export function parseScenarioResponse(rawText: string): ScenarioContent {
  const cleaned = rawText.replace(/```json|```/g, '').trim();
  const parsed = JSON.parse(cleaned);

  return {
    trigger_conditions: String(parsed?.trigger_conditions ?? '').trim(),
    recommended_action: String(parsed?.recommended_action ?? '').trim(),
  };
}