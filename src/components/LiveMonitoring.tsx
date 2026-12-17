import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RefreshCw,
  Router,
  ShieldAlert,
  Wifi,
} from 'lucide-react';
import {
  RouterStatusInfo,
  RouterSystemTelemetry,
  TrafficPoint,
  TrafficSnapshot,
} from '../types/network';
import { formatBitsPerSec, formatBytes } from '../utils/exportData';

interface LiveMonitoringProps {
  routerStatus: RouterStatusInfo;
  authHeaders: Record<string, string>;
  onOpenConnectModal: () => void;
  onSystemTelemetryUpdate?: (telemetry: Partial<RouterStatusInfo>) => void;
}

const MAX_HISTORY_POINTS = 28;

type TrafficSlideId = 'keseluruhan' | 'hotspot' | 'pppoe';

const TRAFFIC_SLIDES: { id: TrafficSlideId; label: string }[] = [
  { id: 'keseluruhan', label: 'Trafik Keseluruhan' },
  { id: 'hotspot', label: 'Trafik Hotspot' },
  { id: 'pppoe', label: 'Trafik PPPoE' },
];

function renderTrafficChart(
  points: { label: string; rx: number; tx: number }[],
  connected: boolean,
  emptyHint: string
) {
  if (!connected) {
    return (
      <div className="flex h-48 flex-col items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-4 text-center dark:border-zinc-800 dark:bg-zinc-950/60">
        <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
          Router MikroTik sedang Offline
        </p>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          {emptyHint}
        </p>
      </div>
    );
  }

  if (points.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-zinc-300 bg-zinc-50 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
        Mengumpulkan sampel trafik real-time...
      </div>
    );
  }

  const peak = points.reduce((m, p) => Math.max(m, p.rx, p.tx), 0);
  const maxVal = Math.max(1, Math.ceil(peak * 1.2));

  const buildSvgPoints = (values: number[], width: number, height: number) => {
    if (values.length === 1) {
      const y = height - (values[0] / maxVal) * height;
      return `0,${y.toFixed(1)} ${width},${y.toFixed(1)}`;
    }
    return values
      .map((v, idx) => {
        const x = (idx / (values.length - 1)) * width;
        const y = height - (v / maxVal) * height;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-100">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-600">
        <span className="font-mono tabular-nums">Skala maks: {maxVal} Mbps</span>
        <span className="inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-green-700">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#16A34A]" />
            Hijau = Unduh / RX
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-950">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#09090B]" />
            Hitam = Unggah / TX
          </span>
        </span>
      </div>
      <div className="relative h-48 w-full">
        <svg
          viewBox="0 0 800 180"
          preserveAspectRatio="none"
          className="h-full w-full overflow-visible"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const y = 180 - frac * 180;
            return (
              <line
                key={frac}
                x1={0}
                y1={y}
                x2={800}
                y2={y}
                stroke="#D4D4D8"
                strokeDasharray="4 4"
              />
            );
          })}
          <polyline
            fill="none"
            stroke="#16A34A"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={buildSvgPoints(
              points.map((p) => p.rx),
              800,
              180
            )}
          />
          <polyline
            fill="none"
            stroke="#09090B"
            strokeWidth="2.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={buildSvgPoints(
              points.map((p) => p.tx),
              800,
              180
            )}
          />
        </svg>
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10px] text-zinc-600">
        <span>{points[0]?.label}</span>
        <span>{points[Math.floor(points.length / 2)]?.label}</span>
        <span>{points[points.length - 1]?.label}</span>
      </div>
    </div>
  );
}

