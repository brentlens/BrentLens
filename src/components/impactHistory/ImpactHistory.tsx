/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable react-hooks/set-state-in-effect */
'use client';

import React, { useEffect, useState, useCallback } from 'react';

type RangeKey = '3m' | '6m' | 'all';

interface ImpactHistoryCard {
  id: string;
  user_id: string;
  month: string; // 'YYYY-MM-DD'
  status: 'in_progress' | 'complete';
  brent_start: number;
  brent_end: number | null;
  predicted_pct: number;
  actual_pct: number | null;
  variance_pct: number | null;
  timing_predicted_days: number;
  timing_actual_days: number | null;
  performance_label: 'Excellent' | 'Good' | 'Acceptable' | 'Poor' | null;
  created_at?: string;
}

interface ImpactHistoryResponse {
  user_id: string;
  range: RangeKey;
  summary: {
    overall_accuracy_pct: number | null;
    avg_timing_error_days: number | null;
    correct_direction_count: number;
    correct_direction_label: string;
    months_tracked: number;
    filters_enabled: {
      last_3_months: boolean;
      last_6_months: boolean;
      all_time: boolean;
    };
  };
  empty_state: {
    banner_message: string;
    sub_message: string;
  } | null;
  cards: ImpactHistoryCard[];
}

function formatSignedPct(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  const num = Number(val);
  const fixed = num.toFixed(1);
  return num > 0 ? `+${fixed}%` : `${fixed}%`;
}

function formatMonthHeading(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length < 2) return dateStr;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const dt = new Date(Date.UTC(year, monthIdx, 1));
  return dt
    .toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .toUpperCase();
}

function getNextMonthFirstDayLabel(monthStr: string): string {
  const parts = monthStr.split('-');
  if (parts.length < 2) return '1st of next month';
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]);
  const nextDt = new Date(Date.UTC(year, monthIdx, 1));
  const monthName = nextDt.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
  return `1 ${monthName.slice(0, 3)} ${nextDt.getUTCFullYear()}`;
}

function getMonthEndDayLabel(monthStr: string): string {
  const parts = monthStr.split('-');
  if (parts.length < 2) return 'month close';
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]);
  const lastDayDt = new Date(Date.UTC(year, monthIdx, 0));
  const day = lastDayDt.getUTCDate();
  const monthShort = lastDayDt.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  return `${day} ${monthShort}`;
}

