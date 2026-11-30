
import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { supabase } from "../../../lib/supabaseClient";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY!,
});

type SignalType =
  | "brent_trend"
  | "fx_rate"
  | "volatility"
  | "geopolitical";

interface Profile {
  industry: string;
  country: string;
  currency: string;
  currencySymbol: string;
  monthlySpend: number;
  passThrough: number;
  sensitivity: number;
  costImpact: number;
  timeToImpact: number;
}

interface BrentTrend {
  brentCurrent: number;
  brent30dAgo: number;
  change30dPct: number;
  trendDirection: string;
  momentum: string;
}

interface FxRate {
  usdRateCurrent: number;
  usdRate30dAgo: number;
  rateDirection: string;
  fxCostAddPct: number;
  fxMonthlyImpact: number;
  alertThreshold: number;
}

interface Volatility {
  volatility30dPct: number;
  volatility12mAvgPct: number;
  volatilityLevel: string;
  volatilityDriver: string;
  forecastReliability: number;
  scenarioRangeLow: number;
  scenarioRangeHigh: number;
}

interface Geopolitical {
  activeEvents: {
    name: string;
    severity: "high" | "medium" | "low";
    since: string;
    brentImpactPct: number;
    resolutionTimeline: string;
  }[];
  primaryDriver: string;
  pricePremiumTotal: number;
  planningHorizon: string;
}

interface Signals {
  brentTrend: BrentTrend;
  fxRate?: FxRate;
  volatility: Volatility;
  geopolitical: Geopolitical;
}

interface RequestBody {
  userId: string;
  profile: Profile;
  signals: Signals;
}

interface GeneratedSignal {
  businessImpact: string;
  context: string;
  action: string;
}

interface SignalTask {
  type: SignalType;
  prompt: string;
  input: unknown;
}

// -----------------------------------------
// COMMON SYSTEM PROMPT
// -----------------------------------------

const SYSTEM_PROMPT = `
You are a fuel cost intelligence analyst writing for a global business audience.

Your job is to explain what a market signal means for ONE specific business,
based on their industry, country, and fuel spend.

Rules:
- Never write generic market commentary.
- Every sentence must connect to the user's business.
- Write in plain business English.
- No jargon, no passive voice.
- Business impact: 2-3 sentences maximum.
- Context: 3-4 sentences maximum, except where an individual
  signal specifies a different limit.
- Action: 1-2 sentences maximum.
- Always use the user's local currency symbol for cost figures.
- Audience: logistics manager, CFO, or operations director.
- Never say "it is important to note" or "it is worth mentioning."
- Tone: confident and direct, like a senior analyst briefing a client.
- Always write in the present tense.

Do not invent market facts or data.
Use only the information provided in the signal inputs.
If the provided information does not establish a fact, do not
present that fact as certain.
`;

// -----------------------------------------
// VALIDATION HELPER
// -----------------------------------------

function validateFields(
  object: unknown,
  fields: string[],
  section: string
): asserts object is Record<string, unknown> {

  if (
    !object ||
    typeof object !== "object" ||
    Array.isArray(object)
  ) {
    throw new Error(`Invalid ${section} object`);
  }

  const data = object as Record<string, unknown>;

  const missing = fields.filter(
    field =>
      data[field] === undefined ||
      data[field] === null ||
      data[field] === ""
  );

  if (missing.length > 0) {
    throw new Error(
      `Missing ${section} fields: ${missing.join(", ")}`
    );
  }
}

// -----------------------------------------
// GENERATE ALL SIGNALS IN ONE GEMINI CALL
// -----------------------------------------

