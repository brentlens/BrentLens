'use client';

import React, { useEffect, useState } from 'react';
import { SignalCard, BadgeVariant } from './SignalCard';

export interface ApiSignal {
  signal_type:
    | 'brent_trend'
    | 'fx_rate'
    | 'market_volatility'
    | 'geopolitical_events';
  business_impact: string;
  context: string;
  action: string;
  tag: string;
}

function getSignalPresentation(
  signal: ApiSignal,
  currency: string = 'EUR',
  brentMovePct?: number
): {
  label: string;
  badge: string;
  badgeType: BadgeVariant;
  alertType: BadgeVariant;
} {
  const tag = signal.tag?.toLowerCase().trim() ?? '';

  let variant: BadgeVariant = 'warning';
  if (
    [
      'rising',
      'surging',
      'high',
      'extreme',
      'critical',
      'active_risk',
      'weakening',
      'elevated_risk',
    ].some((k) => tag.includes(k))
  ) {
    variant = 'danger';
  } else if (
    ['falling', 'easing', 'low', 'stable', 'strengthening', 'favorable'].some(
      (k) => tag.includes(k)
    )
  ) {
    variant = 'success';
  }

  const formattedTag = tag ? tag.replace(/_/g, ' ').toUpperCase() : 'LIVE';

  switch (signal.signal_type) {
    case 'brent_trend': {
      const arrow = tag.includes('falling')
        ? '▼'
        : tag.includes('rising')
          ? '▲'
          : '●';
      const pctSuffix =
        typeof brentMovePct === 'number'
          ? `  ${brentMovePct >= 0 ? '+' : ''}${brentMovePct.toFixed(1)}% (30D)`
          : '';
      return {
        label: 'BRENT TREND',
        badge: `${arrow} ${formattedTag}${pctSuffix}`,
        badgeType: variant,
        alertType: variant,
      };
    }

    case 'fx_rate':
      return {
        label: `USD / ${currency.toUpperCase()} RATE`,
        badge: formattedTag,
        badgeType: variant,
        alertType: variant,
      };

    case 'market_volatility':
      return {
        label: 'MARKET VOLATILITY',
        badge: formattedTag,
        badgeType: variant,
        alertType: variant,
      };

    case 'geopolitical_events':
      return {
        label: 'GEOPOLITICAL EVENTS',
        badge: `${formattedTag} · PRIMARY DRIVER`,
        badgeType: 'danger',
        alertType: 'danger',
      };
  }
}

export default function MarketSignals() {
  const [signalData, setSignalData] = useState<ApiSignal[]>([]);
  const [brentMeta, setBrentMeta] = useState<{
    currency: string;
    brentMovePct?: number;
  }>({ currency: 'EUR' });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      const rawSignals = localStorage.getItem('signalItems');
      if (rawSignals) {
        const parsed = JSON.parse(rawSignals);
        const list = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.signals)
            ? parsed.signals
            : [];
        setSignalData(list);
      }

      const rawBrent = localStorage.getItem('brentObj');
      if (rawBrent) {
        const parsedBrent = JSON.parse(rawBrent);
        setBrentMeta({
          currency: parsedBrent?.currency ?? 'EUR',
          brentMovePct:
            typeof parsedBrent?.brent_30_days_move === 'number'
              ? parsedBrent.brent_30_days_move
              : undefined,
        });
      }
    } catch (error) {
      console.error('Failed to read signalItems from localStorage:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  const brentSignal = signalData.find((s) => s.signal_type === 'brent_trend');
  const fxSignal = signalData.find((s) => s.signal_type === 'fx_rate');
  const volatilitySignal = signalData.find(
    (s) => s.signal_type === 'market_volatility'
  );
  const geoSignal = signalData.find(
    (s) => s.signal_type === 'geopolitical_events'
  );

  const middleSignals = [fxSignal, volatilitySignal].filter(
    (s): s is ApiSignal => Boolean(s)
  );

  return (
    <main className="p-10 mx-35 flex flex-col gap-6">
      <div className="mx-auto max-w-[1580px]">
        {/* Header */}
        <header className="mb-[18px] flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="mb-[5px] bg-gradient-to-r from-[#803cff] to-[#009df5] bg-clip-text text-[13px] font-extrabold tracking-[1px] text-transparent">
              BUSINESS INTELLIGENCE · LIVE MARKET CONTEXT
            </p>

            <h1 className="text-[25px] font-extrabold leading-tight tracking-[-1px] text-[#101827]">
              Market Signals
            </h1>
          </div>

          <p className="pb-[3px] text-[14px] text-[#647b9b]">
            Every signal answered with: what does this mean for my business?
          </p>
        </header>

        {loading ? (
          <div className="flex flex-col gap-[14px]">
            <div className="h-[220px] animate-pulse rounded-[14px] border border-[#e5e7eb] bg-white" />
            <div className="grid grid-cols-1 gap-[14px] md:grid-cols-2">
              <div className="h-[220px] animate-pulse rounded-[14px] border border-[#e5e7eb] bg-white" />
              <div className="h-[220px] animate-pulse rounded-[14px] border border-[#e5e7eb] bg-white" />
            </div>
          </div>
        ) : signalData.length === 0 ? (
          <div className="rounded-[14px] border border-[#e5e7eb] bg-white p-6 text-[14px] text-[#647b9b]">
            No market signals available yet. Refresh your dashboard to load
            today&apos;s live market context.
          </div>
        ) : (
          <div className="flex flex-col gap-[14px]">
            {/* Brent Trend - Featured Card */}
            {brentSignal &&
              (() => {
                const meta = getSignalPresentation(
                  brentSignal,
                  brentMeta.currency,
                  brentMeta.brentMovePct
                );
                return (
                  <SignalCard
                    label={meta.label}
                    badge={meta.badge}
                    badgeType={meta.badgeType}
                    headline={brentSignal.business_impact}
                    description={brentSignal.context}
                    alert={brentSignal.action}
                    alertType={meta.alertType}
                  />
                );
              })()}

            {/* Supporting Signals (FX Rate + Market Volatility) */}
            {middleSignals.length > 0 && (
              <div
                className={`grid grid-cols-1 gap-[14px] ${
                  middleSignals.length > 1 ? 'md:grid-cols-2' : ''
                }`}
              >
                {middleSignals.map((sig) => {
                  const meta = getSignalPresentation(sig, brentMeta.currency);
                  return (
                    <SignalCard
                      key={sig.signal_type}
                      label={meta.label}
                      badge={meta.badge}
                      badgeType={meta.badgeType}
                      headline={sig.business_impact}
                      description={sig.context}
                      alert={sig.action}
                      alertType={meta.alertType}
                    />
                  );
                })}
              </div>
            )}

            {/* Geopolitical Events - Featured Bottom Card (when active) */}
            {geoSignal &&
              (() => {
                const meta = getSignalPresentation(
                  geoSignal,
                  brentMeta.currency
                );
                return (
                  <SignalCard
                    label={meta.label}
                    badge={meta.badge}
                    badgeType={meta.badgeType}
                    headline={geoSignal.business_impact}
                    description={geoSignal.context}
                    alert={geoSignal.action}
                    alertType={meta.alertType}
                  />
                );
              })()}
          </div>
        )}
      </div>
    </main>
  );
}