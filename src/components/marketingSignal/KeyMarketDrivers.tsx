'use client';

import React, { useEffect, useState } from 'react';

export type DriverVerdict = 'BEARISH' | 'BULLISH' | 'ELEVATED' | 'NEUTRAL';

export interface MarketDriverItem {
  name: string;
  verdict: DriverVerdict;
  card_text: string;
}

const VERDICT_CHIP_STYLES: Record<
  DriverVerdict,
  { pill: string; dot: string; arrow: string }
> = {
  BEARISH: {
    pill: 'border-[#ffb9c3] bg-[#fff0f2] text-[#ff3655]',
    dot: 'bg-[#ff3655]',
    arrow: '▲',
  },
  BULLISH: {
    pill: 'border-[#a7f3d0] bg-[#ecfdf5] text-[#059669]',
    dot: 'bg-[#059669]',
    arrow: '▼',
  },
  ELEVATED: {
    pill: 'border-[#ffdaa0] bg-[#fff7e9] text-[#ff9900]',
    dot: 'bg-[#ff9900]',
    arrow: '●',
  },
  NEUTRAL: {
    pill: 'border-[#cbd5e1] bg-[#f1f5f9] text-[#475569]',
    dot: 'bg-[#64748b]',
    arrow: '—',
  },
};

export default function KeyMarketDrivers() {
  const [drivers, setDrivers] = useState<MarketDriverItem[]>([]);
  const [recommendation, setRecommendation] = useState<string>('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('keyDriversData');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.key_drivers)) {
          setDrivers(parsed.key_drivers);
        }
        if (typeof parsed?.executive_recommendation === 'string') {
          setRecommendation(parsed.executive_recommendation);
        }
      }
    } catch (error) {
      console.error('Failed to read keyDriversData from localStorage:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  // Adaptive grid columns for 2 to 5 driver cards
  const gridColsClass =
    drivers.length === 2 || drivers.length === 4
      ? 'md:grid-cols-2'
      : 'md:grid-cols-2 lg:grid-cols-3';

  return (
    <section className="rounded-[14px] border border-[#e5e7eb] bg-white p-6">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 bg-gradient-to-r from-[#803cff] to-[#009df5] bg-clip-text text-[12px] font-extrabold uppercase tracking-[1px] text-transparent">
            COST OUTLOOK · ACTIVE COST DRIVERS
          </p>
          <h2 className="text-[20px] font-extrabold tracking-[-0.5px] text-[#101827]">
            Key Market Drivers
          </h2>
        </div>

        <p className="text-[13px] text-[#647b9b]">
          Synthesized factors actively moving your fuel budget right now
        </p>
      </div>

      {loading ? (
        <div className="flex flex-col gap-4">
          <div className="flex gap-2">
            <div className="h-7 w-36 animate-pulse rounded-full bg-[#f1f5f9]" />
            <div className="h-7 w-40 animate-pulse rounded-full bg-[#f1f5f9]" />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="h-32 animate-pulse rounded-[12px] bg-[#f8fafc]" />
            <div className="h-32 animate-pulse rounded-[12px] bg-[#f8fafc]" />
          </div>
          <div className="h-24 animate-pulse rounded-[12px] bg-[#f8fafc]" />
        </div>
      ) : drivers.length === 0 ? (
        <div className="rounded-[10px] border border-[#e5e7eb] bg-[#f8fafc] p-4 text-[14px] text-[#647b9b]">
          No active cost drivers available yet. Refresh your dashboard to load
          today&apos;s Cost Outlook analysis.
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Layer 1: Driver Tags (Chips) */}
          <div className="flex flex-wrap items-center gap-2">
            {drivers.map((driver, idx) => {
              const style =
                VERDICT_CHIP_STYLES[driver.verdict] ??
                VERDICT_CHIP_STYLES.NEUTRAL;
              return (
                <span
                  key={`${driver.name}-${idx}`}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-[0.5px] ${style.pill}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                  <span>{driver.name}</span>
                  <span className="opacity-75">·</span>
                  <span>
                    {style.arrow} {driver.verdict}
                  </span>
                </span>
              );
            })}
          </div>

          {/* Layer 2: Driver Cards (2–5 cards, 2–3 sentence explanation each) */}
          <div className={`grid grid-cols-1 gap-3.5 ${gridColsClass}`}>
            {drivers.map((driver, idx) => {
              const style =
                VERDICT_CHIP_STYLES[driver.verdict] ??
                VERDICT_CHIP_STYLES.NEUTRAL;
              return (
                <div
                  key={`card-${driver.name}-${idx}`}
                  className="flex flex-col justify-between rounded-[12px] border border-[#e9ebef] bg-[#f9fbfd] p-4"
                >
                  <div>
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <h3 className="text-[14px] font-bold text-[#101827]">
                        {driver.name}
                      </h3>
                      <span
                        className={`whitespace-nowrap rounded-full border px-2 py-[2px] text-[10px] font-bold uppercase leading-none ${style.pill}`}
                      >
                        {driver.verdict}
                      </span>
                    </div>

                    <p className="text-[14px] leading-[1.6] text-[#334e70]">
                      {driver.card_text}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Layer 3: Executive Recommendation (CFO Action Block) */}
          {recommendation && (
            <div className="rounded-[12px] border border-[#dbeafe] bg-gradient-to-r from-[#f5f3ff] via-[#f8fafc] to-[#eff6ff] p-4 sm:p-5">
              <div className="mb-1.5 flex items-center gap-2">
                <span className="inline-block h-2 w-2 rounded-full bg-gradient-to-r from-[#803cff] to-[#009df5]" />
                <span className="text-[11px] font-extrabold uppercase tracking-[0.8px] text-[#4f46e5]">
                  Executive Recommendation
                </span>
              </div>
              <p className="text-[14.5px] font-medium leading-[1.65] text-[#101827]">
                {recommendation}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}