async function generateAllSignals(
  tasks: SignalTask[]
): Promise<Record<string, GeneratedSignal>> {

  const expectedTypes = tasks.map(task => task.type);

  const combinedPrompt = `
${SYSTEM_PROMPT}

You must generate the following market signals for the
provided business.

${tasks.map(task => `
========================================
SIGNAL: ${task.type}
========================================

${task.prompt}
`).join("\n")}

STRICT OUTPUT RULES:

1. Return ONLY valid JSON.
2. Return one JSON object containing all requested signals.
3. Use the exact signal_type keys provided below.
4. Each signal must contain exactly three properties:
   - businessImpact
   - context
   - action
5. Do not omit any requested signal.
6. Do not include signals that were not requested.
7. Follow the sentence limits specified in each signal.
8. Do not invent market facts or data.
9. Use the provided business profile and market data.

Expected JSON structure:

${JSON.stringify(
    Object.fromEntries(
      expectedTypes.map(type => [
        type,
        {
          businessImpact: "string",
          context: "string",
          action: "string",
        },
      ])
    ),
    null,
    2
  )}
`;

  const result = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: combinedPrompt,
    config: {
      responseMimeType: "application/json",
    },
  });

  const response = JSON.parse(result.text || "{}");

  // Validate every requested signal before storing anything
  for (const type of expectedTypes) {

    const signal = response[type];

    if (
      !signal ||
      typeof signal.businessImpact !== "string" ||
      typeof signal.context !== "string" ||
      typeof signal.action !== "string" ||
      !signal.businessImpact.trim() ||
      !signal.context.trim() ||
      !signal.action.trim()
    ) {
      throw new Error(
        `Invalid Gemini response for ${type}`
      );
    }
  }

  return response;
}

// -----------------------------------------
// POST API
// -----------------------------------------

