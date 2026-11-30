/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { computeSummaryStats, ImpactHistoryRow } from '@/lib/impactHistory';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId');
    const range = searchParams.get('range') || 'all'; // '3m' | '6m' | 'all'

    if (!userId) {
      return NextResponse.json(
        { error: 'userId is required' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from('impact_history')
      .select('*')
      .eq('user_id', userId)
      .order('month', { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const allRows = (data ?? []) as ImpactHistoryRow[];
    const allCompleted = allRows.filter((r) => r.status === 'complete');

    let filteredCompleted = allCompleted;
    if (range === '3m') {
      filteredCompleted = allCompleted.slice(0, 3);
    } else if (range === '6m') {
      filteredCompleted = allCompleted.slice(0, 6);
    }

    const summary = computeSummaryStats(filteredCompleted);

    // Cards list includes in-progress current month + completed months in selected range
    const inProgressRows = allRows.filter((r) => r.status === 'in_progress');
    const visibleCards =
      range === 'all'
        ? allRows
        : [...inProgressRows, ...filteredCompleted].sort((a, b) =>
            b.month.localeCompare(a.month)
          );

    const hasCompletedAny = allCompleted.length > 0;

    return NextResponse.json({
      user_id: userId,
      range,
      summary,
      empty_state: !hasCompletedAny
        ? {
            banner_message:
              'Your first complete Impact History report will be ready on the 1st of next month.',
            sub_message:
              'Impact History builds over time. Check back after your first full month.',
          }
        : null,
      cards: visibleCards,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}