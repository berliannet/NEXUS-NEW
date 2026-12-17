import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Cpu,
  HardDrive,
  MemoryStick,
  RefreshCw,
  Router,
  Server,
  ShieldAlert,
  Ticket,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { MainTab, RouterStatusInfo } from '../types/network';
import { formatBytes } from '../utils/exportData';

interface MenuUtamaProps {
  routerStatus: RouterStatusInfo;
  onRefreshStatus: () => Promise<void> | void;
  onOpenConnectModal: () => void;
  onNavigate: (tab: MainTab) => void;
}

export const MenuUtama: React.FC<MenuUtamaProps> = ({
  routerStatus,
  onRefreshStatus,
  onOpenConnectModal,
  onNavigate,
}) => {
  const [refreshing, setRefreshing] = useState(false);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  // Segarkan otomatis telemetri System ROS, CPU, RAM, dan Pengguna Online saat router terhubung
  useEffect(() => {
    if (!routerStatus.connected) return;
    const id = setInterval(() => {
      onRefreshStatus();
    }, 5000);
    return () => clearInterval(id);
  }, [routerStatus.connected, onRefreshStatus]);

  const cpuLoadNum = useMemo(() => {
    if (!routerStatus.connected) return 0;
    const parsed = Number(routerStatus.cpuLoad);
    return Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : 0;
  }, [routerStatus.connected, routerStatus.cpuLoad]);

  const ramStats = useMemo(() => {
    const total = routerStatus.connected ? routerStatus.totalMemoryBytes || 0 : 0;
    const free = routerStatus.connected ? routerStatus.freeMemoryBytes || 0 : 0;
    const used = Math.max(0, total - free);
    const percent = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
    const totalHdd = routerStatus.connected ? routerStatus.totalHddBytes || 0 : 0;
    const freeHdd = routerStatus.connected ? routerStatus.freeHddBytes || 0 : 0;
    return { total, free, used, percent, totalHdd, freeHdd };
  }, [routerStatus]);

  const cpuBarColor =
    cpuLoadNum >= 85
      ? 'bg-red-200'
      : cpuLoadNum >= 60
      ? 'bg-yellow-200'
      : 'bg-white';

  const ramBarColor =
    ramStats.percent >= 85
      ? 'bg-red-200'
      : ramStats.percent >= 65
      ? 'bg-amber-200'
      : 'bg-green-300';

  return (
    <div className="space-y-6">
      {/* Header Halaman Menu Utama */}
      <div className="flex flex-col gap-3 rounded-xl bg-gradient-to-r from-zinc-950 via-emerald-950 to-green-900 p-3.5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <h1 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
          Menu Utama
        </h1>

        <div className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:items-center sm:gap-2">
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={refreshing}
            className="inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-blue-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-blue-500"
          >
            <RefreshCw className={`h-3 w-3 shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('monitoring')}
            className="inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-gradient-to-r from-cyan-600 to-teal-600 px-2.5 text-[11px] font-semibold text-white transition-all hover:brightness-110"
          >
            <Activity className="h-3 w-3 shrink-0" />
            <span className="truncate">Live Monitoring</span>
          </button>

          <button
            type="button"
            onClick={onOpenConnectModal}
            className={`inline-flex h-8 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-semibold text-white transition-all hover:brightness-110 ${
              routerStatus.connected
                ? 'bg-gradient-to-r from-emerald-600 to-green-600'
                : 'bg-gradient-to-r from-green-600 to-emerald-600'
            }`}
          >
            <Router className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {routerStatus.connected
                ? routerStatus.identity || 'Terhubung'
                : 'Konek MikroTik'}
            </span>
          </button>
        </div>
      </div>

      {/* 4 Kartu Utama Full Warna: Status Router, System ROS, CPU, RAM */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* STATUS ROUTER */}
        <section
          className={`flex flex-col justify-between rounded-xl p-5 text-white shadow-sm ${
            routerStatus.connected
              ? 'bg-gradient-to-br from-emerald-600 to-green-700'
              : 'bg-gradient-to-br from-rose-600 to-red-700'
          }`}
        >
          <div>
            <div className="flex items-center justify-between text-white/90">
              <span className="text-xs font-semibold">Status Router</span>
              <Router className="h-4 w-4 text-white/90" />
            </div>

            <div className="mt-3 flex items-center gap-2.5">
              {routerStatus.connected ? (
                <Wifi className="h-6 w-6 text-green-200" />
              ) : (
                <WifiOff className="h-6 w-6 text-rose-200" />
              )}
              <span className="text-2xl font-bold tracking-tight text-white">
                {routerStatus.connected ? 'Online' : 'Offline'}
              </span>
            </div>

            <p className="mt-2 truncate font-mono text-xs text-white/85">
              {routerStatus.connected
                ? `${routerStatus.identity || 'MikroTik'} · ${routerStatus.host || '-'}:${routerStatus.port || ''}`
                : 'Belum terhubung ke server router'}
            </p>
          </div>

          <div className="mt-4 border-t border-white/20 pt-3">
            <button
              type="button"
              onClick={onOpenConnectModal}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white backdrop-blur-xs hover:bg-white/25"
            >
              <Router className="h-3.5 w-3.5" />
              <span>{routerStatus.connected ? 'Kelola Koneksi' : 'Hubungkan Router'}</span>
            </button>
          </div>
        </section>

        {/* SYSTEM ROS */}
        <section className="flex flex-col justify-between rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-sm">
          <div>
            <div className="flex items-center justify-between text-blue-100">
              <span className="text-xs font-semibold">System ROS</span>
              <Server className="h-4 w-4 text-blue-100" />
            </div>

            <p className="mt-3 font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
              {routerStatus.connected && routerStatus.version
                ? `v${routerStatus.version}`
                : '-'}
            </p>

            <p className="mt-2 truncate text-xs font-medium text-blue-50">
              {routerStatus.connected
                ? `${routerStatus.boardName || 'RouterBoard'} · ${routerStatus.architecture || 'RouterOS'}`
                : 'Versi & tipe board MikroTik'}
            </p>
          </div>

          <div className="mt-4 border-t border-white/20 pt-3 font-mono text-xs text-blue-100 tabular-nums">
            Uptime: {routerStatus.connected ? routerStatus.uptime || '-' : '-'}
          </div>
        </section>

        {/* CPU */}
        <section className="flex flex-col justify-between rounded-xl bg-gradient-to-br from-amber-600 to-orange-700 p-5 text-white shadow-sm">
          <div>
            <div className="flex items-center justify-between text-amber-100">
              <span className="text-xs font-semibold">CPU</span>
              <Cpu className="h-4 w-4 text-amber-100" />
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2">
              <p className="font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
                {routerStatus.connected ? `${cpuLoadNum}%` : '-'}
              </p>
              <span className="font-mono text-xs text-amber-100 tabular-nums">
                {routerStatus.connected && routerStatus.cpuCount
                  ? `${routerStatus.cpuCount} Core${
                      routerStatus.cpuFrequencyMhz
                        ? ` · ${routerStatus.cpuFrequencyMhz} MHz`
                        : ''
                    }`
                  : 'Beban prosesor'}
              </span>
            </div>

            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-black/25">
              <div
                className={`h-full rounded-full transition-all duration-300 ${cpuBarColor}`}
                style={{ width: `${routerStatus.connected ? cpuLoadNum : 0}%` }}
              />
            </div>
          </div>

          <p className="mt-4 truncate border-t border-white/20 pt-3 font-mono text-xs text-amber-100">
            {routerStatus.connected ? routerStatus.cpuModel || 'MikroTik CPU' : 'Menunggu koneksi'}
          </p>
        </section>

        {/* RAM */}
        <section className="flex flex-col justify-between rounded-xl bg-gradient-to-br from-violet-600 to-purple-700 p-5 text-white shadow-sm">
          <div>
            <div className="flex items-center justify-between text-purple-100">
              <span className="text-xs font-semibold">RAM</span>
              <MemoryStick className="h-4 w-4 text-purple-100" />
            </div>

            <div className="mt-3 flex items-baseline justify-between gap-2">
              <p className="font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
                {routerStatus.connected && ramStats.total > 0 ? `${ramStats.percent}%` : '-'}
              </p>
              <span className="font-mono text-xs text-purple-100 tabular-nums">
                {routerStatus.connected && ramStats.total > 0
                  ? `${formatBytes(ramStats.used)} / ${formatBytes(ramStats.total)}`
                  : 'Penggunaan memori'}
              </span>
            </div>

            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-black/25">
              <div
                className={`h-full rounded-full transition-all duration-300 ${ramBarColor}`}
                style={{ width: `${routerStatus.connected ? ramStats.percent : 0}%` }}
              />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/20 pt-3 font-mono text-xs text-purple-100 tabular-nums">
            <span>
              Sisa: {routerStatus.connected && ramStats.total > 0 ? formatBytes(ramStats.free) : '-'}
            </span>
            {routerStatus.connected && ramStats.totalHdd > 0 && (
              <span className="inline-flex items-center gap-1">
                <HardDrive className="h-3 w-3" />
                {formatBytes(ramStats.freeHdd)}
              </span>
            )}
          </div>
        </section>
      </div>

      {/* Pengguna Online: HOTSPOT dan PPPoE */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
          Pengguna Online
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-4 rounded-xl bg-gradient-to-br from-teal-600 to-emerald-700 p-5 text-white shadow-sm">
            <div>
              <div className="flex items-center gap-2 text-teal-100">
                <Users className="h-4 w-4 text-white" />
                <span className="text-xs font-semibold">HOTSPOT</span>
              </div>
              <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-white tabular-nums">
                {routerStatus.connected ? routerStatus.hotspotOnlineCount ?? 0 : '-'}
              </p>
              <p className="mt-1 text-xs text-teal-100">
                {routerStatus.connected
                  ? 'Sesi aktif di router'
                  : 'Hubungkan router untuk melihat jumlah user'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('voucher')}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
            >
              <span>Lihat Hotspot</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-700 p-5 text-white shadow-sm">
            <div>
              <div className="flex items-center gap-2 text-indigo-100">
                <ShieldAlert className="h-4 w-4 text-white" />
                <span className="text-xs font-semibold">PPPoE</span>
              </div>
              <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-white tabular-nums">
                {routerStatus.connected ? routerStatus.pppoeOnlineCount ?? 0 : '-'}
              </p>
              <p className="mt-1 text-xs text-indigo-100">
                {routerStatus.connected
                  ? 'Sesi pelanggan sedang terhubung'
                  : 'Hubungkan router untuk melihat jumlah user'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('pppoe')}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-2 text-xs font-semibold text-white hover:bg-white/25"
            >
              <span>Lihat PPPoE</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Akses Cepat Modul Lain (Semua Menu Full Warna) */}
      <section className="border-t border-zinc-200 pt-6 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
          Modul Operasional
        </h2>
        <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
          Pilih fitur untuk memantau trafik real-time, mencetak voucher WiFi, atau mengelola pelanggan PPPoE.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigate('monitoring')}
            className="flex min-h-[72px] items-center justify-between gap-3 rounded-xl bg-gradient-to-br from-cyan-600 to-teal-700 p-4 text-left text-white shadow-sm transition-all hover:brightness-110"
          >
            <div className="flex items-center gap-3">
              <Activity className="h-5 w-5 shrink-0 text-cyan-100" />
              <div>
                <p className="text-xs font-bold text-white">
                  Live Monitoring
                </p>
                <p className="text-[11px] text-cyan-100">
                  Trafik Keseluruhan, Hotspot & PPPoE
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-white" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('voucher')}
            className="flex min-h-[72px] items-center justify-between gap-3 rounded-xl bg-gradient-to-br from-amber-600 to-orange-700 p-4 text-left text-white shadow-sm transition-all hover:brightness-110"
          >
            <div className="flex items-center gap-3">
              <Ticket className="h-5 w-5 shrink-0 text-amber-100" />
              <div>
                <p className="text-xs font-bold text-white">
                  Voucher Hotspot
                </p>
                <p className="text-[11px] text-amber-100">
                  Voucher, Profile, Online, Perangkat & Riwayat
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-white" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('pppoe')}
            className="flex min-h-[72px] items-center justify-between gap-3 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 p-4 text-left text-white shadow-sm transition-all hover:brightness-110"
          >
            <div className="flex items-center gap-3">
              <ShieldAlert className="h-5 w-5 shrink-0 text-blue-100" />
              <div>
                <p className="text-xs font-bold text-white">
                  Pelanggan PPPoE
                </p>
                <p className="text-[11px] text-blue-100">
                  Pelanggan, Profile & Pengaturan PPPoE
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-white" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('laporan')}
            className="flex min-h-[72px] items-center justify-between gap-3 rounded-xl bg-gradient-to-br from-purple-600 to-fuchsia-700 p-4 text-left text-white shadow-sm transition-all hover:brightness-110"
          >
            <div className="flex items-center gap-3">
              <BarChart3 className="h-5 w-5 shrink-0 text-purple-100" />
              <div>
                <p className="text-xs font-bold text-white">
                  Laporan Pendapatan
                </p>
                <p className="text-[11px] text-purple-100">
                  Harian voucher, bulanan & tahunan
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 shrink-0 text-white" />
          </button>
        </div>
      </section>
    </div>
  );
};
