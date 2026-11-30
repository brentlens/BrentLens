import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { userId } = await params;

  try {
    const todayISO = new Date().toISOString().split('T')[0];

    // 1. Check today's cached payload in `user_signals`
    const { data: cachedRecord, error: dbError } = await supabase
      .from('user_signals')
      .select(
        'signals, key_drivers, executive_recommendation, scenario_analysis, procurement_signal, updated_at'
      )
      .eq('user_id', userId)
      .eq('date', todayISO)
      .maybeSingle();

    if (dbError) {
      throw new Error(`Cache lookup failed: ${dbError.message}`);
    }

    const hasCachedSignals =
      cachedRecord &&
      Array.isArray(cachedRecord.signals) &&
      cachedRecord.signals.length > 0;

    const hasCachedDrivers =
      cachedRecord &&
      Array.isArray(cachedRecord.key_drivers) &&
      cachedRecord.key_drivers.length > 0 &&
      Boolean(cachedRecord.executive_recommendation);

    const hasCachedScenarios =
      cachedRecord &&
      cachedRecord.scenario_analysis &&
      typeof cachedRecord.scenario_analysis === 'object' &&
      Boolean((cachedRecord.scenario_analysis as Record<string, unknown>).base) &&
      Boolean((cachedRecord.scenario_analysis as Record<string, unknown>).bear) &&
      Boolean((cachedRecord.scenario_analysis as Record<string, unknown>).bull);

    const hasCachedProcurement =
      cachedRecord &&
      cachedRecord.procurement_signal &&
      typeof cachedRecord.procurement_signal === 'object' &&
      Array.isArray(
        (cachedRecord.procurement_signal as Record<string, unknown>).actions
      ) &&
      (
        (cachedRecord.procurement_signal as Record<string, unknown>)
          .actions as unknown[]
      ).length > 0;

    if (
      hasCachedSignals &&
      hasCachedDrivers &&
      hasCachedScenarios &&
      hasCachedProcurement
    ) {
      return NextResponse.json({
        source: 'cache',
        date: todayISO,
        signal_count: cachedRecord.signals.length,
        signals: cachedRecord.signals,
        key_drivers: cachedRecord.key_drivers,
        executive_recommendation: cachedRecord.executive_recommendation,
        scenario_analysis: cachedRecord.scenario_analysis,
        procurement_signal: cachedRecord.procurement_signal,
        updated_at: cachedRecord.updated_at,
      });
    }

    // 2. Cache miss (or incomplete record) -> trigger on-demand generation
    const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(req.url).origin;

    const genRes = await fetch(`${baseUrl}/api/signals/generate/${userId}`, {
      method: 'POST',
      cache: 'no-store',
    });

    if (!genRes.ok) {
      const errBody = await genRes.text();
      throw new Error(
        `On-demand generation failed (${genRes.status}): ${errBody}`
      );
    }

    const generatedData = await genRes.json();

    return NextResponse.json({
      source: 'generated_on_demand',
      date: todayISO,
      signal_count: generatedData.signal_count,
      signals: generatedData.signals,
      key_drivers: generatedData.key_drivers,
      executive_recommendation: generatedData.executive_recommendation,
      scenario_analysis: generatedData.scenario_analysis,
      procurement_signal: generatedData.procurement_signal,
      updated_at: generatedData.updated_at ?? new Date().toISOString(),
    });
  } catch (error) {
    console.error(`[GET /api/signals/${userId}] Error:`, error);
    return NextResponse.json(
      {
        error: 'Failed to load user signals',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}