import React, { useCallback, useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Loader2,
  Pencil,
  Router,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { MikrotikProtocol, RouterPreset, RouterStatusInfo } from '../types/network';

interface MikrotikConnectModalProps {
  isOpen: boolean;
  routerStatus: RouterStatusInfo;
  onClose: () => void;
  onConnected: (token: string | null, status: RouterStatusInfo) => void;
  onDisconnected: () => void;
}

const DEFAULT_PORT_BY_PROTO: Record<MikrotikProtocol, number> = {
  api: 8728,
  'api-ssl': 8729,
  'rest-https': 443,
  'rest-http': 80,
};

export const MikrotikConnectModal: React.FC<MikrotikConnectModalProps> = ({
  isOpen,
  routerStatus,
  onClose,
  onConnected,
  onDisconnected,
}) => {
  const [host, setHost] = useState(routerStatus.host || '');
  const [protocol, setProtocol] = useState<MikrotikProtocol>(routerStatus.protocol || 'api');
  const [port, setPort] = useState<number>(routerStatus.port || 8728);
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Saved Router Presets (SQLite CRUD)
  const [presets, setPresets] = useState<RouterPreset[]>([]);
  const [presetLabel, setPresetLabel] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);

  const loadPresets = useCallback(async () => {
    try {
      const res = await fetch('/api/sqlite/routers');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.routers)) {
        setPresets(data.routers);
      }
    } catch {
      // Abaikan jika offline
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      loadPresets();
    }
  }, [isOpen, loadPresets]);

  if (!isOpen) return null;

  const handleProtocolChange = (nextProto: MikrotikProtocol) => {
    setProtocol(nextProto);
    setPort(DEFAULT_PORT_BY_PROTO[nextProto]);
  };

  const handleApplyPreset = (preset: RouterPreset) => {
    setHost(preset.host);
    setProtocol(preset.protocol);
    setPort(preset.port);
    setUsername(preset.username);
    setError(null);
  };

  const handleEditPreset = (preset: RouterPreset) => {
    setEditingPresetId(preset.id);
    setPresetLabel(preset.label);
    setHost(preset.host);
    setProtocol(preset.protocol);
    setPort(preset.port);
    setUsername(preset.username);
  };

  const handleSavePreset = async () => {
    const cleanLabel = presetLabel.trim() || host.trim();
    if (!cleanLabel || !host.trim() || !username.trim()) {
      setError('Isi Nama Router, Host, dan Username terlebih dahulu untuk menyimpan preset.');
      return;
    }
    setSavingPreset(true);
    setError(null);
    try {
      const url = editingPresetId
        ? `/api/sqlite/routers/${encodeURIComponent(editingPresetId)}`
        : '/api/sqlite/routers';
      const method = editingPresetId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: cleanLabel,
          host: host.trim(),
          port: Number(port) || 8728,
          protocol,
          username: username.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan preset router.');
      setPresetLabel('');
      setEditingPresetId(null);
      await loadPresets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan preset router.');
    } finally {
      setSavingPreset(false);
    }
  };

  const handleDeletePreset = async (id: string) => {
    try {
      const res = await fetch(`/api/sqlite/routers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        if (editingPresetId === id) {
          setEditingPresetId(null);
          setPresetLabel('');
        }
        await loadPresets();
      }
    } catch {
      setError('Gagal menghapus preset router.');
    }
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/mikrotik/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: host.trim(),
          port: Number(port),
          protocol,
          username: username.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal terhubung ke MikroTik.');
      }
      onConnected(data.token || null, data.router);
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal terhubung ke router.');
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnect = async () => {
    onDisconnected();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
        {/* Banner Logo Gelap Obsidian */}
        <div className="flex items-center justify-between border-b-2 border-green-500 bg-zinc-950 px-5 py-3 text-white">
          <div className="flex items-center gap-3">
            <div className="relative h-9 w-[108px] shrink-0 overflow-hidden">
              <img
                src="/assets/aistudio/20261209_050748_0c423525.png"
                alt="BERLIAN NEXUS By: BERLIAN NET"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover object-[50%_44.5%]"
              />
            </div>
            <div className="border-l border-zinc-800 pl-3">
              <h3 className="text-sm font-semibold text-white">
                Koneksi Server MikroTik
              </h3>
              <p className="text-[11px] text-zinc-400">
                RouterOS API / REST & Profil SQLite
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal koneksi"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 pt-4">
          {routerStatus.connected && (
            <div className="mb-4 rounded-lg border border-green-500/30 bg-green-50 p-3 text-xs text-green-950 dark:border-green-500/30 dark:bg-green-950/40 dark:text-green-200">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  Terhubung: {routerStatus.identity} ({routerStatus.boardName})
                </span>
                {routerStatus.source === 'session' && (
                  <button
                    type="button"
                    onClick={handleDisconnect}
                    className="font-semibold text-red-600 hover:underline dark:text-red-400"
                  >
                    Putuskan
                  </button>
                )}
              </div>
              <p className="mt-1 font-mono text-[11px]">
                {routerStatus.host}:{routerStatus.port} · RouterOS {routerStatus.version} · Uptime {routerStatus.uptime}
              </p>
            </div>
          )}

          {/* Daftar Preset Router Tersimpan di SQLite */}
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-800/50">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Router Tersimpan ({presets.length})
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Klik untuk isi otomatis
              </span>
            </div>
            {presets.length === 0 ? (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Belum ada router tersimpan. Isi form di bawah lalu klik Simpan Preset.
              </p>
            ) : (
              <div className="max-h-36 space-y-1.5 overflow-y-auto">
                {presets.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(item)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate font-semibold text-zinc-950 dark:text-zinc-100">
                        {item.label}
                      </p>
                      <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {item.username}@{item.host}:{item.port} ({item.protocol})
                      </p>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleEditPreset(item)}
                        aria-label={`Edit preset ${item.label}`}
                        className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-green-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePreset(item.id)}
                        aria-label={`Hapus preset ${item.label}`}
                        className="rounded p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleConnect} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Nama Label Preset (Opsional)
                </label>
                <input
                  type="text"
                  value={presetLabel}
                  onChange={(e) => setPresetLabel(e.target.value)}
                  placeholder="Misal: CCR Pusat Berlian"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-950 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Host / Domain Publik / Tunnel
                </label>
                <input
                  type="text"
                  required
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="router.berlian.net"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-950 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Protokol
                </label>
                <select
                  value={protocol}
                  onChange={(e) => handleProtocolChange(e.target.value as MikrotikProtocol)}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-950 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  <option value="api">API (8728)</option>
                  <option value="api-ssl">API-SSL (8729)</option>
                  <option value="rest-https">REST HTTPS (443)</option>
                  <option value="rest-http">REST HTTP (80)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Port
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value) || 8728)}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-950 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Username API
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-950 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-950 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-zinc-100 p-3 text-[11px] text-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />
              <p>
                Preset router disimpan ke SQLite tanpa password demi keamanan. Kredensial sesi hanya diproses sementara di memori server saat terhubung.
              </p>
            </div>

            {error && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={savingPreset}
                  onClick={handleSavePreset}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-semibold text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <BookmarkPlus className="h-3.5 w-3.5 text-green-600 dark:text-green-400" />
                  <span>{editingPresetId ? 'Perbarui Preset' : 'Simpan Preset'}</span>
                </button>
                {editingPresetId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPresetId(null);
                      setPresetLabel('');
                    }}
                    className="rounded-lg px-2 py-2 text-xs text-zinc-500 hover:text-zinc-800"
                  >
                    Batal
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[38px] rounded-lg border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex min-h-[38px] items-center gap-2 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-green-700 dark:hover:bg-green-600"
                >
                  {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Hubungkan Router</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

