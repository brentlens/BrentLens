import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Use the service_role key to bypass RLS for server-side cron writes
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Zod schema to validate Gemini's JSON output
const GeopoliticalEventSchema = z.object({
  name: z.string().min(1),
  severity: z.enum(['high', 'medium', 'low']),
  since: z.string().min(1),
  brent_impact_pct: z.coerce.number().min(0).max(100),
  resolution_timeline: z.string().min(1),
});

const GeopoliticalEventsArraySchema = z.array(GeopoliticalEventSchema).max(4);

export type GeopoliticalEvent = z.infer<typeof GeopoliticalEventSchema>;

const SEVERITY_RANK: Record<GeopoliticalEvent['severity'], number> = {
  high: 3,
  medium: 2,
  low: 1,
};

export async function POST(req: NextRequest) {
  // 1. Verify Cron Authorization
  // const authHeader = req.headers.get('authorization');
  // if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
  //   return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // }

  try {
    const now = new Date();
    // ISO YYYY-MM-DD format required for Postgres DATE column
    const dbDate = now.toISOString().split('T')[0];

    const promptDate = now.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

    const prompt = `Today's date: ${promptDate}

Search the web for active geopolitical events that are currently affecting global crude oil supply and prices.

Return a JSON array of up to 4 events. Each event must have:
- name: short event name (e.g. "Strait of Hormuz disruption")
- severity: "high" | "medium" | "low"
- since: approximate start date (e.g. "March 2026")
- brent_impact_pct: estimated % premium this event adds to Brent price (number only, e.g. 8)
- resolution_timeline: "none" | "unclear" | a quarter e.g. "Q2 2027"

Return only valid JSON. No explanation. No markdown. Example format:
[
  {
    "name": "Middle East supply disruption",
    "severity": "high",
    "since": "October 2026",
    "brent_impact_pct": 12,
    "resolution_timeline": "unclear"
  }
]

If no significant geopolitical events are affecting oil prices right now, return an empty array: []`;

    // 2. Call Gemini with Google Search Grounding
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        temperature: 0.1,
      },
    });

    const rawText = response.text?.trim() ?? '[]';
    // Strip markdown code fences if the model includes them despite instructions
    const cleanedJson = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

    // Parse and validate with Zod before touching the database
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(cleanedJson);
    } catch {
      console.error('[fetch-geopolitics] Invalid JSON from Gemini:', cleanedJson);
      return NextResponse.json(
        { error: 'Malformed JSON returned by model' },
        { status: 502 }
      );
    }

    const validation = GeopoliticalEventsArraySchema.safeParse(parsedJson);
    if (!validation.success) {
      console.error(
        '[fetch-geopolitics] Schema validation failed:',
        validation.error.flatten()
      );
      return NextResponse.json(
        {
          error: 'Model output failed schema validation',
          details: validation.error.flatten(),
        },
        { status: 422 }
      );
    }

    const activeEvents: GeopoliticalEvent[] = validation.data;

    // 3. Calculate derived Signal 3 & Signal 4 variables per BrentLens spec
    let primaryDriver = 'general market uncertainty';
    let pricePremiumTotal = 0;

    if (activeEvents.length > 0) {
      // Highest severity first; tie-break by highest brent_impact_pct
      const sortedEvents = [...activeEvents].sort((a, b) => {
        const rankDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
        if (rankDiff !== 0) return rankDiff;
        return b.brent_impact_pct - a.brent_impact_pct;
      });

      primaryDriver = sortedEvents[0].name;
      pricePremiumTotal = activeEvents.reduce(
        (sum, ev) => sum + ev.brent_impact_pct,
        0
      );
    }

    // 4. Upsert into Supabase `geopolitical_snapshots` matching on unique `date`
    const { data: snapshot, error: dbError } = await supabase
      .from('geopolitical_snapshots')
      .upsert(
        {
          date: dbDate,
          active_events: activeEvents,
          primary_driver: primaryDriver,
          price_premium_total: pricePremiumTotal,
        },
        { onConflict: 'date' }
      )
      .select()
      .single();

    if (dbError) {
      console.error('[fetch-geopolitics] Supabase upsert error:', dbError);
      return NextResponse.json(
        { error: 'Failed to save snapshot to database', details: dbError.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      date: dbDate,
      snapshot_id: snapshot.id,
      event_count: activeEvents.length,
      primary_driver: primaryDriver,
      price_premium_total: pricePremiumTotal,
      active_events: activeEvents,
    });
  } catch (error) {
    console.error('[fetch-geopolitics] Error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch or parse geopolitical events' },
      { status: 500 }
    );
  }
}