export async function POST(request: NextRequest) {

  try {

    if (!process.env.GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY is not configured");
    }

    const body = await request.json() as RequestBody;

    const { userId, profile, signals } = body;

    // -------------------------------------
    // 1. VALIDATE USER AND PROFILE
    // -------------------------------------

    if (
      typeof userId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)
    ) {
      return NextResponse.json(
        { error: "Invalid userId" },
        { status: 400 }
      );
    }

    validateFields(
      profile,
      [
        "industry",
        "country",
        "currency",
        "currencySymbol",
        "monthlySpend",
        "passThrough",
        "sensitivity",
        "costImpact",
        "timeToImpact",
      ],
      "profile"
    );

    const {
      industry,
      country,
      currency,
      currencySymbol,
      monthlySpend,
      passThrough,
      sensitivity,
      costImpact,
      timeToImpact,
    } = profile;

    if (!signals || typeof signals !== "object") {
      return NextResponse.json(
        { error: "Signals data is required" },
        { status: 400 }
      );
    }

    // -------------------------------------
    // 2. DETERMINE EXPECTED SIGNALS
    // -------------------------------------

    const expectedSignalTypes: SignalType[] = [
      "brent_trend",
      "volatility",
      "geopolitical",
    ];

    // Skip FX for USD-denominated businesses
    if (currency.toUpperCase() !== "USD") {
      expectedSignalTypes.splice(1, 0, "fx_rate");
    }

    // -------------------------------------
    // 3. CHECK DAILY CACHE
    // -------------------------------------

    // UTC date
    const today = new Date()
      .toISOString()
      .slice(0, 10);

    const {
      data: cachedSignals,
      error: fetchError,
    } = await supabase
      .from("brent_market_signals")
      .select("*")
      .eq("user_id", userId)
      .eq("generated_date", today)
      .in("signal_type", expectedSignalTypes);

    if (fetchError) {
      console.error("Cache fetch error:", fetchError);
      throw new Error("Failed to fetch cached signals");
    }

    // Map existing records by signal type
    const cachedByType = new Map(
      (cachedSignals || []).map(signal => [
        signal.signal_type,
        signal,
      ])
    );

    // Identify missing signals
    const missingSignalTypes = expectedSignalTypes.filter(
      type => !cachedByType.has(type)
    );

    // -------------------------------------
    // 4. RETURN IF ALL SIGNALS EXIST
    // -------------------------------------

    if (missingSignalTypes.length === 0) {

      const finalSignals = expectedSignalTypes.map(
        type => cachedByType.get(type)
      );

      return NextResponse.json({
        success: true,
        cached: true,
        totalGenerated: 0,
        totalReturned: finalSignals.length,
        signals: finalSignals,
      });
    }

    // -------------------------------------
    // 5. COMMON BUSINESS INFORMATION
    // -------------------------------------

    const common = `
Industry: ${industry}
Country: ${country}
Currency: ${currency}
Currency symbol: ${currencySymbol}
Monthly fuel spend: ${currencySymbol}${monthlySpend}
Pass-through: ${passThrough}
Sensitivity: ${sensitivity}
Projected cost impact: ${currencySymbol}${costImpact}
Time to impact: ${timeToImpact} days
`;

    // -------------------------------------
    // 6. CREATE SIGNAL PROMPTS
    // -------------------------------------

    const allTasks: SignalTask[] = [];

    // SIGNAL 1 - BRENT TREND

    allTasks.push({
      type: "brent_trend",
      input: {
        profile,
        signal: signals.brentTrend,
      },
      prompt: `
Generate a Brent Trend signal for a ${industry}
business operating in ${country}.

${common}

Data:
- Brent crude price today: $${signals.brentTrend.brentCurrent}
- Brent crude 30 days ago: $${signals.brentTrend.brent30dAgo}
- 30-day change: ${signals.brentTrend.change30dPct}%
- Trend direction: ${signals.brentTrend.trendDirection}
- Momentum: ${signals.brentTrend.momentum}
- Projected cost impact: ${currencySymbol}${costImpact}
- Time to impact: ${timeToImpact} days

BUSINESS_IMPACT:
2-3 sentences. Tell this business what this Brent move
will cost them, when, and whether it is getting better
or worse. Be specific.

CONTEXT:
3-4 sentences. Explain what drove the Brent move over
the last 30 days: supply side, demand side, or both.
Facts only.

ACTION:
1-2 sentences. One clear thing this business should
do in the next 7 days. Start with a verb.
`,
    });

    // SIGNAL 3 - USD EXCHANGE RATE

    if (currency.toUpperCase() !== "USD") {

      validateFields(
        signals.fxRate,
        [
          "usdRateCurrent",
          "usdRate30dAgo",
          "rateDirection",
          "fxCostAddPct",
          "fxMonthlyImpact",
          "alertThreshold",
        ],
        "fxRate"
      );

      const fx = signals.fxRate!;

      allTasks.push({
        type: "fx_rate",
        input: {
          profile,
          signal: fx,
        },
        prompt: `
Generate a USD/${currency} Exchange Rate signal for a
${industry} business in ${country}.

${common}

Data:
- Current USD/${currency} rate: ${fx.usdRateCurrent}
- Rate 30 days ago: ${fx.usdRate30dAgo}
- Direction: ${fx.rateDirection}
- Additional fuel cost from FX movement alone: +${fx.fxCostAddPct}%
- Monthly currency impact: ${currencySymbol}${fx.fxMonthlyImpact}
- Alert threshold: ${fx.alertThreshold}

Important context:
Crude oil is priced globally in USD.
Any business paying for fuel in a non-USD currency
absorbs both the Brent price move AND the exchange
rate move.

This signal isolates the FX component only.

BUSINESS_IMPACT:
2-3 sentences. Explain that beyond the Brent move,
this business is also absorbing an FX impact.
State the extra monthly cost clearly in their currency.

CONTEXT:
3-4 sentences. Explain the current USD strength/weakness,
what range USD/${currency} has been in, and what level
would meaningfully change their exposure.

ACTION:
1-2 sentences. Should they monitor, hedge, or adjust
pricing now? Be specific to their situation.
`,
      });
    }

    // SIGNAL 4 - MARKET VOLATILITY

    allTasks.push({
      type: "volatility",
      input: {
        profile,
        signal: signals.volatility,
      },
      prompt: `
Generate a Market Volatility signal for a ${industry}
business in ${country}.

${common}

Data:
- Current 30-day annualised volatility:
  ${signals.volatility.volatility30dPct}%
- 12-month average volatility:
  ${signals.volatility.volatility12mAvgPct}%
- Volatility level: ${signals.volatility.volatilityLevel}
- Primary driver: ${signals.volatility.volatilityDriver}
- BrentLens forecast reliability this month:
  ${signals.volatility.forecastReliability}%
- Business cost scenario range:
  ${currencySymbol}${signals.volatility.scenarioRangeLow} -
  ${currencySymbol}${signals.volatility.scenarioRangeHigh}

BUSINESS_IMPACT:
2-3 sentences. Tell this business what elevated/low
volatility means for THEIR planning. Connect it to
forecast reliability and scenario range.

CONTEXT:
3-4 sentences. Explain where volatility is relative
to historical norms, what is driving it, and whether
it is speculative or structural.

ACTION:
1-2 sentences. Should they plan for a range or anchor
to a base case? Give one specific planning instruction.
`,
    });

    // SIGNAL 6 - GEOPOLITICAL EVENTS

    validateFields(
      signals.geopolitical,
      [
        "activeEvents",
        "primaryDriver",
        "pricePremiumTotal",
        "planningHorizon",
      ],
      "geopolitical"
    );

    if (!Array.isArray(signals.geopolitical.activeEvents)) {
      throw new Error("activeEvents must be an array");
    }

    allTasks.push({
      type: "geopolitical",
      input: {
        profile,
        signal: signals.geopolitical,
      },
      prompt: `
Generate a Geopolitical Events signal for a ${industry}
business in ${country}.

${common}

Data:
- Active geopolitical events affecting oil supply:
  ${JSON.stringify(signals.geopolitical.activeEvents)}
- Primary driver: ${signals.geopolitical.primaryDriver}
- Estimated Brent price premium from all geopolitical
  factors combined: $${signals.geopolitical.pricePremiumTotal}/BBL
- Business cost impact from geopolitical premium:
  ${currencySymbol}${costImpact}
- Planning horizon: ${signals.geopolitical.planningHorizon}

BUSINESS_IMPACT:
2-3 sentences. Tell this business which geopolitical
event is the single biggest factor in its current
cost exposure. Quantify it. Explain whether to plan
for it to continue or resolve.

CONTEXT:
4-5 sentences. Explain the active events, what they
are doing to supply, and what resolution or
non-resolution would mean for Brent.
Be factual. No speculation about politics.

ACTION:
Exactly 2 sentences. What planning assumption should
this business use for the next quarter?
Give a concrete position, not "monitor the situation."
`,
    });

    // -------------------------------------
    // 7. FILTER ONLY MISSING SIGNALS
    // -------------------------------------

    const signalsToGenerate = allTasks.filter(
      task => missingSignalTypes.includes(task.type)
    );

    // -------------------------------------
    // 8. ONE GEMINI API CALL
    // -------------------------------------

    const aiResponse = await generateAllSignals(
      signalsToGenerate
    );

    // -------------------------------------
    // 9. PREPARE DATABASE RECORDS
    // -------------------------------------

    const generatedAt = new Date().toISOString();

    const generatedSignals = signalsToGenerate.map(task => {

      const result = aiResponse[task.type];

      return {
        user_id: userId,
        signal_type: task.type,
        generated_at: generatedAt,
        generated_date: today,
        business_impact: result.businessImpact,
        context: result.context,
        action: result.action,
        input_snapshot: task.input,
      };
    });

    // -------------------------------------
    // 10. STORE GENERATED SIGNALS
    // -------------------------------------

    const {
      data: insertedSignals,
      error: insertError,
    } = await supabase
      .from("brent_market_signals")
      .upsert(generatedSignals, {
        onConflict: "user_id,signal_type,generated_date",
      })
      .select();

    if (insertError) {
      console.error("Supabase insert error:", insertError);
      throw new Error("Failed to save generated signals");
    }

    // -------------------------------------
    // 11. COMBINE CACHED + NEW SIGNALS
    // -------------------------------------

    const finalSignalsMap = new Map(cachedByType);

    (insertedSignals || []).forEach(signal => {
      finalSignalsMap.set(signal.signal_type, signal);
    });

    // Maintain consistent signal ordering
    const signalOrder: SignalType[] = [
      "brent_trend",
      "fx_rate",
      "volatility",
      "geopolitical",
    ];

    const finalSignals = signalOrder
      .filter(type => expectedSignalTypes.includes(type))
      .map(type => finalSignalsMap.get(type))
      .filter(Boolean);

    // -------------------------------------
    // 12. FINAL RESPONSE
    // -------------------------------------

    return NextResponse.json({
      success: true,
      cached: false,
      partiallyCached: (cachedSignals?.length || 0) > 0,
      totalGenerated: insertedSignals?.length || 0,
      totalReturned: finalSignals.length,
      signals: finalSignals,
    });

  } catch (error: unknown) {

    console.error("Market signals API error:", error);

    const message =
      error instanceof Error
        ? error.message
        : "Failed to generate market signals";

    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
