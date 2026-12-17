import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  LayoutDashboard,
  Moon,
  ShieldAlert,
  Sun,
  Ticket,
} from 'lucide-react';
import {
  FinancialLedgerData,
  MainTab,
  RouterStatusInfo,
  VoucherSaleRecord,
} from './types/network';
import { MenuUtama } from './components/MenuUtama';
import { LiveMonitoring } from './components/LiveMonitoring';
import { HotspotVoucherManager } from './components/HotspotVoucherManager';
import { PppoeManager } from './components/PppoeManager';
import { RevenueReports } from './components/RevenueReports';
import { MikrotikConnectModal } from './components/MikrotikConnectModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

const LEDGER_LOCAL_KEY = 'mikro_ledger_v1';
const THEME_KEY = 'topoaset_theme_v1';

function loadLocalLedger(): FinancialLedgerData {
  try {
    const raw = localStorage.getItem(LEDGER_LOCAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as FinancialLedgerData;
      if (parsed && Array.isArray(parsed.voucherSales) && Array.isArray(parsed.pppoeInvoices)) {
        return parsed;
      }
    }
  } catch {
    // Gunakan ledger kosong jika localStorage belum ada
  }
  return { voucherSales: [], pppoeInvoices: [] };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('utama');
  const [ledger, setLedger] = useState<FinancialLedgerData>(loadLocalLedger);

  // Token sesi MikroTik disimpan hanya di memori React
  const [mikrotikToken, setMikrotikToken] = useState<string | null>(null);
  const [routerStatus, setRouterStatus] = useState<RouterStatusInfo>({
    connected: false,
    source: 'none',
  });
  const [showConnectModal, setShowConnectModal] = useState(false);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Abaikan error penyimpanan tema
    }
  }, [isDark]);

  // Muat ledger dari server saat aplikasi dibuka (jika server memiliki data tersimpan)
  useEffect(() => {
    let active = true;
    fetch('/api/ledger')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: FinancialLedgerData | null) => {
        if (!active || !data) return;
        if (
          Array.isArray(data.voucherSales) &&
          Array.isArray(data.pppoeInvoices) &&
          (data.voucherSales.length > 0 || data.pppoeInvoices.length > 0)
        ) {
          setLedger(data);
          try {
            localStorage.setItem(LEDGER_LOCAL_KEY, JSON.stringify(data));
          } catch {
            // Abaikan error localStorage
          }
        }
      })
      .catch(() => {
        // Tetap gunakan cache localStorage jika offline
      });
    return () => {
      active = false;
    };
  }, []);

  const persistLedger = useCallback((next: FinancialLedgerData) => {
    setLedger(next);
    try {
      localStorage.setItem(LEDGER_LOCAL_KEY, JSON.stringify(next));
    } catch {
      // Abaikan error localStorage
    }
    fetch('/api/ledger', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    }).catch(() => {
      // Abaikan jika offline; data tetap tersimpan di localStorage
    });
  }, []);

  const authHeaders = useMemo<Record<string, string>>(() => {
    const headers: Record<string, string> = {};
    if (mikrotikToken) {
      headers.Authorization = `Bearer ${mikrotikToken}`;
    }
    return headers;
  }, [mikrotikToken]);

  const checkRouterStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/mikrotik/status', { headers: authHeaders });
      const data = (await res.json()) as RouterStatusInfo;
      setRouterStatus(data);
    } catch {
      setRouterStatus({ connected: false, source: 'none' });
    }
  }, [authHeaders]);

  useEffect(() => {
    checkRouterStatus();
  }, [checkRouterStatus]);

  const handleDisconnectRouter = async () => {
    try {
      await fetch('/api/mikrotik/disconnect', {
        method: 'POST',
        headers: authHeaders,
      });
    } catch {
      // Abaikan error disconnect jaringan
    }
    setMikrotikToken(null);
    setRouterStatus({ connected: false, source: 'none' });
  };

  const handleRecordVoucherSale = useCallback(
    (sale: { profile: string; batchNote: string; quantity: number; unitPrice: number }) => {
      const now = new Date();
      const rec: VoucherSaleRecord = {
        id: `vs-${Date.now()}`,
        date: now.toISOString().slice(0, 10),
        profile: sale.profile,
        batchNote: sale.batchNote,
        quantity: sale.quantity,
        unitPrice: sale.unitPrice,
        totalAmount: sale.quantity * sale.unitPrice,
        source: 'mikrotik',
        createdAt: now.toISOString(),
      };
      persistLedger({
        ...ledger,
        voucherSales: [rec, ...ledger.voucherSales],
      });
    },
    [ledger, persistLedger]
  );

  const handleDeleteVoucherSale = useCallback(
    (id: string) => {
      persistLedger({
        ...ledger,
        voucherSales: ledger.voucherSales.filter((item) => item.id !== id),
      });
    },
    [ledger, persistLedger]
  );

  const handleUpsertVoucherSale = useCallback(
    (record: VoucherSaleRecord) => {
      const exists = ledger.voucherSales.some((item) => item.id === record.id);
      const nextSales = exists
        ? ledger.voucherSales.map((item) => (item.id === record.id ? record : item))
        : [record, ...ledger.voucherSales];
      persistLedger({
        ...ledger,
        voucherSales: nextSales,
      });
    },
    [ledger, persistLedger]
  );

  const handleSyncPppoeIsolateStatus = useCallback(
    (username: string, isolated: boolean) => {
      const currentMonth = new Date().toISOString().slice(0, 7);
      const hasMatching = ledger.pppoeInvoices.some(
        (inv) => inv.username === username && inv.month === currentMonth
      );
      if (!hasMatching) return;

      persistLedger({
        ...ledger,
        pppoeInvoices: ledger.pppoeInvoices.map((inv) => {
          if (inv.username === username && inv.month === currentMonth) {
            if (isolated) {
              return { ...inv, status: 'terisolir' };
            }
            if (inv.status === 'terisolir') {
              return { ...inv, status: 'belum_bayar' };
            }
          }
          return inv;
        }),
      });
    },
    [ledger, persistLedger]
  );

  const navItems: {
    id: MainTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    fullColorClass: string;
    mobileActiveBg: string;
    mobileIconText: string;
  }[] = [
    {
      id: 'utama',
      label: 'Utama',
      icon: LayoutDashboard,
      fullColorClass: 'bg-gradient-to-r from-emerald-600 to-green-600 text-white',
      mobileActiveBg: 'bg-gradient-to-r from-emerald-600 to-green-600 text-white',
      mobileIconText: 'text-emerald-400',
    },
    {
      id: 'monitoring',
      label: 'Monitoring',
      icon: Activity,
      fullColorClass: 'bg-gradient-to-r from-cyan-600 to-teal-600 text-white',
      mobileActiveBg: 'bg-gradient-to-r from-cyan-600 to-teal-600 text-white',
      mobileIconText: 'text-cyan-400',
    },
    {
      id: 'voucher',
      label: 'Voucher',
      icon: Ticket,
      fullColorClass: 'bg-gradient-to-r from-amber-600 to-orange-600 text-white',
      mobileActiveBg: 'bg-gradient-to-r from-amber-600 to-orange-600 text-white',
      mobileIconText: 'text-amber-400',
    },
    {
      id: 'pppoe',
      label: 'PPPoE',
      icon: ShieldAlert,
      fullColorClass: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white',
      mobileActiveBg: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white',
      mobileIconText: 'text-blue-400',
    },
    {
      id: 'laporan',
      label: 'Laporan',
      icon: BarChart3,
      fullColorClass: 'bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white',
      mobileActiveBg: 'bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white',
      mobileIconText: 'text-purple-400',
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-zinc-100 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Header 3 Zona — Tema Obsidian Hitam, Logo & Menu Full Warna */}
      <header className="no-print sticky top-0 z-30 border-b-2 border-green-500 bg-zinc-950 text-zinc-100">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
          {/* Zona 1: Logo Brand BERLIAN NEXUS By: BERLIAN NET */}
          <a
            href="#utama"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('utama');
            }}
            aria-label="BERLIAN NEXUS — By: BERLIAN NET"
            className="flex shrink-0 items-center whitespace-nowrap rounded-md focus-visible:outline-2 focus-visible:outline-green-500"
          >
            <div className="relative h-[42px] w-[126px] shrink-0 overflow-hidden sm:h-[48px] sm:w-[144px]">
              <img
                src="/assets/aistudio/20261209_050748_0c423525.png"
                alt="BERLIAN NEXUS By: BERLIAN NET"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover object-[50%_44.5%]"
              />
            </div>
          </a>

          {/* Zona 2: Nav Links Desktop Full Warna */}
          <nav className="hidden items-center gap-2 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                    item.fullColorClass
                  } ${
                    isActive
                      ? 'ring-2 ring-white shadow-md brightness-110'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Zona 3: PWA + Tema */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-white"
            >
              {isDark ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-cyan-400" />}
            </button>
          </div>
        </div>
      </header>

      {/* Konten Utama */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-8 sm:px-6">
        {activeTab === 'utama' && (
          <MenuUtama
            routerStatus={routerStatus}
            onRefreshStatus={checkRouterStatus}
            onOpenConnectModal={() => setShowConnectModal(true)}
            onNavigate={setActiveTab}
          />
        )}

        {activeTab === 'monitoring' && (
          <LiveMonitoring
            routerStatus={routerStatus}
            authHeaders={authHeaders}
            onOpenConnectModal={() => setShowConnectModal(true)}
            onSystemTelemetryUpdate={(telemetry) =>
              setRouterStatus((prev) =>
                prev.connected ? { ...prev, ...telemetry } : prev
              )
            }
          />
        )}

        {activeTab === 'voucher' && (
          <HotspotVoucherManager
            routerStatus={routerStatus}
            authHeaders={authHeaders}
            voucherSales={ledger.voucherSales}
            onOpenConnectModal={() => setShowConnectModal(true)}
            onRecordVoucherSale={handleRecordVoucherSale}
            onUpsertVoucherSale={handleUpsertVoucherSale}
            onDeleteVoucherSale={handleDeleteVoucherSale}
          />
        )}

        {activeTab === 'pppoe' && (
          <PppoeManager
            routerStatus={routerStatus}
            authHeaders={authHeaders}
            onOpenConnectModal={() => setShowConnectModal(true)}
            onSyncIsolateStatus={handleSyncPppoeIsolateStatus}
          />
        )}

        {activeTab === 'laporan' && (
          <RevenueReports
            ledger={ledger}
            routerStatus={routerStatus}
            authHeaders={authHeaders}
            onUpdateLedger={persistLedger}
          />
        )}
      </main>

      {/* Footer Brand */}
      <footer className="no-print border-t border-zinc-200/90 bg-white/80 px-4 pt-4 pb-20 text-center text-xs text-zinc-600 md:pb-6 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
        BERLIAN NEXUS · by BERLIAN NET
      </footer>

      {/* Navigasi Bawah Mobile (5 Tab Full Warna Thumb Zone) */}
      <nav className="no-print fixed right-0 bottom-0 left-0 z-40 border-t border-green-500/30 bg-zinc-950/95 backdrop-blur-md md:hidden">
        <div className="grid h-14 grid-cols-5 items-center gap-1 px-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-semibold transition-all ${
                  isActive
                    ? `${item.mobileActiveBg} shadow-sm`
                    : `${item.mobileIconText} hover:bg-zinc-900`
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <MikrotikConnectModal
        isOpen={showConnectModal}
        routerStatus={routerStatus}
        onClose={() => setShowConnectModal(false)}
        onConnected={(token, status) => {
          setMikrotikToken(token);
          setRouterStatus(status);
        }}
        onDisconnected={handleDisconnectRouter}
      />

      <OfflineIndicator />
    </div>
  );
}