export const LiveMonitoring: React.FC<LiveMonitoringProps> = ({
  routerStatus,
  authHeaders,
  onOpenConnectModal,
  onSystemTelemetryUpdate,
}) => {
  const [selectedInterface, setSelectedInterface] = useState<string>('');
  const [pollMs, setPollMs] = useState<number>(2000);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<TrafficSnapshot | null>(null);
  const [history, setHistory] = useState<TrafficPoint[]>([]);
  const [activeSlideIndex, setActiveSlideIndex] = useState<number>(0);
  const [liveRates, setLiveRates] = useState({
    hotspotRxBps: 0,
    hotspotTxBps: 0,
    pppoeRxBps: 0,
    pppoeTxBps: 0,
  });

  const carouselRef = useRef<HTMLDivElement | null>(null);
  const prevCountersRef = useRef<{
    timestamp: number;
    hotspotIn: number;
    hotspotOut: number;
    pppoeRx: number;
    pppoeTx: number;
  } | null>(null);

  const fetchTraffic = useCallback(async () => {
    if (!routerStatus.connected) return;
    setLoading(true);
    setError(null);
    try {
      const qs = selectedInterface
        ? `?interface=${encodeURIComponent(selectedInterface)}`
        : '';
      const res = await fetch(`/api/mikrotik/traffic${qs}`, {
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mengambil data trafik MikroTik.');
      }

      const snap = data as TrafficSnapshot;
      setSnapshot(snap);
      if (onSystemTelemetryUpdate) {
        onSystemTelemetryUpdate({
          ...(snap.system || {}),
          hotspotOnlineCount: snap.hotspotActiveUsers.length,
          pppoeOnlineCount: snap.pppoeActiveSessions.length,
        });
      }
      if (!selectedInterface && snap.selectedInterface) {
        setSelectedInterface(snap.selectedInterface);
      }

      let hsRxBps = 0;
      let hsTxBps = 0;
      let ppRxBps = 0;
      let ppTxBps = 0;

      const prev = prevCountersRef.current;
      if (prev && snap.timestamp > prev.timestamp) {
        const dtSec = (snap.timestamp - prev.timestamp) / 1000;
        if (dtSec > 0.2) {
          hsRxBps = Math.max(0, ((snap.hotspotTotalBytesIn - prev.hotspotIn) * 8) / dtSec);
          hsTxBps = Math.max(0, ((snap.hotspotTotalBytesOut - prev.hotspotOut) * 8) / dtSec);
          ppRxBps = Math.max(0, ((snap.pppoeTotalRxBytes - prev.pppoeRx) * 8) / dtSec);
          ppTxBps = Math.max(0, ((snap.pppoeTotalTxBytes - prev.pppoeTx) * 8) / dtSec);
        }
      }

      prevCountersRef.current = {
        timestamp: snap.timestamp,
        hotspotIn: snap.hotspotTotalBytesIn,
        hotspotOut: snap.hotspotTotalBytesOut,
        pppoeRx: snap.pppoeTotalRxBytes,
        pppoeTx: snap.pppoeTotalTxBytes,
      };

      setLiveRates({
        hotspotRxBps: hsRxBps,
        hotspotTxBps: hsTxBps,
        pppoeRxBps: ppRxBps,
        pppoeTxBps: ppTxBps,
      });

      const timeLabel = new Date(snap.timestamp).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const toMbps = (bps: number) => Number((bps / 1_000_000).toFixed(2));
      const newPoint: TrafficPoint = {
        timeLabel,
        overallRxMbps: toMbps(snap.overallRxBps),
        overallTxMbps: toMbps(snap.overallTxBps),
        hotspotRxMbps: toMbps(hsTxBps),
        hotspotTxMbps: toMbps(hsRxBps),
        pppoeRxMbps: toMbps(ppTxBps),
        pppoeTxMbps: toMbps(ppRxBps),
      };

      setHistory((prevHist) => [...prevHist.slice(-(MAX_HISTORY_POINTS - 1)), newPoint]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca trafik.');
    } finally {
      setLoading(false);
    }
  }, [routerStatus.connected, selectedInterface, authHeaders, onSystemTelemetryUpdate]);

  useEffect(() => {
    if (!routerStatus.connected) {
      setSnapshot(null);
      setHistory([]);
      prevCountersRef.current = null;
      return;
    }
    fetchTraffic();
  }, [routerStatus.connected, selectedInterface, fetchTraffic]);

  useEffect(() => {
    if (!routerStatus.connected || isPaused) return;
    const id = setInterval(() => {
      fetchTraffic();
    }, pollMs);
    return () => clearInterval(id);
  }, [routerStatus.connected, isPaused, pollMs, fetchTraffic]);

  const scrollToSlide = (index: number) => {
    const clamped = Math.max(0, Math.min(TRAFFIC_SLIDES.length - 1, index));
    setActiveSlideIndex(clamped);
    const el = carouselRef.current;
    if (el) {
      el.scrollTo({
        left: clamped * el.clientWidth,
        behavior: 'smooth',
      });
    }
  };

  const handleCarouselScroll = () => {
    const el = carouselRef.current;
    if (!el || el.clientWidth === 0) return;
    const nextIdx = Math.round(el.scrollLeft / el.clientWidth);
    if (nextIdx !== activeSlideIndex && nextIdx >= 0 && nextIdx < TRAFFIC_SLIDES.length) {
      setActiveSlideIndex(nextIdx);
    }
  };

  const physicalInterfaces = useMemo(() => {
    if (!snapshot) return [];
    return snapshot.interfaces.filter((i) => i.type !== 'pppoe-in');
  }, [snapshot]);

  const overallSeries = useMemo(
    () =>
      history.map((pt) => ({
        label: pt.timeLabel,
        rx: pt.overallRxMbps,
        tx: pt.overallTxMbps,
      })),
    [history]
  );

  const hotspotSeries = useMemo(
    () =>
      history.map((pt) => ({
        label: pt.timeLabel,
        rx: pt.hotspotRxMbps,
        tx: pt.hotspotTxMbps,
      })),
    [history]
  );

  const pppoeSeries = useMemo(
    () =>
      history.map((pt) => ({
        label: pt.timeLabel,
        rx: pt.pppoeRxMbps,
        tx: pt.pppoeTxMbps,
      })),
    [history]
  );

  return (
    <div className="space-y-5">
      {/* Toolbar Live Monitoring Full Warna */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-cyan-700 via-teal-700 to-emerald-700 p-4 text-white shadow-sm">
        <div>
          <h1 className="font-display text-lg font-bold tracking-tight text-white">
            Live Monitoring Trafik
          </h1>
          <p className="mt-0.5 text-xs text-cyan-100">
            {routerStatus.connected
              ? `${routerStatus.identity || 'MikroTik'} · ${
                  isPaused ? 'Pemantauan dijeda' : `Pembaruan tiap ${pollMs / 1000} detik`
                }`
              : 'Hubungkan server MikroTik untuk memantau trafik secara langsung.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {routerStatus.connected ? (
            <>
              <select
                value={selectedInterface}
                onChange={(e) => setSelectedInterface(e.target.value)}
                aria-label="Pilih Interface Utama"
                className="min-h-[40px] rounded-lg border border-white/25 bg-zinc-950/70 px-3 py-1.5 font-mono text-xs font-medium text-white focus:border-green-400 focus:outline-none"
              >
                {physicalInterfaces.map((iface) => (
                  <option key={iface['.id'] || iface.name} value={iface.name}>
                    {iface.name} ({iface.type || 'if'})
                  </option>
                ))}
              </select>

              <select
                value={pollMs}
                onChange={(e) => setPollMs(Number(e.target.value))}
                aria-label="Interval Pembaruan"
                className="min-h-[40px] rounded-lg border border-white/25 bg-zinc-950/70 px-2.5 py-1.5 text-xs font-medium text-white focus:border-green-400 focus:outline-none"
              >
                <option value={1000}>Per 1 detik</option>
                <option value={2000}>Per 2 detik</option>
                <option value={3000}>Per 3 detik</option>
                <option value={5000}>Per 5 detik</option>
              </select>

              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
              >
                {isPaused ? <Play className="h-3.5 w-3.5 text-green-300" /> : <Pause className="h-3.5 w-3.5" />}
                <span>{isPaused ? 'Lanjut' : 'Jeda'}</span>
              </button>

              <button
                type="button"
                onClick={fetchTraffic}
                disabled={loading}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenConnectModal}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-green-400 hover:bg-zinc-900"
            >
              <Router className="h-3.5 w-3.5" />
              <span>Hubungkan MikroTik</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Ringkasan 3 Jenis Trafik Full Warna (Klik untuk geser langsung) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <button
          type="button"
          onClick={() => scrollToSlide(0)}
          className={`rounded-xl bg-gradient-to-br from-emerald-600 to-green-700 p-5 text-left text-white shadow-sm transition-all ${
            activeSlideIndex === 0
              ? 'ring-2 ring-zinc-950 brightness-105 dark:ring-white'
              : 'opacity-85 hover:opacity-100'
          }`}
        >
          <div className="flex items-center justify-between text-emerald-100">
            <span className="text-xs font-semibold">
              Trafik Keseluruhan ({snapshot?.selectedInterface || 'Interface'})
            </span>
            <Activity className="h-4 w-4 text-white" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <p className="inline-flex items-center gap-1 rounded bg-green-950/50 px-1.5 py-0.5 text-[11px] font-semibold text-green-300">
                <ArrowDown className="h-3 w-3 text-green-400" /> RX (Unduh)
              </p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {formatBitsPerSec(snapshot?.overallRxBps || 0)}
              </p>
            </div>
            <div>
              <p className="inline-flex items-center gap-1 rounded bg-zinc-950/80 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-100">
                <ArrowUp className="h-3 w-3 text-white" /> TX (Unggah)
              </p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {formatBitsPerSec(snapshot?.overallTxBps || 0)}
              </p>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => scrollToSlide(1)}
          className={`rounded-xl bg-gradient-to-br from-amber-600 to-orange-700 p-5 text-left text-white shadow-sm transition-all ${
            activeSlideIndex === 1
              ? 'ring-2 ring-zinc-950 brightness-105 dark:ring-white'
              : 'opacity-85 hover:opacity-100'
          }`}
        >
          <div className="flex items-center justify-between text-amber-100">
            <span className="text-xs font-semibold">Trafik Hotspot</span>
            <Wifi className="h-4 w-4 text-white" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <p className="inline-flex items-center gap-1 rounded bg-green-950/60 px-1.5 py-0.5 text-[11px] font-semibold text-green-300">
                <ArrowDown className="h-3 w-3 text-green-400" /> Unduh Aktif
              </p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {formatBitsPerSec(liveRates.hotspotTxBps)}
              </p>
            </div>
            <div>
              <p className="inline-flex items-center gap-1 rounded bg-zinc-950/80 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-100">
                <ArrowUp className="h-3 w-3 text-white" /> Unggah Aktif
              </p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {formatBitsPerSec(liveRates.hotspotRxBps)}
              </p>
            </div>
          </div>
          <p className="mt-2 border-t border-white/20 pt-2 font-mono text-[11px] text-amber-100 tabular-nums">
            {snapshot?.hotspotActiveUsers.length || 0} user aktif · Total sesi{' '}
            {formatBytes(
              (snapshot?.hotspotTotalBytesIn || 0) + (snapshot?.hotspotTotalBytesOut || 0)
            )}
          </p>
        </button>

        <button
          type="button"
          onClick={() => scrollToSlide(2)}
          className={`rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-left text-white shadow-sm transition-all ${
            activeSlideIndex === 2
              ? 'ring-2 ring-zinc-950 brightness-105 dark:ring-white'
              : 'opacity-85 hover:opacity-100'
          }`}
        >
          <div className="flex items-center justify-between text-blue-100">
            <span className="text-xs font-semibold">Trafik PPPoE</span>
            <ShieldAlert className="h-4 w-4 text-white" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <p className="inline-flex items-center gap-1 rounded bg-green-950/60 px-1.5 py-0.5 text-[11px] font-semibold text-green-300">
                <ArrowDown className="h-3 w-3 text-green-400" /> Unduh (TX)
              </p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {formatBitsPerSec(liveRates.pppoeTxBps)}
              </p>
            </div>
            <div>
              <p className="inline-flex items-center gap-1 rounded bg-zinc-950/80 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-100">
                <ArrowUp className="h-3 w-3 text-white" /> Unggah (RX)
              </p>
              <p className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
                {formatBitsPerSec(liveRates.pppoeRxBps)}
              </p>
            </div>
          </div>
          <p className="mt-2 border-t border-white/20 pt-2 font-mono text-[11px] text-blue-100 tabular-nums">
            {snapshot?.pppoeActiveSessions.length || 0} sesi PPPoE aktif · Total{' '}
            {formatBytes(
              (snapshot?.pppoeTotalRxBytes || 0) + (snapshot?.pppoeTotalTxBytes || 0)
            )}
          </p>
        </button>
      </div>

      {/* Grafik & Sesi Live Geser Horizontal */}
      <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center gap-2">
            {TRAFFIC_SLIDES.map((slide, idx) => {
              const isActive = activeSlideIndex === idx;
              const slideColor =
                idx === 0
                  ? 'bg-gradient-to-r from-emerald-600 to-green-600 text-white'
                  : idx === 1
                  ? 'bg-gradient-to-r from-amber-600 to-orange-600 text-white'
                  : 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white';
              return (
                <button
                  key={slide.id}
                  type="button"
                  onClick={() => scrollToSlide(idx)}
                  className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-all ${slideColor} ${
                    isActive
                      ? 'ring-2 ring-zinc-950 shadow-sm brightness-105 dark:ring-white'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  {slide.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="mr-1 font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
              Geser {activeSlideIndex + 1} / {TRAFFIC_SLIDES.length}
            </span>
            <button
              type="button"
              onClick={() => scrollToSlide(activeSlideIndex - 1)}
              disabled={activeSlideIndex === 0}
              aria-label="Geser ke trafik sebelumnya"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollToSlide(activeSlideIndex + 1)}
              disabled={activeSlideIndex === TRAFFIC_SLIDES.length - 1}
              aria-label="Geser ke trafik berikutnya"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Kontainer Geser */}
        <div
          ref={carouselRef}
          onScroll={handleCarouselScroll}
          className="flex snap-x snap-mandatory overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {/* Slide 1: Trafik Keseluruhan */}
          <div className="w-full shrink-0 snap-start space-y-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  Grafik Live Trafik Keseluruhan ({snapshot?.selectedInterface || 'Interface'})
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Laju unduh & unggah total pada interface terpilih
                </p>
              </div>
              <div className="font-mono text-xs text-zinc-700 tabular-nums dark:text-zinc-300">
                RX {formatBitsPerSec(snapshot?.overallRxBps || 0)} · TX{' '}
                {formatBitsPerSec(snapshot?.overallTxBps || 0)}
              </div>
            </div>

            {renderTrafficChart(
              overallSeries,
              routerStatus.connected,
              'Hubungkan router MikroTik untuk memantau trafik keseluruhan secara langsung.'
            )}
          </div>

          {/* Slide 2: Trafik Hotspot */}
          <div className="w-full shrink-0 snap-start space-y-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  Grafik Live Trafik Hotspot
                </h2>
                <p className="font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  {snapshot?.hotspotActiveUsers.length || 0} user aktif · Total sesi{' '}
                  {formatBytes(
                    (snapshot?.hotspotTotalBytesIn || 0) + (snapshot?.hotspotTotalBytesOut || 0)
                  )}
                </p>
              </div>
              <div className="font-mono text-xs text-zinc-700 tabular-nums dark:text-zinc-300">
                Unduh {formatBitsPerSec(liveRates.hotspotTxBps)} · Unggah{' '}
                {formatBitsPerSec(liveRates.hotspotRxBps)}
              </div>
            </div>

            {renderTrafficChart(
              hotspotSeries,
              routerStatus.connected,
              'Hubungkan router MikroTik untuk memantau trafik dan pengguna Hotspot aktif.'
            )}

            {routerStatus.connected && snapshot && (
              <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
                <h3 className="mb-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Pengguna Hotspot Aktif ({snapshot.hotspotActiveUsers.length})
                </h3>
                {snapshot.hotspotActiveUsers.length === 0 ? (
                  <p className="py-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    Tidak ada pengguna Hotspot yang sedang online.
                  </p>
                ) : (
                  <div className="max-h-64 overflow-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-200 font-semibold text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
                          <th className="py-2 pr-4">User</th>
                          <th className="px-4 py-2">IP Address</th>
                          <th className="px-4 py-2">Uptime</th>
                          <th className="py-2 pl-4 text-right">Pemakaian</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {snapshot.hotspotActiveUsers.slice(0, 30).map((u) => {
                          const totalBytes =
                            (Number(u['bytes-in']) || 0) + (Number(u['bytes-out']) || 0);
                          return (
                            <tr key={u['.id'] || u.user}>
                              <td className="py-2 pr-4 font-mono font-semibold text-zinc-950 dark:text-zinc-100">
                                {u.user || '-'}
                              </td>
                              <td className="px-4 py-2 font-mono text-zinc-600 dark:text-zinc-300">
                                {u.address || '-'}
                              </td>
                              <td className="px-4 py-2 font-mono text-zinc-500 dark:text-zinc-400">
                                {u.uptime || '-'}
                              </td>
                              <td className="py-2 pl-4 text-right font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                                {formatBytes(totalBytes)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Slide 3: Trafik PPPoE */}
          <div className="w-full shrink-0 snap-start space-y-5 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-100 pb-4 dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  Grafik Live Trafik PPPoE
                </h2>
                <p className="font-mono text-xs text-zinc-500 tabular-nums dark:text-zinc-400">
                  {snapshot?.pppoeActiveSessions.length || 0} sesi PPPoE aktif · Total{' '}
                  {formatBytes(
                    (snapshot?.pppoeTotalRxBytes || 0) + (snapshot?.pppoeTotalTxBytes || 0)
                  )}
                </p>
              </div>
              <div className="font-mono text-xs text-zinc-700 tabular-nums dark:text-zinc-300">
                Unduh {formatBitsPerSec(liveRates.pppoeTxBps)} · Unggah{' '}
                {formatBitsPerSec(liveRates.pppoeRxBps)}
              </div>
            </div>

            {renderTrafficChart(
              pppoeSeries,
              routerStatus.connected,
              'Hubungkan router MikroTik untuk memantau trafik dan sesi PPPoE aktif.'
            )}

            {routerStatus.connected && snapshot && (
              <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
                <h3 className="mb-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Sesi PPPoE Aktif ({snapshot.pppoeActiveSessions.length})
                </h3>
                {snapshot.pppoeActiveSessions.length === 0 ? (
                  <p className="py-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    Tidak ada sesi PPPoE yang sedang aktif.
                  </p>
                ) : (
                  <div className="max-h-64 overflow-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-200 font-semibold text-zinc-600 dark:border-zinc-800 dark:text-zinc-300">
                          <th className="py-2 pr-4">Username</th>
                          <th className="px-4 py-2">IP Address</th>
                          <th className="px-4 py-2">Caller ID</th>
                          <th className="py-2 pl-4 text-right">Uptime</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {snapshot.pppoeActiveSessions.slice(0, 30).map((p) => (
                          <tr key={p['.id'] || p.name}>
                            <td className="py-2 pr-4 font-mono font-semibold text-zinc-950 dark:text-zinc-100">
                              {p.name}
                            </td>
                            <td className="px-4 py-2 font-mono text-zinc-600 dark:text-zinc-300">
                              {p.address || '-'}
                            </td>
                            <td className="px-4 py-2 font-mono text-zinc-500 dark:text-zinc-400">
                              {p['caller-id'] || '-'}
                            </td>
                            <td className="py-2 pl-4 text-right font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                              {p.uptime || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
