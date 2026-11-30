/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { COUNTRIES } from '@/configs/countries';
import { sectors } from '@/configs/sectors';
import { createClient } from '@/lib/client';
import { BrentData } from '@/types/dashboard';
import { formatCurrency } from '@/utils/converter';
import React, { useEffect, useState } from 'react';

interface PriceStatusBarProps {
  initialBrentPrice?: number;
  initialPriceChangePercent?: number;
}

export const PriceStatusBar: React.FC<PriceStatusBarProps> = ({
  initialBrentPrice = 72.12,
  initialPriceChangePercent = 0.78,
}) => {
  const [brentPrice, setBrentPrice] = useState<number>(initialBrentPrice);
  const [priceChangePercent, setPriceChangePercent] = useState<number>(initialPriceChangePercent);
  const [brent30DPercent, setBrent30DPercent] = useState<number>(-25.95);
  const [updatedAt, setUpdatedAt] = useState<string>('14:32 UTC');
  const [brentData, setBrentData] = useState<BrentData>({
    pass_through_rate: 0,
    sensitivity_score: 0,
    spend_bracket: 0,
    brent_30_days_move: 0,
    sectorName: '',
    impactLag: 0,
    currentPrice: 0,
    formattedPrice: '',
    additionalCostToday: 0,
    totalCalc: 0,
    days_remaining: 0,
    latest_shock: null,
    last_shock: null
  });

  const formatTime = (dateString?: string) => {
    if (!dateString) return 'Just now';
    const date = new Date(dateString);
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  };

  const updatePriceStates = (record: any) => {
    if (record && record.price !== undefined) {
      setBrentPrice(record.price);

      if (record.changes) {
        const changesObj = typeof record.changes === 'string' ? JSON.parse(record.changes) : record.changes;

        if (changesObj?.["24h"]?.percent !== undefined) {
          setPriceChangePercent(changesObj["24h"].percent);
        }

        if (changesObj?.["30d"]?.percent !== undefined) {
          setBrent30DPercent(changesObj["30d"].percent);
        }
      }

      setUpdatedAt(formatTime(record.created_at || record.updated_at));
    }
  };
  useEffect(() => {
    // 1. Fetch local storage data
    fetchLatestData();

    // 2. Fetch the latest Brent crude price from Supabase once on mount
    const fetchLatestPrice = async () => {
      const supabase = createClient();
      
      const { data, error } = await supabase
        .from('brentLens_brent_crude')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (!error && data) {
        updatePriceStates(data);
      } else {
        console.error("Error fetching latest price:", error);
      }
    };

    fetchLatestPrice();
  }, []);

//   useEffect(() => {
//     let priceSubscription: any = null;
//     let supabaseInstance: any = null;

//     fetchLatestData();

//     const initSupabaseAndSubscribe = async () => {
//       // Initialize client synchronously 
//       supabaseInstance = createClient();

//       const fetchLatestPrice = async () => {
//         const { data, error } = await supabaseInstance
//           .from('brentLens_brent_crude')
//           .select('*')
//           .order('created_at', { ascending: false })
//           .limit(1)
//           .single();

//         if (!error && data) {
//           updatePriceStates(data);
//         }
//       };

//       await fetchLatestPrice();

//       // FIXED: Chain .on() BEFORE .subscribe()
//       priceSubscription = supabaseInstance
//         .channel('brent-price-realtime')
//         .on(
//           'postgres_changes',
//           {
//             event: 'INSERT',
//             schema: 'public',
//             table: 'brentLens_brent_crude',
//           },
//           (payload) => {
//             updatePriceStates(payload.new);
//           }
//         )
//         .subscribe();
//     };

//     initSupabaseAndSubscribe();

//     // Clean up using the captured instance without calling .then()
//     return () => {
//       if (priceSubscription && supabaseInstance) {
//         supabaseInstance.removeChannel(priceSubscription);
//       }
//     };
//   }, []);

  const fetchLatestData = async () => {
    let brentObj = JSON.parse(localStorage.getItem('brentObj') || '{}');
    let shockObj = JSON.parse(localStorage.getItem('shockObj') || '{}');
    if (brentData) {
      setBrentData({
        ...brentObj,
        ...shockObj
      });
    }
  };

  const isTodayIncreased = priceChangePercent > 0;
  const is30DIncreased = brent30DPercent > 0;

  const todayColor = isTodayIncreased ? 'var(--red, #F43F5E)' : 'var(--green, #10B981)';
  const thirtyDayColor = is30DIncreased ? 'var(--red, #F43F5E)' : 'var(--green, #10B981)';

  return (
    <div className="biz-bar">
      <div className="biz-item">
        <div className="biz-l">Expected Cost Impact</div>
        <div className="biz-v"><span className="up">
          {formatCurrency( brentData.totalCalc)}
        </span>
        </div>
        <div className="biz-s">This month</div>
      </div>

      <div className="biz-item">
        <div className="biz-l">Budget Risk</div>
        <div className="biz-v"><span className="up">
          {brentData.latest_shock?.riskLevel ?? 'N/A'}
        </span>
        </div>
        <div className="biz-s">Act within 9 days</div>
      </div>

      <div className="biz-item">
        <div className="biz-l">Time to Impact</div>
        <div className="biz-v"><span className="up">
          {brentData.days_remaining} days
        </span>
        </div>
        <div className="biz-s">Logistics lag</div>
      </div>

      <div className="biz-item">
        <div className="biz-l">Forecast Reliability</div>
        <div className="biz-v"><span style={{ color: 'var(--pur2)' }}>72%</span></div>
        <div className="biz-s">Model accuracy</div>
      </div>

      <div className="biz-item">
        <div className="biz-l">Brent Today</div>
        <div className="biz-v">
          <span>${brentPrice.toFixed(2)}</span>
          &nbsp;
          <span
            className="up"
            style={{
              fontSize: '10px',
              fontWeight: '700',
              marginLeft: '4px',
              color: todayColor
            }}
          >
            {isTodayIncreased ? '▲ +' : '▼ '}{priceChangePercent.toFixed(2)}%
          </span>
        </div>
        <div className="biz-s">Updated {updatedAt}</div>
      </div>

      <div className="biz-item">
        <div className="biz-l">Brent 30D</div>
        <div className="biz-v">
          <span
            className="up"
            style={{
              color: thirtyDayColor
            }}
          >
            {is30DIncreased ? '+' : ''}{brent30DPercent.toFixed(2)}%
          </span>
        </div>
        <div className="biz-s">{is30DIncreased ? 'Accelerating' : 'Decelerating'}</div>
      </div>
    </div>
  );
};