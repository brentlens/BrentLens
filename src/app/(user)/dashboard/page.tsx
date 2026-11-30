
// File: src/app/(user)/dashboard/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { DashboardTab, SystemTier } from '@/types/dashboard';
import { Navbar } from '@/components/dashboard/Navbar';
import { PriceStatusBar } from '@/components/dashboard/PriceStatusBar';
import DashboardHome from '@/components/dashboard/DashboardHome';
import CostOutlook from '@/components/costOutlook/CostOutlook';
import ScenarioPlanner from '@/components/scenarioPlanner/ScenarioPlanner';
import MonthlyVarianceReports from '@/components/Reports/MonthlyVarianceReports';
import SettingsPage from '@/components/dashboard/SettingsPage';
import MarketingSignal from '@/components/marketingSignal/MarketingSignal';
import ImpactHistory from '@/components/impactHistory/ImpactHistory';

export default function DashboardClientPage() {
  const [activeTab, setActiveTab] = useState<DashboardTab>('dashboard');
  const [tier, setTier] = useState<SystemTier>('pro');
  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [brentPrice, setBrentPrice] = useState<number>(87.42);
  const [priceChangePercent, setPriceChangePercent] = useState<number>(1.44);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const renderActiveComponent = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <DashboardHome 
            setActiveTab={setActiveTab} 
            tier={tier} 
            setTier={setTier} 
          />
        );
      case 'cost-outlook':
        return (
          <CostOutlook/>
        );
      case 'scenario-planner':
        return (
          <ScenarioPlanner/>
        );
      case 'reports':
        return (
          <MonthlyVarianceReports/>
        );
      case 'market-signals':
        return (
          <MarketingSignal/>
          // <div className="page active" style={{ padding: '20px 28px' }}>
          //   <h2 className="sec-title">Real-Time Market Signals</h2>
          //   <p className="sec-sub">Upstream price alert feed container placeholder.</p>
          // </div>
        );
      case 'impact-history':
        return <ImpactHistory />;
      case 'settings':
        return (
          <SettingsPage/>
        );
      default:
        return <DashboardHome setActiveTab={setActiveTab} tier={tier} setTier={setTier} />;
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--ink)' }}>
      <Navbar 
        activeTab={activeTab} 
        setActiveTab={setActiveTab} 
        tier={tier} 
        theme={theme} 
        setTheme={setTheme} 
        brentPrice={brentPrice} 
      />
      <PriceStatusBar 
        initialBrentPrice={brentPrice} 
        initialPriceChangePercent={priceChangePercent} 
      />
      <div className="page-wrap">
        {renderActiveComponent()}
      </div>
    </div>
  );
}