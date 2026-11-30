import { Save } from "lucide-react";
import ScenarioCard from "./ScenarioCard";
import BudgetComparison from "./BudgetComparison";
import ScenarioSlider from "./ScenarioSlider";
import { useEffect, useState } from "react";
import { ScenarioRules } from "@/configs/scenario_rules";
import { convertToDecimal, formatCurrency } from "@/utils/converter";
import { ShockThresHolds } from "@/configs/shock_thresholds";
import toast from "react-hot-toast";

export default function ScenarioPlanner() {
    type RegimeName = keyof typeof ScenarioRules.market_regimes;
    let userData = JSON.parse(localStorage.getItem('userData') || '')
    const id = userData?.id

    const [sliderValues, setSliderValues] = useState<any>({});
    const [brentValues, setbrentValues] = useState<any>({})
    const [shockValues, setShockValues] = useState<any>({})
    const [scenarioValues, setScenarioValues] = useState<any>({})
    const [regimeList, setRegimeList] = useState<any>();
    const [scenariosCalc, setScenariosCalc] = useState({
        base: '',
        basePrice: 0,
        bear: '',
        bearPrice: 0,
        bull: '',
        bullPrice: 0
    })
    const [scenarioNote, setscenarioNote] = useState({
        name: '',
        note: ''
    });

    const [loading, setLoading] = useState(false);
    const [scenarios, setScenarios] = useState<any[]>([]);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState("");

    const fetchData = () => {
        let brentObj = JSON.parse(localStorage.getItem('brentObj') || '');
        let shockObj = JSON.parse(localStorage.getItem('shockObj') || '')
        if (brentObj && shockObj) {
            setbrentValues(brentObj)
            setShockValues(shockObj)
            setScenarioValues({
                price: brentObj.currentPrice,
                impact: brentObj.totalCalc,
                budget: (Number(brentObj.spend_bracket) + Number(brentObj.totalCalc)).toString(),
                risk: shockObj?.latest_shock?.riskLevel,
                days: shockObj?.days_remaining + ' days'
            })
            shockCalculator(brentObj.brent_30_days_move, brentObj.impactLag, brentObj.sensitivity_score, brentObj.pass_through_rate
                , brentObj.currentPrice, brentObj.spend_bracket
            )
        }
    }

    const shockCalculator = async (brent30Days: number, impactLag: number, sensitivity_score: number, pass_through_rate: number, currentPrice: number
        , spendBucket: number
    ) => {
        let shock = ShockThresHolds['formula_weights']
        const Momentum_Score = Math.min(100, Math.abs(brent30Days) * 10);
        const InverseLag_Score = Math.max(0, 100 - (impactLag * 5));
        const passThroughScore = pass_through_rate * 100;

        const cal = (Momentum_Score * shock.brent_momentum) +
            ((sensitivity_score * 100) * shock.sector_sensitivity) +
            (passThroughScore * shock.pass_through_rate) +
            (InverseLag_Score * shock.inverse_lag);

        const finalShock = Math.round(cal);

        calculateProbability(finalShock, currentPrice, brent30Days, spendBucket)
    }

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


    useEffect(() => {
        fetchData()
        fetchScenarios(id)
    }, [])

    const handleSaveScenario = async () => {
        if (!scenarioNote.name) {
            toast.error('Scenario name is required')
            return
        }
        setSaving(true);

        const scenario = {
            price: scenarioValues.price,
            impact: scenarioValues.impact,
            budget: scenarioValues.budget,
            risk: scenarioValues.risk,
            user_id: id, // user id from login ,
            note: scenarioNote.note,
            scenario_name: scenarioNote.name
        };

        try {
            const response = await fetch("/api/scenarios", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(scenario),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(result.message || "Failed to save scenario");
            }

            toast.success("Scenario saved successfully!");
            fetchScenarios(id)
            setscenarioNote({
                name: '',
                note: ''
            })
        } catch (error) {
            toast.error(
                error instanceof Error
                    ? error.message
                    : "Something went wrong"
            );
        } finally {
            setSaving(false);
        }
    };

    const fetchScenarios = async (userId: string) => {
        setLoading(true);
        setMessage("");

        try {
            const response = await fetch(
                `/api/scenarios?userId=${encodeURIComponent(userId)}`
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.message || "Failed to fetch scenarios"
                );
            }

            setScenarios(result.records);
        } catch (error) {
            toast.error(
                error instanceof Error
                    ? error.message
                    : "Something went wrong"
            );
        } finally {
            setLoading(false);
        }
    };


    return (
        <main className="p-10 mx-40">
            <div className="m-auto space-y-6">
                <div className="flex items-start justify-between">
                    <div>
                        <p className="text-xs uppercase tracking-[0.25em] text-violet-600 font-semibold">
                            PRO FEATURE • LOGISTICS • GERMANY
                        </p>

                        <h1 className="text-2xl font-bold mt-2">
                            Scenario Planner
                        </h1>
                    </div>
                </div>

                {/* Banner */}

                <div className="rounded-xl border border-violet-200 bg-violet-100 px-6 py-3 text-violet-500">
                    Move the slider to model any Brent price scenario. Your personalised
                    cost impact updates live.
                </div>

                {/* Main */}

                <div className="grid gap-5 lg:grid-cols-[420px_1fr]">

                    <div className="">
                        <ScenarioSlider setScenarioValues={setScenarioValues} />
						
						<div className="rounded-3xl border border-gray-200 bg-white shadow-sm overflow-hidden mt-4">
							{/* Header */}
							<div className="border-b border-gray-200 px-6 py-3">
								<h2 className="text-sm font-bold uppercase tracking-[0.18em] text-slate-500">
									Scenario Notes
								</h2>
							</div>

							{/* Body */}
							<div className="p-3">
								<textarea
									rows={9}
									placeholder="Add notes about this scenario — contract decisions, budget implications, team briefing points..."
									onChange={(e) => setscenarioNote((x) => ({ ...x, note: e.target.value }))}
									className="
									w-full
									resize-y
									rounded-2xl
									border
									border-gray-300
									bg-white
									px-5
									py-4
									text-base
									text-slate-700
									placeholder:text-slate-400
									outline-none
									transition
									focus:border-violet-500
									focus:ring-4
									focus:ring-violet-100
								"
								/>
							</div>
						</div>
                    </div>
					


                    <div className="space-y-5">
                        <div className="grid md:grid-cols-3 gap-5">
                            <ScenarioCard
                                title="Current Situation"
                                price={brentValues.formattedPrice}
                                impact={brentValues.totalCalc}
                                budget={(Number(brentValues.spend_bracket) + Number(brentValues.totalCalc)).toString()}
                                risk={shockValues?.latest_shock?.riskLevel}
                                days={shockValues?.days_remaining + ' days'}
                            />

                            <ScenarioCard
                                active
                                title={"Your Scenario " + '$' + scenarioValues.price}
                                price={scenarioValues.price}
                                impact={scenarioValues.impact}
                                budget={scenarioValues.budget}
                                risk={scenarioValues.risk}
                                days={scenarioValues.days}
                            />

                            <ScenarioCard
                                danger
                                title={`Worst Case $${scenariosCalc.bullPrice}`}
                                price={'$' + `${scenariosCalc.bullPrice}`}
                                impact={`${scenariosCalc.bull}`}
                                budget={`${Number(brentValues.spend_bracket) + Number(scenariosCalc.bull)}`}
                                risk="CRITICAL"
                                days={(shockValues?.days_remaining - 2) + ' days'}
                            />

                        </div>

                        <BudgetComparison />
                    </div>
                    <div className=""></div>
					<div className="flex flex-col gap-4 sm:flex-row sm:items-end mb-4">
                            {/* Scenario Name */}
                            <div className="w-full ">
                                <input
                                    id="scenario-name"
                                    type="text"
                                    placeholder="scenario name"
                                    required
                                    value={scenarioNote.name}
                                    onChange={(e) =>
                                        setscenarioNote((x) => ({
                                            ...x,
                                            name: e.target.value,
                                        }))
                                    }
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-800 placeholder:text-slate-400 outline-none transition-all duration-200 focus:border-violet-500 focus:bg-white focus:ring-4 focus:ring-violet-100"
                                />
                            </div>

                            {/* Save Button */}
                            <button
                                type="button"
                                onClick={handleSaveScenario}
                                disabled={saving || !scenarioNote.name.trim()}
                                className="inline-flex h-12 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-6 text-sm font-semibold text-white shadow-md shadow-violet-200 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-violet-200 active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 sm:w-auto"
                            >
                                <Save size={18} />
                                {saving ? "Saving..." : "Save Scenario"}
                            </button>
                    </div>
                </div>
            </div>
            {scenarios.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-12 text-center">
                        <h3 className="text-lg font-semibold text-gray-900">
                            No saved scenarios yet
                        </h3>

                        <p className="mt-2 text-sm text-gray-500">
                            Save your first BrentLens scenario to see it here.
                        </p>
                    </div>
                ) : (

                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 mt-4">
                        {scenarios.map((scenario) => (
                            <div
                                key={scenario.id}
                                className="group overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg"
                            >
                                {/* Header */}
                                <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-5 py-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <p className="text-xs font-medium uppercase tracking-widest text-indigo-300">
                                                BrentLens · Scenario
                                            </p>

                                            <h3 className="mt-1 text-lg font-bold text-white">
                                                {scenario.scenario_name || 'Untitled'}
                                            </h3>
                                        </div>

                                        <span
                                            className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${scenario.risk === "HIGH"
                                                ? "bg-red-500/20 text-red-300 ring-1 ring-red-400/30"
                                                : scenario.risk === "MEDIUM"
                                                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/30"
                                                    : "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30"
                                                }`}
                                        >
                                            {scenario.risk} RISK
                                        </span>
                                    </div>
                                </div>

                                {/* Financial Details */}
                                <div className="space-y-4 p-5">
                                    <div className="grid grid-cols-3 gap-3">
                                        <div className="rounded-xl bg-slate-50 p-3">
                                            <p className="text-xs font-medium text-slate-500">
                                                Price
                                            </p>
                                            <p className="mt-1 break-words text-base font-bold text-slate-900">
                                                {formatCurrency(scenario.price,false)}
                                            </p>
                                        </div>

                                        <div className="rounded-xl bg-indigo-50 p-3">
                                            <p className="text-xs font-medium text-indigo-600">
                                                Impact
                                            </p>
                                            <p className="mt-1 break-words text-base font-bold text-indigo-950">
                                                { formatCurrency(scenario.impact,false)}
                                            </p>
                                        </div>

                                        <div className="rounded-xl bg-emerald-50 p-3">
                                            <p className="text-xs font-medium text-emerald-600">
                                                Budget
                                            </p>
                                            <p className="mt-1 break-words text-base font-bold text-emerald-950">
                                                {formatCurrency(scenario.budget,false)}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Note */}
                                    <div className="rounded-xl border border-slate-100 bg-white p-4">
                                        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
                                            Scenario Notes
                                        </p>

                                        <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-600">
                                            {scenario.note || "No notes added for this scenario."}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                    // Your grid of scenario cards
                )}
        </main>
    );
}