
'use client';

import React, { useEffect, useState } from 'react';

export type DriverVerdict =
  | 'BEARISH'
  | 'BULLISH'
  | 'ELEVATED'
  | 'NEUTRAL';

export interface MarketDriverItem {
  name: string;
  verdict: DriverVerdict;
  card_text: string;
}

const VERDICT_CHIP_STYLES: Record<
  DriverVerdict,
  { pill: string; arrow: string }
> = {
  BEARISH: {
    pill: 'bg-[#fff0f2] text-[#ff3655]',
    arrow: '▲',
  },
  BULLISH: {
    pill: 'bg-[#ecfdf5] text-[#059669]',
    arrow: '▼',
  },
  ELEVATED: {
    pill: 'bg-[#fff4e5] text-[#ff9900]',
    arrow: '●',
  },
  NEUTRAL: {
    pill: 'bg-[#fff4e5] text-[#ff9900]',
    arrow: '—',
  },
};

export default function MarketDrivers() {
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
      console.error(
        'Failed to read keyDriversData from localStorage:',
        error
      );
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <section className="overflow-hidden rounded-[14px] border border-[#e5e7eb] bg-white shadow-sm">

      {/* Header */}
      <div className="border-b border-[#e5e7eb] px-5 py-3">
        <h2 className="text-[12px] font-extrabold uppercase tracking-[1px] text-[#647b9b]">
          Key Market Drivers
        </h2>
      </div>

      <div className="p-5">

        {loading ? (

          /* Loading Skeleton */
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              <div className="h-10 w-56 animate-pulse rounded-[10px] bg-[#f1f5f9]" />
              <div className="h-10 w-48 animate-pulse rounded-[10px] bg-[#f1f5f9]" />
              <div className="h-10 w-52 animate-pulse rounded-[10px] bg-[#f1f5f9]" />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {[1, 2, 3, 4].map(item => (
                <div
                  key={item}
                  className="h-[70px] animate-pulse rounded-[12px] bg-[#f1f5f9]"
                />
              ))}
            </div>

            <div className="h-28 animate-pulse rounded-[12px] bg-[#f1f5f9]" />
          </div>

        ) : drivers.length === 0 ? (

          /* Empty State */
          <div className="rounded-[10px] border border-[#e5e7eb] bg-[#f8fafc] p-4 text-[14px] text-[#647b9b]">
            No active cost drivers available yet. Refresh your dashboard
            to load today's Cost Outlook analysis.
          </div>

        ) : (

          <div className="flex flex-col gap-4">

            {/* Layer 1: Driver Chips */}
            <div className="flex flex-wrap items-center gap-2">

              {drivers.map((driver, idx) => {
                const style =
                  VERDICT_CHIP_STYLES[driver.verdict] ??
                  VERDICT_CHIP_STYLES.NEUTRAL;

                return (
                  <div
                    key={`${driver.name}-${idx}`}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-[11px] border border-[#e5e7eb] bg-white px-3.5 py-2"
                  >
                    <span
                      className={`whitespace-nowrap rounded-[5px] px-2 py-1 text-[10px] font-extrabold tracking-[0.3px] ${style.pill}`}
                    >
                      {style.arrow} {driver.verdict}
                    </span>

                    <span className="whitespace-nowrap text-[14px] font-semibold text-[#101827]">
                      {driver.name}
                    </span>
                  </div>
                );
              })}

            </div>

            {/* Layer 2: Driver Cards */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">

              {drivers.map((driver, idx) => (
                <div
                  key={`card-${driver.name}-${idx}`}
                  className="min-h-[70px] rounded-[12px] border border-[#dedfe3] bg-[#f0f0f0] px-4 py-3.5"
                >
                  <h3 className="mb-1 text-[12px] font-bold text-[#101827]">
                    {driver.name}
                  </h3>

                  <p className="text-[14px] leading-[1.5] text-[#647b9b]">
                    {driver.card_text}
                  </p>
                </div>
              ))}

            </div>

            {/* Layer 3: Executive Recommendation */}
            {recommendation && (
              <div className="flex items-start gap-4 rounded-[13px] border border-[#cdb8ff] bg-gradient-to-r from-[#f1eaff] via-[#f1f4ff] to-[#e8f5ff] p-4 sm:p-5">

                {/* Star Icon */}
                <div className="flex h-[43px] w-[43px] shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-br from-[#803cff] via-[#5945ee] to-[#009df5] text-white shadow-md shadow-[#803cff]/20">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="23"
                    height="23"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3z" />
                  </svg>
                </div>

                {/* Recommendation Content */}
                <div className="min-w-0 flex-1">

                  <h3 className="mb-1.5 text-[11px] font-extrabold uppercase tracking-[0.8px] text-[#9870ff]">
                    Executive Recommendation
                  </h3>

                  <p className="text-[15px] font-bold leading-[1.65] text-[#101827]">
                    {recommendation}
                  </p>

                </div>
              </div>
            )}

          </div>
        )}
      </div>
    </section>
  );
}
