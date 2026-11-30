'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Star } from 'lucide-react';

interface ProcurementSignalPayload {
  urgency_banner?: string;
  action_window_days?: number;
  actions?: string[];
  why_now?: string;
  updated_at?: string;
}

export default function ProcurementActionSignal() {
  const [signal, setSignal] = useState<ProcurementSignalPayload | null>(null);
  const [meta, setMeta] = useState<{
    industry: string;
    country: string;
    currencySymbol: string;
    costImpact: number;
    impactLag: number;
  }>({
    industry: 'Logistics',
    country: 'Germany',
    currencySymbol: '€',
    costImpact: 0,
    impactLag: 9,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      const rawProcurement = localStorage.getItem('procurementSignal');
      if (rawProcurement) {
        const parsed = JSON.parse(rawProcurement);
        if (parsed && typeof parsed === 'object') {
          setSignal(parsed);
        }
      }

      const rawBrent = localStorage.getItem('brentObj');
      if (rawBrent) {
        const brentObj = JSON.parse(rawBrent);
        const spend = Number(
          brentObj.monthly_fuel_spend ?? brentObj.spend_bracket ?? 0
        );
        const movePct = Number(brentObj.brent_30_days_move ?? 0);
        const passThrough = Number(brentObj.pass_through_rate ?? 1);
        const sensitivity = Number(
          brentObj.sector_sensitivity ?? brentObj.sensitivity_score ?? 1
        );

        const computedImpact = Math.round(
          Math.abs(spend * (movePct / 100) * passThrough * sensitivity)
        );

        setMeta({
          industry: brentObj.industry ?? brentObj.sectorName ?? 'Logistics',
          country: brentObj.country ?? 'Germany',
          currencySymbol: brentObj.currency_symbol ?? '€',
          costImpact:
            typeof brentObj.additionalCostToday === 'number' &&
            brentObj.additionalCostToday > 0
              ? Math.round(brentObj.additionalCostToday)
              : computedImpact,
          impactLag: Number(brentObj.time_to_impact ?? brentObj.impactLag ?? 9),
        });
      }
    } catch (error) {
      console.error('Failed to read procurementSignal from localStorage:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  if (loading) {
    return (
      <div className="h-[360px] w-full animate-pulse rounded-2xl border border-[#bfe6df] bg-[#edf9f7] p-5" />
    );
  }

  const windowDays = signal?.action_window_days ?? meta.impactLag;
  const actionsList =
    signal?.actions && signal.actions.length > 0
      ? signal.actions
      : [
          'Increase fuel surcharge on all new customer quotes issued this week',
          'Add contingency reserve to this month’s fuel budget — share with finance',
          'Review contracts expiring within 30 days — renegotiate fuel clauses before cost arrives',
          'Notify procurement and finance — incoming variance is market-driven, not operational',
        ];

  const urgencyBanner =
    signal?.urgency_banner ||
    'Optimal action window before full cost impact arrives. Window shrinks as Brent accelerates.';

  const whyNow =
    signal?.why_now ||
    'Market variables updated. Review your fuel pass-through and contract lag exposure before the next billing cycle.';

  // Format UTC timestamp and flag if older than 24 hours
  let timestampLabel = 'Updated today';
  if (signal?.updated_at) {
    const updatedDate = new Date(signal.updated_at);
    if (!Number.isNaN(updatedDate.getTime())) {
      const ageHours = (Date.now() - updatedDate.getTime()) / (1000 * 60 * 60);
      const timeStr = updatedDate.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
      });
      if (ageHours > 24) {
        const dateStr = updatedDate.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        });
        timestampLabel = `As of ${dateStr}, ${timeStr} UTC`;
      } else {
        timestampLabel = `Updated ${timeStr} UTC`;
      }
    }
  }

  return (
    <div className="w-full rounded-2xl border border-[#bfe6df] bg-[#edf9f7] p-5 shadow-sm">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#11b5a4] shadow">
            <Star className="h-5 w-5 fill-white text-white" />
          </div>

          <div>
            <h2 className="text-lg font-extrabold uppercase tracking-wide text-[#0b9f93]">
              PROCUREMENT ACTION SIGNAL
            </h2>

            <p className="mt-1 text-[10px] text-[#718096]">
              {meta.industry} · {meta.country} · {timestampLabel}
            </p>
          </div>
        </div>

        <div className="text-right">
          <h3 className="text-lg font-extrabold text-[#ff3b73]">
            {meta.currencySymbol}
            {meta.costImpact.toLocaleString()} within {windowDays} days
          </h3>

          <p className="text-[10px] text-[#718096]">
            Expected business impact
          </p>
        </div>
      </div>

      {/* Alert */}
      <div className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-[#f4b5bf] bg-[#fdecef] px-5 py-2.5">
        <p className="text-sm font-medium text-[#ff4f73] sm:text-base">
          {urgencyBanner}
        </p>

        <span className="shrink-0 text-lg font-bold text-[#ff3b73]">
          {windowDays} days
        </span>
      </div>

      {/* Checklist */}
      <div className="mt-6 space-y-4">
        {actionsList.map((item, idx) => (
          <div key={idx} className="flex items-start gap-3">
            <CheckCircle2
              className="mt-0.5 h-6 w-6 shrink-0"
              color="#52d7b5"
              fill="#dff9f0"
            />

            <p className="text-[12.5px] font-medium leading-relaxed text-[#34495e]">
              {item}
            </p>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="mt-7 rounded-xl border border-[#d8e6e3] bg-[#f3f7f7] px-5 py-4">
        <p className="text-[13px] leading-7 text-[#617385]">
          <span className="font-bold text-[#1f2937]">Why now:</span> {whyNow}
        </p>
      </div>
    </div>
  );
}