/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client'
import { useEffect, useState } from 'react';
import { sectors } from "@/configs/sectors";
import { ShockThresHolds } from "@/configs/shock_thresholds";
import { ScenarioRules } from "@/configs/scenario_rules";

import { TrendingUp, IndianRupee, Clock3, AlertTriangle, ArrowRight, Copy, Download } from "lucide-react";
import LoaderOverlay from '../Loader';
import { convertToDecimal, formatCurrency, percentFormatter, priceFormatter } from '@/utils/converter';
import ProcurementActionSignal from './ProcurementActionSignal';
import ExposureProfile from './ExposureProfile';
import { COUNTRIES } from '@/configs/countries';
import { BrentData, DashboardHomeProps, RiskBand, RiskLevels } from '@/types/dashboard';
import { onboarding_mappings } from '@/configs/onboarding_mappings';
import BrentForecastChart from './BrentForecastChart';
import toast from 'react-hot-toast';

interface SignalCard {
  signal_type: 'brent_trend' | 'fx_rate' | 'market_volatility' | 'geopolitical_events';
  business_impact: string;
  context: string;
  action: string;
}

// 2. Renamed the function to DashboardHome and destructuring the parameters
export default function DashboardHome({ setActiveTab, tier, setTier }: DashboardHomeProps) {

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
    last_shock: null,
    alert_threshold: 0,
    country: '',
    currency: '',
    currency_symbol: ''
  })
  const [brentChanges, setBrentChanges] = useState<any>()
  const [shockVal, setShockVal] = useState<RiskLevels>({
    shock: 0,
    risk: null,
    riskLevel: ''
  })
  const [regimeList, setRegimeList] = useState<any>();
  const [scenariosCalc, setScenariosCalc] = useState({
    base: '',
    basePrice: 0,
    bear: '',
    bearPrice: 0,
    bull: '',
    bullPrice: 0
  })
  const [loading, SetLoading] = useState(true)
  const [baselinePercent, setBaselinePercent] = useState<number>(0)
  const [marginImpact, setMarginImpact] = useState<number>(0);
  const [userObj,setUserObj] = useState<any>();

  const [signals, setSignals] = useState<SignalCard[]>([]);