export default function ImpactHistory() {
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [range, setRange] = useState<RangeKey>('all');
  const [data, setData] = useState<ImpactHistoryResponse | null>(null);
  const [userMeta, setUserMeta] = useState<{ sector: string; country: string }>({
    sector: 'LOGISTICS',
    country: 'GERMANY',
  });

  const loadImpactHistory = useCallback(async (selectedRange: RangeKey) => {
    setLoading(true);
    setErrorMsg(null);

    try {
      let userId = '';
      try {
        const rawUser = localStorage.getItem('userData');
        if (rawUser) {
          const parsed = JSON.parse(rawUser);
          userId = parsed?.id || '';
          setUserMeta({
            sector: (parsed?.sector || 'LOGISTICS').toUpperCase(),
            country: (parsed?.country || 'GERMANY').toUpperCase(),
          });
        }
      } catch {
        // Ignore malformed localStorage
      }

      if (!userId) {
        setErrorMsg('Unable to find user session. Please sign in again.');
        setLoading(false);
        return;
      }

      await fetch('/api/impact-history/ensure-current', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });

      const res = await fetch(
        `/api/impact-history?userId=${encodeURIComponent(userId)}&range=${encodeURIComponent(selectedRange)}`,
        { method: 'GET', cache: 'no-store' }
      );

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson?.error || 'Failed to load Impact History');
      }

      const json: ImpactHistoryResponse = await res.json();
      setData(json);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Something went wrong while loading Impact History.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadImpactHistory(range);
  }, [range, loadImpactHistory]);

  const monthsTracked = data?.summary?.months_tracked ?? 0;
  const isFirstMonthMode = !loading && monthsTracked === 0;
  const inProgressCard = data?.cards?.find((c) => c.status === 'in_progress') ?? null;
  const completedCards = (data?.cards ?? []).filter((c) => c.status === 'complete');

  const filters: { key: RangeKey; label: string; enabled: boolean }[] = [
    {
      key: '3m',
      label: 'Last 3 months',
      enabled: data?.summary?.filters_enabled?.last_3_months ?? false,
    },
    {
      key: '6m',
      label: 'Last 6 months',
      enabled: data?.summary?.filters_enabled?.last_6_months ?? false,
    },
    {
      key: 'all',
      label: 'All time',
      enabled: data?.summary?.filters_enabled?.all_time ?? false,
    },
  ];

  const getCompletedCardBorderClass = (card: ImpactHistoryCard) => {
    if (card.performance_label === 'Good') return 'border-l-violet-500';
    if (card.performance_label === 'Poor') return 'border-l-red-500';
    return 'border-l-emerald-500';
  };

  const getLabelColorClass = (label: ImpactHistoryCard['performance_label']) => {
    if (label === 'Good') return 'text-violet-600';
    if (label === 'Poor') return 'text-red-600';
    return 'text-emerald-600';
  };

  const renderCurrentMonthCard = (card: ImpactHistoryCard) => (
    <div className="rounded-xl border border-gray-200 border-l-[3px] border-l-violet-600 bg-white px-5 py-4">
      <div className="mb-3.5 flex items-center justify-between">
        <span className="text-xs font-bold tracking-wider text-slate-800">
          {formatMonthHeading(card.month)}
        </span>
        <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-[11px] font-semibold text-violet-600">
          • In Progress
        </span>
      </div>

      <div className="mb-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-3">
          <div className="mb-1 text-[10px] font-bold tracking-wider text-slate-500">
            PREDICTED
          </div>
          <div className="text-lg font-bold text-violet-600">
            {formatSignedPct(card.predicted_pct)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">Fuel cost change</div>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-3">
          <div className="mb-1 text-[10px] font-bold tracking-wider text-slate-500">
            ACTUAL
          </div>
          <div className="text-[15px] font-semibold text-slate-400">Pending</div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Available {getNextMonthFirstDayLabel(card.month)}
          </div>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-3">
          <div className="mb-1 text-[10px] font-bold tracking-wider text-slate-500">
            VARIANCE
          </div>
          <div className="text-base font-semibold text-slate-400">—</div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Available {getNextMonthFirstDayLabel(card.month)}
          </div>
        </div>
      </div>

      <div className="mb-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 text-xs">
          <span className="text-slate-500">Timing predicted</span>
          <strong className="font-bold text-slate-900">
            {card.timing_predicted_days} days
          </strong>
        </div>

        <div className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-2 text-xs">
          <span className="text-slate-500">Timing actual</span>
          <span className="italic text-slate-400">Pending</span>
        </div>
      </div>

      <div className="rounded-md bg-slate-50 px-3 py-2 text-[11.5px] text-slate-600">
        ⓘ Brent&apos;s actual {formatMonthHeading(card.month)} close will be recorded at month
        end. Your first complete card and accuracy score will appear on{' '}
        {getNextMonthFirstDayLabel(card.month)}.
      </div>
    </div>
  );

  return (
    <div className="page active mx-auto w-full max-w-[1380px] px-7 py-20">
      {/* Header */}
      <div className="mb-4">
        <div className="mb-1 text-[10.5px] font-bold uppercase tracking-wider text-violet-600">
          TRACK RECORD · {userMeta.sector} · {userMeta.country}
        </div>
        <h2 className="sec-title m-0 text-[26px] font-bold leading-tight tracking-tight text-slate-900">
          Impact History
        </h2>
      </div>

      {/* Loader State while API is called */}
      {loading ? (
        <div
          role="status"
          aria-live="polite"
          className="flex min-h-[280px] flex-col items-center justify-center gap-2.5 rounded-xl border border-gray-200 bg-white"
        >
          <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-violet-100 border-t-violet-600" />
          <div className="text-[13px] font-semibold text-slate-700">
            Loading Impact History...
          </div>
          <div className="text-[11.5px] text-slate-500">
            Syncing monthly predictions and actual Brent performance
          </div>
        </div>
      ) : errorMsg ? (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-[13px] text-red-800">
          <div>
            <strong>Unable to load Impact History:</strong> {errorMsg}
          </div>
          <button
            type="button"
            onClick={() => loadImpactHistory(range)}
            className="cursor-pointer rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-700"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          {/* 4 Summary Stat Cards */}
          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-gray-200 bg-white px-4 py-[18px] text-center">
              <div
                className={`mb-1 text-[26px] font-bold leading-tight ${
                  data?.summary.overall_accuracy_pct !== null &&
                  data?.summary.overall_accuracy_pct !== undefined
                    ? 'text-violet-600'
                    : 'text-slate-300'
                }`}
              >
                {data?.summary.overall_accuracy_pct !== null &&
                data?.summary.overall_accuracy_pct !== undefined
                  ? `${data.summary.overall_accuracy_pct}%`
                  : '—'}
              </div>
              <div className="text-xs text-slate-500">Overall accuracy</div>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white px-4 py-[18px] text-center">
              <div
                className={`mb-1 text-[26px] font-bold leading-tight ${
                  data?.summary.avg_timing_error_days !== null &&
                  data?.summary.avg_timing_error_days !== undefined
                    ? 'text-violet-600'
                    : 'text-slate-300'
                }`}
              >
                {data?.summary.avg_timing_error_days !== null &&
                data?.summary.avg_timing_error_days !== undefined
                  ? `±${data.summary.avg_timing_error_days}`
                  : '—'}
              </div>
              <div className="text-xs text-slate-500">Avg timing error (days)</div>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white px-4 py-[18px] text-center">
              <div
                className={`mb-1 text-[26px] font-bold leading-tight ${
                  monthsTracked > 0 ? 'text-violet-600' : 'text-slate-300'
                }`}
              >
                {monthsTracked > 0 ? data?.summary.correct_direction_label : '—'}
              </div>
              <div className="text-xs text-slate-500">Correct direction</div>
            </div>

            <div className="rounded-xl border border-gray-200 bg-white px-4 py-[18px] text-center">
              <div
                className={`mb-1 text-[26px] font-bold leading-tight ${
                  monthsTracked > 0 ? 'text-slate-900' : 'text-slate-500'
                }`}
              >
                {monthsTracked}
              </div>
              <div className="text-xs text-slate-500">Months tracked</div>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="mb-[18px] flex flex-wrap gap-2">
            {filters.map((f) => {
              const isActive = range === f.key && f.enabled;
              return (
                <button
                  key={f.key}
                  type="button"
                  disabled={!f.enabled}
                  onClick={() => f.enabled && setRange(f.key)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
                    isActive
                      ? 'cursor-pointer border-violet-600 bg-violet-600 text-white'
                      : f.enabled
                      ? 'cursor-pointer border-gray-200 bg-white text-slate-700 hover:bg-slate-50'
                      : 'cursor-not-allowed border-gray-200 bg-slate-50 text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {/* 1st Month / Onboarding View (0 completed months) */}
          {isFirstMonthMode ? (
            <div className="flex flex-col gap-[18px]">
              <div className="rounded-xl border border-dashed border-violet-300 bg-violet-50/70 px-[22px] py-[18px]">
                <div className="mb-3.5 flex items-start gap-3">
                  <div className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg bg-violet-100 text-[13px] font-bold text-violet-600">
                    ◷
                  </div>
                  <div>
                    <h3 className="m-0 mb-1 text-[15px] font-bold text-slate-900">
                      Your first Impact History report will be ready on{' '}
                      {inProgressCard
                        ? getNextMonthFirstDayLabel(inProgressCard.month)
                        : '1 December 2026'}
                    </h3>
                    <p className="m-0 text-[12.5px] leading-relaxed text-slate-600">
                      BrentLens recorded your first prediction and will compare it to what actually
                      happened at month close — building your accuracy track record over time.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <div className="mb-1 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-violet-600 text-[11px] font-bold text-white">
                      ✓
                    </div>
                    <div className="text-[11.5px] font-bold text-slate-800">Prediction set</div>
                    <div className="text-[11px] text-slate-500">Active this month</div>
                  </div>

                  <div>
                    <div className="mb-1 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-slate-200 text-[11px] font-bold text-slate-600">
                      2
                    </div>
                    <div className="text-[11.5px] font-semibold text-slate-700">
                      {inProgressCard ? getMonthEndDayLabel(inProgressCard.month) : 'Month end'}
                    </div>
                    <div className="text-[11px] text-slate-500">Month closes, actual recorded</div>
                  </div>

                  <div>
                    <div className="mb-1 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-slate-200 text-[11px] font-bold text-slate-600">
                      3
                    </div>
                    <div className="text-[11.5px] font-semibold text-slate-700">
                      {inProgressCard
                        ? getNextMonthFirstDayLabel(inProgressCard.month)
                        : '1st of next month'}
                    </div>
                    <div className="text-[11px] text-slate-500">First card unlocks</div>
                  </div>

                  <div>
                    <div className="mb-1 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-slate-200 text-[11px] font-bold text-slate-600">
                      4
                    </div>
                    <div className="text-[11.5px] font-semibold text-slate-700">3 months</div>
                    <div className="text-[11px] text-slate-500">Accuracy stats start showing</div>
                  </div>
                </div>
              </div>

              {inProgressCard && (
                <div>
                  <div className="mb-2.5 text-[11px] font-bold tracking-wider text-slate-500">
                    CURRENT MONTH
                  </div>
                  {renderCurrentMonthCard(inProgressCard)}
                </div>
              )}
            </div>
          ) : (
            /* Multi-Month View: Current Month Card above 4-Column Completed History */
            <div className="flex flex-col gap-5">
              {inProgressCard && (
                <div>
                  <div className="mb-2.5 text-[11px] font-bold tracking-wider text-slate-500">
                    CURRENT MONTH
                  </div>
                  {renderCurrentMonthCard(inProgressCard)}
                </div>
              )}

              <div>
                <div className="mb-2.5 text-[11px] font-bold tracking-wider text-slate-500">
                  COMPLETED HISTORY
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {completedCards.map((card) => {
                    const borderClass = getCompletedCardBorderClass(card);
                    const variancePositive = (card.variance_pct ?? 0) > 0;
                    return (
                      <div
                        key={card.id}
                        className={`flex flex-col justify-between gap-3 rounded-xl border border-gray-200 border-l-[3px] ${borderClass} bg-white px-5 py-[18px]`}
                      >
                        <div>
                          <div className="mb-3.5 text-xs font-bold tracking-wider text-slate-700">
                            {formatMonthHeading(card.month)}
                          </div>

                          <div className="mb-3.5 grid grid-cols-3 gap-1.5 text-center">
                            <div>
                              <div className="mb-1 text-[11px] text-slate-500">Predicted</div>
                              <div className="text-[16.5px] font-bold text-slate-900">
                                {formatSignedPct(card.predicted_pct)}
                              </div>
                            </div>

                            <div>
                              <div className="mb-1 text-[11px] text-slate-500">Actual</div>
                              <div className="text-[16.5px] font-bold text-slate-900">
                                {formatSignedPct(card.actual_pct)}
                              </div>
                            </div>

                            <div>
                              <div className="mb-1 text-[11px] text-slate-500">Variance</div>
                              <div
                                className={`text-[16.5px] font-bold ${
                                  variancePositive ? 'text-amber-600' : 'text-emerald-600'
                                }`}
                              >
                                {formatSignedPct(card.variance_pct)}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col gap-[7px]">
                            <div className="flex items-center justify-between rounded-[7px] bg-slate-50 px-3 py-[7px] text-xs">
                              <span className="text-slate-500">Timing predicted</span>
                              <strong className="font-bold text-slate-900">
                                {card.timing_predicted_days} days
                              </strong>
                            </div>

                            <div className="flex items-center justify-between rounded-[7px] bg-slate-50 px-3 py-[7px] text-xs">
                              <span className="text-slate-500">Timing actual</span>
                              <strong className="font-bold text-slate-900">
                                {card.timing_actual_days !== null
                                  ? `${card.timing_actual_days} days`
                                  : '—'}
                              </strong>
                            </div>
                          </div>
                        </div>

                        <div
                          className={`text-xs font-bold ${getLabelColorClass(
                            card.performance_label
                          )}`}
                        >
                          ✓ {card.performance_label ?? 'Complete'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}