const [signalsLoading, setSignalsLoading] = useState(true);

  
  const fetchLatestData = async () => {
    let userData = JSON.parse(localStorage.getItem('userData') || '')
    if (userData) {
      setUserObj(userData)
      const id = userData?.id //"7f1a5995-9933-4114-8702-8f7c458b4f50";

      const response = await fetch(`/api/user/userSettings?id=${id}`, {
        method: "GET",
      });

      let data = await response.json();
      data = data.record
      const countryConfig = COUNTRIES[data.country as keyof typeof COUNTRIES] ?? COUNTRIES.DEFAULT;

      const sectorConfig =
        sectors[data.sector as keyof typeof sectors] ?? sectors.logistics;

      const brent30Days = data.brent30Days?.["30d"]?.percent
      // - indicates saving and + indicates extra expense

      const todaysCost = Math.round(
        ((data.brent30Days?.["24h"]?.percent ?? 0) / 100) *
          countryConfig.pass_through_rate *
          sectorConfig.sensitivity_normalised *
          data.spendBucket
      );
      // const todaysCost = (data.brent30Days?.["24h"]?.percent / 100)
      //   * countryConfig?.pass_through_rate
      //   * sectorConfig?.sensitivity_normalised
      //   * data?.spendBucket

      // cost_impact
      const calcobj = Math.round((brent30Days / 100) * countryConfig.pass_through_rate * sectorConfig.sensitivity_normalised * data.spendBucket)

      let obj = {
        country: countryConfig.name,
        pass_through_rate: countryConfig.pass_through_rate,
        sensitivity_score: sectorConfig.sensitivity_normalised,
        spend_bracket: data.spendBucket,
        brent_30_days_move: brent30Days,
        sectorName: sectorConfig.display_name,
        impactLag: countryConfig.lag_midpoint_days + sectorConfig.lag_adjustment_days,
        currentPrice: data.currentPrice,
        formattedPrice: data.formattedPrice,
        additionalCostToday: todaysCost,
        totalCalc: calcobj,
        days_remaining: 0,
        latest_shock: null,
        last_shock: null,
        currency_symbol: countryConfig.symbol,
        currency: countryConfig.currency,
        alert_threshold: 1
      }

      await syncBrentObject(id,obj)

      setBrentData(obj);
      localStorage.setItem('brentObj', JSON.stringify(obj))
      setBrentChanges(data.brent30Days)
      fetchSignals(id)
      SetLoading(false)
      await shockCalculator(brent30Days, (countryConfig.lag_midpoint_days + sectorConfig.lag_adjustment_days)
        , sectorConfig.sensitivity_score, countryConfig.pass_through_rate, calcobj, data.currentPrice, data.spendBucket)
      // const scenarioPrices = await calculateScenarioPrices(data.currentPrice, brent30Days);


      calculateBaseLine(calcobj, data.spendBucket)
      calculateMarginImpact(calcobj, data.spendBucket)
    } else {
      toast.error('Unable to get user Id for latest data')
    }
  };


  const upsertImpactEvent = async (shock: number, totalCalc: number) => {

    let userData = JSON.parse(localStorage.getItem('userData') || '')
    if (userData) {
      const user_id = userData?.id;

      let payload = {
        user_id: user_id,
        new_cost_impact: totalCalc,
        shock_index: shock
      }
      const response = await fetch('/api/impact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      let data = await response.json();

      let lastShockVal = getRiskBand(data?.event?.last_shock)
      let latestShockVal = getRiskBand(data?.event?.latest_shock)


      setBrentData((prev: any) => ({
        ...prev,
        days_remaining: data?.event?.days_remaining,
        last_shock: lastShockVal,
        latest_shock: latestShockVal,
      }))

      let obj = {
        days_remaining: data?.event?.days_remaining,
        last_shock: lastShockVal,
        latest_shock: latestShockVal,
      }

      localStorage.setItem('shockObj', JSON.stringify(obj))
    } else {
      toast.error('Unable to get user Id for impact event')
    }
  };

  const getRiskBand = (latestShock: number): (RiskBand & { riskLevel: string }) | null => {
    let riskBands = ShockThresHolds['risk_bands']
    const entry = Object.entries(riskBands).find(
      ([, band]) =>
        latestShock >= band.min &&
        latestShock <= band.max
    );

    if (!entry) {
      return null;
    }

    const [riskLevel, riskData] = entry;

    return {
      riskLevel,
      ...riskData
    };
  };

  useEffect(() => {
    fetchLatestData();
  }, []);

  const stats = [
    {
      title: "Annualised Impact",
      value: formatCurrency(brentData.totalCalc * 12),
      subtitle: "If trajectory holds",
    },
    {
      title: "Margin Impact",
      value: ` ${marginImpact > 0 ? '+' : '-'} ${marginImpact.toFixed(1)}%`,
      subtitle: "Based on mid spend",
    },
    {
      title: "Pass-through",
      value: brentData.pass_through_rate * 100,
      subtitle: `${userObj?.preference?.country?.label} • 12mo avg`,
    },
    {
      title: "Arrives In",
      value: brentData.impactLag,
      subtitle: `${brentData.sectorName} sector lag`,
    },
  ];

  const scenarios = [
    {
      name: "Bear",
      price: `$${scenariosCalc.bearPrice}`,
      probability: regimeList?.bear + '%',
      impact: `${formatCurrency(Number(scenariosCalc.bear))}`,
      bg: "bg-red-50",
      border: "border-red-200",
      color: "text-red-500",
    },
    {
      name: "Base",
      price: `$${scenariosCalc.basePrice}`,
      probability: regimeList?.base + '%',
      impact: `${formatCurrency(Number(scenariosCalc.base))}`,
      bg: "bg-violet-50",
      border: "border-violet-200",
      color: "text-violet-600",
    },
    {
      name: "Bull",
      price: `$${scenariosCalc.bullPrice}`,
      probability: regimeList?.bull + '%',
      impact: `${formatCurrency(Number(scenariosCalc.bull))}`,
      bg: "bg-emerald-50",
      border: "border-emerald-200",
      color: "text-emerald-600",
    },
  ];

  const shockCalculator = async (brent30Days: number, impactLag: number, sensitivity_score: number, pass_through_rate: number, cost_impact: number, currentPrice: number
    , spendBucket: number
  ) => {
    let shock = ShockThresHolds['formula_weights']
    const Momentum_Score = Math.min(100, Math.abs(brent30Days) * 10);
    const InverseLag_Score = Math.max(0, 100 - (impactLag * 5));
    const passThroughScore = pass_through_rate * 100;

    const cal = (Momentum_Score * shock.brent_momentum) +
      (sensitivity_score * shock.sector_sensitivity) +
      (passThroughScore * shock.pass_through_rate) +
      (InverseLag_Score * shock.inverse_lag);

    const finalShock = Math.round(cal);


    let riskData = {}
    let risk = ''

    if (cal >= 75) {
      risk = 'HIGH'
      riskData = ShockThresHolds.risk_bands.HIGH
    } else if (cal >= 50 && cal <= 74) {
      risk = 'MEDIUM'
      riskData = ShockThresHolds.risk_bands.MEDIUM
    } else if (cal >= 25 && cal <= 49) {
      risk = 'LOW'
      riskData = ShockThresHolds.risk_bands.LOW
    } else {
      risk = 'MINIMAL'
      riskData = ShockThresHolds.risk_bands.MINIMAL

    }
    setShockVal({
      shock: finalShock,
      riskLevel: risk,
      risk: riskData
    })

    calculateProbability(finalShock, currentPrice, brent30Days, spendBucket)
    await upsertImpactEvent(finalShock, cost_impact)
  }


  type RegimeName = keyof typeof ScenarioRules.market_regimes;

  const calculateProbability = (shock: number, currentPrice: number, brent30Days: number
    , spendBucket: number
  ) => {
    let regimeName: RegimeName;

    if (brent30Days > 0.05 && shock > 70) {
      regimeName = "strong_uptrend";
    } else if (brent30Days >= 0.02 && brent30Days <= 0.05) {
      regimeName = "moderate_uptrend";
    } else if (brent30Days > -0.02 && brent30Days < 0.02) {
      regimeName = "flat_sideways";
    } else if (brent30Days <= -0.02 && brent30Days >= -0.05) {
      regimeName = "moderate_downtrend";
    } else {
      regimeName = "strong_downtrend";
    }

    const regime = ScenarioRules.market_regimes[regimeName];

    setRegimeList({
      regime: regimeName,
      bear: Math.round(regime.bear_probability * 100),
      base: Math.round(regime.base_probability * 100),
      bull: Math.round(regime.bull_probability * 100),
    });

    const basePrice = currentPrice * (1 + brent30Days / 100);
    const baseChange = spendBucket * (Math.abs(basePrice - 100) / 100)


    const bearMove = basePrice * regime.bear_probability;
    const bullMove = basePrice * regime.bull_probability;

    const bearPrice = basePrice - bearMove;
    const bullPrice = basePrice + bullMove;

    const bearChange = spendBucket * ((basePrice * regime.bear_probability) / 100);
    const bullChange = spendBucket * ((basePrice * regime.bull_probability) / 100);

    setScenariosCalc({
      base: Math.round(baseChange).toString(),
      bull: convertToDecimal(bullChange),
      bear: convertToDecimal(bearChange),
      bullPrice: Number(convertToDecimal(bullPrice)),
      basePrice: Number(convertToDecimal(basePrice)),
      bearPrice: Number(convertToDecimal(bearPrice))
    });

  };

  const calculateBaseLine = (cost_impact: number, budget: number) => {
    let cal = (cost_impact / budget) * 100
    setBaselinePercent(cal)
  }

  const getLastMonthName = (): string => {
    const date = new Date();
    date.setMonth(date.getMonth() - 1);

    let name = date.toLocaleString("en-US", {
      month: "long",
    });
    return name + " baseline"
  };


  const calculateScenarioPrices = async (
    currentPrice: number,
    brent30Days: number
  ) => {
    const response = await fetch("/api/volatility_30d");
    const data = await response.json();
    const prices = ScenarioRules["price_targets"];
    const base = currentPrice * (1 + brent30Days / 100);
    // const bull = base + data.volatility * prices.bull_multiplier;
    // const bear = base - data.volatility * prices.bear_multiplier;

    const volatilityMove = currentPrice * (data.volatility / 100);
    const bull = base + volatilityMove * prices.bull_multiplier;
    const bear = base - volatilityMove * prices.bear_multiplier;

    return {
      base,
      bull,
      bear,
    };
  };

  const calculateMarginImpact = (cost_impact: number, monthlySpend: number,) => {
    let fuel_exposure = onboarding_mappings['fuel_exposure'];
    let expoMultiplier = fuel_exposure['low']['multiplier']
    const exposedSpend = monthlySpend * expoMultiplier;
    let impact = cost_impact / (monthlySpend / expoMultiplier) * 100
    setMarginImpact(impact)
  }


  const accuracy = [
    { label: "Last 90 days", value: "83%" },
    { label: "Last month", value: "81%" },
    { label: "Direction correct", value: "10 / 12" },
    { label: "Avg timing error", value: "±1.8 days", purple: true },
  ];

  const initialProfile = [
    { label: "Industry", value: "Logistics" },
    { label: "Country", value: "Germany" },
    { label: "Fuel spend", value: "Mid · €30K–€75K" },
    { label: "Contract", value: "Variable rate" },
  ];

  const [editing, setEditing] = useState(false);
  const [profile, setProfile] = useState(initialProfile);

  const updateProfile = (index: number, value: string) => {
    setProfile((previous) =>
      previous.map((item, i) =>
        i === index ? { ...item, value } : item
      )
    );
  };

  const downloadReport = () => {
    const report = [
      "April 2026 - Finance Edition",
      "",
      "Cost variance: +€8,400 — fully market-driven",
      "May reserve recommended: €3,200",
      "Predicted 9 days early by BrentLens",
    ].join("\n");

    const blob = new Blob([report], {
      type: "text/plain;charset=utf-8",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "april-2026-finance-report.txt";
    link.click();

    URL.revokeObjectURL(url);
  };

  const sendReport = () => {
    const subject = encodeURIComponent(
      "April 2026 Finance Report"
    );

    const body = encodeURIComponent(
      "Please find my April 2026 Finance Report attached."
    );

    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  };

  const copySnapshot = async () => {
    const snapshot = `BrentLens — CFO Finance Snapshot
      Monthly Variance: ${formatCurrency(brentData.totalCalc)} vs ${getLastMonthName()}

      Annualised Impact: ${formatCurrency(brentData.totalCalc * 12)} if trend holds
      Budget Risk: ${brentData.latest_shock?.riskLevel}
      Forecast Reliability: 72%

      Primary Drivers:
      • Brent crude +4.1% accelerating
      • ${brentData.pass_through_rate * 100}
      • ${brentData.sectorName} sector exposure remains high`;

    try {
      await navigator.clipboard.writeText(snapshot);
      toast.success("Finance snapshot copied!");
    } catch (error) {
      console.error("Failed to copy snapshot:", error);
      toast.error("Unable to copy. Please try again.");
    }
  };

  const fetchSignals = async (userId: string) => {
  try {
    setSignalsLoading(true);
    const res = await fetch(`/api/signals/${userId}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('Failed to fetch AI signals');
    const json = await res.json();
    setSignals(json.signals ?? []);
    // debugger
    localStorage.setItem("signalItems",JSON.stringify(json.signals) ?? [])
    localStorage.setItem(
      'keyDriversData',
      JSON.stringify({
        key_drivers: json.key_drivers ?? [],
        executive_recommendation: json.executive_recommendation ?? '',
      })
    );

    localStorage.setItem(
  'scenarioAnalysis',
  JSON.stringify(json.scenario_analysis ?? {})
);

localStorage.setItem(
  'procurementSignal',
  JSON.stringify({
    ...(json.procurement_signal ?? {}),
    updated_at: json.updated_at ?? new Date().toISOString(),
  })
);

  } catch (err) {
    console.error('Signals fetch error:', err);
    toast.error('Could not load AI intelligence signals');
  } finally {
    setSignalsLoading(false);
  }
};

const syncBrentObject = async (userId: string, brentPayload: Record<string, any>, invalidateCache = false) => {
  await fetch('/api/user/userSettings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId,
      invalidateCache, // pass `true` when user edits profile settings, `false` on routine page load
      brentObject: brentPayload,
    }),
  });
};

  return (
    <>
      <div className="py-10">
        {
          !loading ?
            <>
              {/* one */}
              <div className="w-fit overflow-hidden rounded-2xl border border-gray-200 bg-gray-50 m-auto ">
                <div className="grid grid-cols-5 divide-x divide-gray-200 gap-25">

                  {/* Status */}
                  <div className="flex items-center gap-3 border-l-4 border-red-500 px-6 py-5">
                    <div className="relative flex-shrink-0">
                      <div className="h-3 w-3 rounded-full bg-emerald-400" />
                      <div className="absolute inset-0 h-3 w-3 animate-ping rounded-full bg-emerald-400 opacity-60" />
                    </div>

                    <p className="text-xs font-bold uppercase tracking-[0.15em] text-red-500">
                      Since Yesterday
                    </p>
                  </div>

                  {/* Brent */}
                  <div className="px-6 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-gray-500">
                      Brent Move
                    </p>

                    <div className="mt-1 flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-red-500" />
                      <span className="text-sm font-bold text-red-500">
                        ${(brentChanges?.['24h']?.amount.toString())}
                      </span>
                      <span className="text-lg font-semibold text-red-500">
                        {brentChanges?.['24h']?.percent.toString()}%
                      </span>
                    </div>

                    <p className="mt-1 text-sm text-gray-500">
                      Today
                    </p>
                  </div>

                  {/* Cost */}
                  <div className="px-6 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-gray-500">
                      Your Cost Added
                    </p>

                    <div className="mt-1 flex items-center gap-2">
                      {/* <IndianRupee className="h-4 w-4 text-red-500" /> */}
                      <span className="text-sm font-bold text-red-500">
                        {formatCurrency(Number(brentData.additionalCostToday?.toFixed(2)))}
                      </span>
                    </div>

                    <p className="mt-1 text-sm text-gray-500">
                      Additional today
                    </p>
                  </div>

                  {/* Time */}
                  <div className="px-6 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-gray-500">
                      Time to Impact
                    </p>

                    <div className="mt-1 flex items-center gap-2">
                      <Clock3 className="h-4 w-4 text-red-500" />
                      <span className="text-sm font-bold text-red-500">
                        {brentData.days_remaining + 1} days → {brentData.days_remaining} days
                      </span>
                    </div>

                    <p className="mt-1 text-sm text-gray-500">
                      Getting closer
                    </p>
                  </div>

                  {/* Risk */}
                  <div className="px-6 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-gray-500">
                      Risk Level
                    </p>

                    <div className="mt-1 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-red-500" />
                      <span className="text-sm font-bold text-red-500">
                        {brentData.last_shock?.riskLevel ?? 'N/A'} → {brentData.latest_shock?.riskLevel ?? 'N/A'}
                      </span>
                    </div>

                    <p className="mt-1 text-sm text-gray-500">
                      Threshold crossed
                    </p>
                  </div>
                </div>
              </div>

              {/* two */}
              <div className="w-370 mt-4 gap-45 m-auto flex items-center justify-between rounded-2xl border border-gray-200 bg-white px-8 py-6 shadow-sm">
                {/* Left Section */}
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.25em] text-violet-600">
                    {brentData.sectorName} · {brentData.country} · {getLastMonthName().split(' ')[0]} {new Date().getFullYear()}
                  </p>

                  <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
                    Know your fuel cost increase before it reaches your business.
                  </h1>
                </div>

                {/* Right Section */}
                <div className="flex items-center gap-4">
                  <button
				    onClick={() => setActiveTab('settings')}
                    className="
						rounded-xl
						border border-gray-300
						bg-white
						cursor-pointer
						px-6
						py-3
						text-base
						font-semibold
						text-slate-700
						transition
						hover:bg-gray-50
					"
                  >
                    Edit Profile
                  </button>

                  <button
				    onClick={() => setActiveTab('reports')}
                    className="
        flex items-center gap-2
        rounded-xl
        bg-gradient-to-r
        from-violet-600
        to-sky-500
        px-6
        py-3
        text-base
        font-semibold
        text-white
        shadow-lg
        shadow-violet-500/20
        transition
        hover:scale-[1.02]
      "
                  >
                    <Download className="h-5 w-5" />
                    Download Report
                  </button>
                </div>
              </div>


              {/* three */}
              <div className="w-370 m-auto mt-5">
                <div className="grid grid-cols-12 gap-5">
                  {/* LEFT */}
                  <div className="col-span-9 space-y-4">
                    {/* Header */}
                    <div className="rounded-2xl border border-rose-200 bg-gradient-to-r from-rose-50 to-white">
                      <div className="grid grid-cols-5">
                        <div className="border-r p-6">
                          <p className="text-xs font-semibold tracking-widest uppercase text-slate-500">
                            Cost Shock Index
                          </p>
                          <div className="mt-2 flex items-end">
                            <span className="text-5xl font-bold text-red-500">
                              {shockVal.shock}
                            </span>
                            <span className="mb-2 text-sm text-slate-500">
                              /100
                            </span>

                          </div>

                          <p className="mt-3 text-red-500 font-bold text-xs uppercase">
                            {shockVal.riskLevel} · {shockVal.risk?.action}
                          </p>

                        </div>


                        <div className="border-r last:border-none p-5"
                        >
                          <p className="text-xs uppercase tracking-widest text-slate-500 font-bold">
                            Brent Momentum
                          </p>

                          <h3 className="mt-2 text-lg font-bold">
                            {brentData.brent_30_days_move} %
                          </h3>

                          <div className="mt-3 h-1 rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-orange-500"
                              style={{ width: `50%` }}
                            />
                          </div>

                          <p className="mt-2 text-xs text-slate-500">
                            Accelerating 30D
                          </p>
                        </div>

                        {/* Sector Sensitivity */}
                        <div className="border-r last:border-none p-5"
                        >
                          <p className="text-xs uppercase tracking-widest text-slate-500 font-bold">
                            Sector Sensitivity
                          </p>

                          <h3 className="mt-2 text-lg font-bold">
                            {brentData.sensitivity_score * 100} /100
                          </h3>

                          <div className="mt-3 h-1 rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-orange-500"
                              style={{ width: `50%` }}
                            />
                          </div>

                          <p className="mt-2 text-xs text-slate-500">
                            {brentData.sectorName}
                          </p>
                        </div>

                        {/* Pass-Through Rate */}
                        <div className="border-r last:border-none p-5"
                        >
                          <p className="text-xs uppercase tracking-widest text-slate-500 font-bold">
                            Pass-Through Rate
                          </p>

                          <h3 className="mt-2 text-lg font-bold">
                            {brentData.pass_through_rate * 100} %
                          </h3>

                          <div className="mt-3 h-1 rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-orange-500"
                              style={{ width: `50%` }}
                            />
                          </div>

                          <p className="mt-2 text-xs text-slate-500">
                            Germany model
                          </p>
                        </div>

                        {/* Impact Lag */}
                        <div className="border-r last:border-none p-5"
                        >
                          <p className="text-xs uppercase tracking-widest text-slate-500 font-bold">
                            Impact Lag
                          </p>

                          <h3 className="mt-2 text-lg font-bold">
                            {brentData.impactLag} days
                          </h3>

                          <div className="mt-3 h-1 rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-orange-500"
                              style={{ width: `50%` }}
                            />
                          </div>

                          <p className="mt-2 text-xs text-slate-500">
                            Short — fast exposure
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Main Forecast */}
                    <div className="relative overflow-hidden rounded-2xl border border-violet-200 bg-gradient-to-br from-indigo-50 via-white to-violet-50 p-7">
                      <div className="absolute -right-12 -top-10 h-72 w-72 rounded-full bg-violet-200/30" />
                      <div className="flex justify-between">
                        <div>
                          <p className="text-xs uppercase tracking-widest text-slate-500 font-bold">
                            Expected Fuel Cost Increase
                          </p>
                          <div className="mt-3 inline-flex border border-red-400 rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-500">
                            ● Budget Risk • {brentData.latest_shock?.riskLevel}
                          </div>
                          <h1 className="mt-6 text-7xl font-bold text-violet-600">
                            {formatCurrency(brentData.totalCalc)}
                          </h1>
                          <p className="mt-2 text-xl font-semibold text-red-500">
                            {percentFormatter(baselinePercent.toString())}
                            {baselinePercent > 0 ? ' above ' : ' below '}
                            {getLastMonthName()}
                          </p>

                        </div>

                        <div className="rounded-full bg-violet-100 border border-violet-400 px-4 py-2 text-xs font-semibold text-violet-600 h-fit">
                          Forecast Reliability 72%
                        </div>

                      </div>

                      {/* Budget */}

                      <div className="mt-10 rounded-xl bg-rose-100/60 p-6 flex items-center justify-between bg-[linear-gradient(90deg,theme(colors.gray.100)_55%,theme(colors.rose.100)_45%)]">

                        <div className=''>
                          <p className="text-xs uppercase tracking-wide  text-slate-500 font-semibold">
                            Monthly Fuel Budget
                          </p>
                          <h2 className="text-xl text-gray-500 font-bold">
                            {formatCurrency(brentData.spend_bracket)}
                          </h2>
                        </div>
                        <ArrowRight className="text-red-500" />
                        <div className="">
                          <div className=' '>
                            <p className="text-xs uppercase tracking-wide text-slate-500 font-semibold">
                              Revised Forecast
                            </p>
                            <h2 className="text-xl font-bold text-red-500">
                              {formatCurrency(Math.round(Number(brentData.spend_bracket) + Number(convertToDecimal(brentData.totalCalc))))}
                            </h2>
                          </div>
                        </div>
                      </div>

                      {/* Stats */}

                      <div className="mt-5 grid grid-cols-2 gap-4">
                        {stats.map((item) => (
                          <div
                            key={item.title}
                            className="rounded-xl border border-gray-300 bg-gray-200 p-2 "
                          >
                            <p className="text-xs uppercase tracking-widest text-slate-500 font-semibold">
                              {item.title}
                            </p>
                            <h3 className="mt-2 text-lg font-bold">
                              {item.value}
                            </h3>
                            <p className="mt-1 text-xs text-slate-500">
                              {item.subtitle}
                            </p>
                          </div>
                        ))}
                      </div>
                      {/* <div className="mt-5 rounded-xl border border-gray-300 bg-gray-200 p-5 flex justify-between">
                        <span className="text-xs uppercase tracking-widest text-slate-500 font-semibold">
                          Why this estimate?
                        </span>
                        <button className="text-xs font-semibold text-slate-600 hover:text-black">
                          ▶ Show Basis
                        </button>
                      </div> */}
                    </div>
                    <BrentForecastChart />
                    <ProcurementActionSignal />
                    <ExposureProfile fuel_sensitivity={(brentData.sensitivity_score * 100) / 100}
                      impact_lag={brentData.impactLag}
                      pass_through_rate={(brentData.pass_through_rate * 100)}
                      risk_category={shockVal.riskLevel}
                      shock_index={shockVal.shock}
                    />

                  </div>
                  {/* RIGHT */}

                  <div className="col-span-3 space-y-4">
                    {/* Outlook */}
                    <div className="rounded-2xl  bg-white">
                      <div className="flex items-center justify-between border-b border-slate-300 p-5">
                        <span className="text-xs font-bold tracking-wider uppercase text-slate-600">
                          Impact Outlook
                        </span>
                        <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-violet-600">
                          PRO
                        </span>
                      </div>
                      <div className="p-5">
                        <div className="flex items-end gap-2">
                          <h2 className="text-2xl font-bold">
                            ${brentData.currentPrice + (1 + brentData.brent_30_days_move)}
                          </h2>

                          <span className="pb-2 text-red-500 font-semibold">
                            Rising ↑
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-slate-500">
                          30-day Brent forecast
                        </p>

                        <div className="mt-6 flex justify-between text-xs font-semibold">
                          <span>Forecast Reliability</span>
                          <span className="text-violet-600">72%</span>
                        </div>

                        <div className="mt-2 h-1 rounded-full bg-slate-200">
                          <div className="h-full w-[72%] rounded-full bg-gradient-to-r
                              from-violet-600
                              to-sky-500" />
                        </div>

                        <div className="mt-5 space-y-3">

                          {scenarios.map((item) => (
                            <div
                              key={item.name}
                              className={`rounded-xl border p-4 ${item.bg} ${item.border}`}
                            >
                              <div className="flex justify-between text-xs">
                                <div>
                                  <p className={`font-bold ${item.color}`}>
                                    {item.name}
                                  </p>
                                  <p className={`text-sm font-bold ${item.color}`}>
                                    {item.price}
                                  </p>
                                </div>
                                <div className="text-center text-xs text-slate-500">
                                  {item.probability}
                                </div>
                                <div className="text-right">
                                  <p className="text-xs uppercase text-slate-500">
                                    Your Impact
                                  </p>
                                  <p className={`font-bold ${item.color}`}>
                                    {item.impact}
                                  </p>
                                </div>
                              </div>
                            </div>
                          ))}

                        </div>

                        <button onClick={() => setActiveTab('scenario-planner')} className="text-xs mt-5 w-full rounded-xl bg-slate-100 border border-slate-200 py-3 font-semibold hover:bg-slate-50">
                          Full Analysis →
                        </button>

                      </div>

                    </div>

                    {/* Finance Snapshot */}
                    <div className="rounded-2xl bg-white">
                      <div className="flex justify-between border-b border-slate-300 p-5">
                        <span className="text-sm font-bold uppercase tracking-wider text-slate-600">
                          CFO Finance Snapshot
                        </span>
                        <button className="flex items-center gap-1 rounded-lg border px-3 py-1 text-xs"
                          onClick={copySnapshot}
                        >
                          <Copy size={14} />
                          Copy
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-3 p-5">
                        {[
                          ["Monthly Variance", `${formatCurrency(brentData.totalCalc)}`, `vs ${getLastMonthName()} baseline`],
                          ["Annualised", `${formatCurrency(brentData.totalCalc * 12)}`, "If trend holds"],
                          ["Budget Risk", `${brentData.latest_shock?.riskLevel ?? 'N/A'}`, "Action required"],
                          ["Reliability", "72%", "Forecast model"],
                        ].map(([title, value, sub]) => (
                          <div
                            key={title}
                            className="rounded-xl border bg-slate-100 p-4"
                          >
                            <p className="text-xs uppercase font-semibold tracking-wider text-slate-500">
                              {title}
                            </p>

                            <h3 className="mt-2 text-sm font-bold">
                              {value}
                            </h3>

                            <p className="mt-1 text-xs text-slate-500">
                              {sub}
                            </p>

                          </div>
                        ))}

                      </div>

                      <div className="border-t border-slate-300 p-5">

                        <h4 className="text-xs font-bold uppercase tracking-widest text-slate-500">
                          Primary Drivers
                        </h4>

                        <ul className="mt-3 space-y-2 text-xs text-slate-600 list-disc pl-5">
                          <li>Brent crude +4.1% accelerating</li>
                          <li>Germany pass-through rate 78%</li>
                          <li>Logistics sector exposure remains high</li>
                          <li>Forecast reliability at 72%</li>
                        </ul>

                      </div>


                    </div>
                    {/*  */}
                    <div className="mx-auto flex w-full max-w-[340px] flex-col gap-3">

                      {/* Historical Accuracy */}
                      <section className="rounded-2xl border border-[#e8e9ed] bg-white px-5 pb-3 pt-4 shadow-[0_2px_5px_rgba(0,0,0,0.06)]">
                        <h2 className="text-[12px] font-bold uppercase tracking-[1px] text-[#64748b]">
                          Historical Accuracy
                        </h2>

                        <div className="mt-3">
                          {accuracy.map((item) => (
                            <div
                              key={item.label}
                              className="flex items-center justify-between border-b border-[#e8e9ed] py-[7px] last:border-b-0"
                            >
                              <span className="text-[14px] text-[#64748b]">
                                {item.label}
                              </span>

                              <span
                                className={`text-[17px] font-bold ${item.purple
                                  ? "text-[#9b7aff]"
                                  : "text-[#00b987]"
                                  }`}
                              >
                                {item.value}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="mt-3 rounded-[11px] border border-[#a5ebd7] bg-[#e2f7f0] px-3 py-3 text-[12px] leading-[17px] text-[#00a980]">
                          83% directional accuracy over 90 days · off by just ±1.8 days on average
                        </div>
                      </section>

                      {/* Monthly Report */}
                      <section className="rounded-2xl border border-[#e8e9ed] bg-white px-5 pb-3 pt-4 shadow-[0_2px_5px_rgba(0,0,0,0.06)]">
                        <div className="flex items-center justify-between border-b border-[#e8e9ed] pb-3">
                          <h2 className="text-[12px] font-bold uppercase tracking-[1px] text-[#64748b]">
                            Monthly Report
                          </h2>

                          <span className="rounded-full border border-[#d4c2ff] bg-[#f3edff] px-2.5 py-[2px] text-[11px] font-semibold leading-[14px] text-[#9b7aff]">
                            PRO
                          </span>
                        </div>

                        <div className="mt-3 rounded-xl border border-dashed border-[#c9cbd1] bg-[#f1f1f3] p-3">
                          <div className="flex items-center gap-2.5">
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#d1d5db] bg-[#e0e2e6] text-[16px]">
                              📄
                            </div>

                            <div className="min-w-0">
                              <h3 className="text-[14px] font-bold leading-[18px] text-[#111827]">
                                April 2026 · Finance Edition
                              </h3>

                              <p className="text-[12px] leading-[15px] text-[#00b987]">
                                Ready
                              </p>
                            </div>
                          </div>

                          <div className="mt-3 space-y-1.5 text-[13px] leading-[18px] text-[#334155]">
                            <p>
                              → Cost variance +€8,400 — fully market-driven
                            </p>

                            <p>
                              → May reserve recommended: €3,200
                            </p>

                            <p className="text-[#9b7aff]">
                              → Predicted 9 days early by BrentLens
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex gap-2">
                          <button
                            onClick={downloadReport}
                            className="flex h-9 flex-1 items-center justify-center gap-1 rounded-[10px] bg-gradient-to-r from-[#7938f5] to-[#06a9d8] text-[14px] font-semibold text-white shadow-[0_4px_10px_rgba(123,59,239,0.2)] transition-opacity hover:opacity-90 active:scale-[0.98]"
                          >
                            <span aria-hidden="true">↓</span>
                            Download
                          </button>

                          <button
                            onClick={sendReport}
                            className="flex h-9 w-[84px] shrink-0 items-center justify-center gap-1 rounded-[10px] border border-[#d1d5db] bg-[#f9fafb] text-[13px] font-medium text-[#374151] transition-colors hover:bg-gray-100 active:scale-[0.98]"
                          >
                            <span aria-hidden="true">✉</span>
                            Send
                          </button>
                        </div>
                      </section>

                      {/* Your Profile */}
                      <section className="rounded-2xl border border-[#e8e9ed] bg-white px-5 pb-3 pt-4 shadow-[0_2px_5px_rgba(0,0,0,0.06)]">
                        <div className="flex items-center justify-between">
                          <h2 className="text-[12px] font-bold uppercase tracking-[1px] text-[#64748b]">
                            Your Profile
                          </h2>

                          <button
                            onClick={() => setActiveTab('settings')}
                            className="rounded-[10px] border border-[#d1d5db] bg-[#f9fafb] px-3 py-1.5 text-[13px] font-medium text-[#374151] transition-colors hover:bg-gray-100"
                          >
                            {editing ? "Done" : "Edit"}
                          </button>
                        </div>

                        <div className="mt-3">
                          {profile.map((item, index) => (
                            <div
                              key={item.label}
                              className="flex min-h-[30px] items-center justify-between gap-2 border-b border-[#e8e9ed] py-[6px] last:border-b-0"
                            >
                              <span className="shrink-0 text-[13px] text-[#64748b]">
                                {item.label}
                              </span>

                              {editing ? (
                                <input
                                  value={item.value}
                                  onChange={(event) =>
                                    updateProfile(index, event.target.value)
                                  }
                                  aria-label={item.label}
                                  className="w-full min-w-0 rounded border border-[#d1d5db] bg-white px-2 py-1 text-right text-[13px] font-semibold text-[#111827] outline-none focus:border-[#8b5cf6]"
                                />
                              ) : (
                                <span className="text-right text-[14px] font-semibold text-[#111827]">
                                  {item.value}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>

                        <div className="mt-3 rounded-[11px] border border-[#a5ebd7] bg-[#e2f7f0] px-3 py-3 text-[12px] leading-[17px] text-[#00b987]">
                          ✓ Profile complete · all numbers personalised
                        </div>
                      </section>

                    </div>
                    {/*  */}

                  </div>

                </div>
              </div>


            </>
            : LoaderOverlay()
        }

      </div>

    </>
  );
}