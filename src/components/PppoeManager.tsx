import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Router,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  MikrotikPppActive,
  MikrotikPppProfile,
  MikrotikPppSecret,
  MikrotikPppServer,
  RouterStatusInfo,
} from '../types/network';

type PppoeSubTab = 'pelanggan' | 'profile' | 'pengaturan';

interface PppoeSettingsState {
  isolateMode: 'profile' | 'disable';
  isolirProfile: string;
  defaultRestoreProfile: string;
}

const PPPOE_SETTINGS_KEY = 'berlian_pppoe_settings_v1';

function loadPppoeSettings(): PppoeSettingsState {
  try {
    const raw = localStorage.getItem(PPPOE_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PppoeSettingsState>;
      return {
        isolateMode: parsed.isolateMode === 'disable' ? 'disable' : 'profile',
        isolirProfile: parsed.isolirProfile || 'isolir',
        defaultRestoreProfile: parsed.defaultRestoreProfile || 'default',
      };
    }
  } catch {
    // Gunakan pengaturan bawaan
  }
  return {
    isolateMode: 'profile',
    isolirProfile: 'isolir',
    defaultRestoreProfile: 'default',
  };
}

interface PppoeManagerProps {
  routerStatus: RouterStatusInfo;
  authHeaders: Record<string, string>;
  onOpenConnectModal: () => void;
  onSyncIsolateStatus?: (username: string, isolated: boolean) => void;
}

export const PppoeManager: React.FC<PppoeManagerProps> = ({
  routerStatus,
  authHeaders,
  onOpenConnectModal,
  onSyncIsolateStatus,
}) => {
  const [subTab, setSubTab] = useState<PppoeSubTab>('pelanggan');

  const [profiles, setProfiles] = useState<MikrotikPppProfile[]>([]);
  const [secrets, setSecrets] = useState<MikrotikPppSecret[]>([]);
  const [activeList, setActiveList] = useState<MikrotikPppActive[]>([]);
  const [servers, setServers] = useState<MikrotikPppServer[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [settings, setSettings] = useState<PppoeSettingsState>(loadPppoeSettings);
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<'semua' | 'online' | 'offline' | 'terisolir'>(
    'semua'
  );

  // Modal Tambah / Edit Secret PPPoE
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingSecretId, setEditingSecretId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newProfile, setNewProfile] = useState('default');
  const [newComment, setNewComment] = useState('');
  const [creating, setCreating] = useState(false);

  // Form Tambah / Edit Profile PPPoE
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profName, setProfName] = useState('');
  const [profRateLimit, setProfRateLimit] = useState('10M/10M');
  const [profLocalAddr, setProfLocalAddr] = useState('');
  const [profRemoteAddr, setProfRemoteAddr] = useState('');
  const [profDnsServer, setProfDnsServer] = useState('8.8.8.8,1.1.1.1');
  const [profOnlyOne, setProfOnlyOne] = useState<'default' | 'yes' | 'no'>('yes');
  const [creatingProfile, setCreatingProfile] = useState(false);

  const updateSettings = (patch: Partial<PppoeSettingsState>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PPPOE_SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Abaikan error penyimpanan
      }
      return next;
    });
  };

  const fetchPppoeData = useCallback(async () => {
    if (!routerStatus.connected) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/mikrotik/pppoe', { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memuat data PPPoE.');
      const fetchedProfiles: MikrotikPppProfile[] = data.profiles || [];
      setProfiles(fetchedProfiles);
      setSecrets(data.secrets || []);
      setActiveList(data.active || []);
      setServers(data.servers || []);
      if (fetchedProfiles.length > 0 && !fetchedProfiles.some((p) => p.name === newProfile)) {
        setNewProfile(fetchedProfiles[0].name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data PPPoE.');
    } finally {
      setLoading(false);
    }
  }, [routerStatus.connected, authHeaders, newProfile]);

  useEffect(() => {
    fetchPppoeData();
  }, [fetchPppoeData]);

  const activeMap = useMemo(() => {
    const map = new Map<string, MikrotikPppActive>();
    activeList.forEach((a) => map.set(a.name, a));
    return map;
  }, [activeList]);

  const isSecretIsolated = useCallback(
    (s: MikrotikPppSecret) => {
      if (s.disabled === 'true' || s.disabled === 'yes') return true;
      const prof = (s.profile || '').toLowerCase();
      return (
        prof === settings.isolirProfile.toLowerCase() || prof.includes('isolir')
      );
    },
    [settings.isolirProfile]
  );

  const filteredSecrets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return secrets.filter((s) => {
      const online = activeMap.has(s.name);
      const isolated = isSecretIsolated(s);
      if (filterTab === 'online' && !online) return false;
      if (filterTab === 'offline' && online) return false;
      if (filterTab === 'terisolir' && !isolated) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.profile || '').toLowerCase().includes(q) ||
        (s.comment || '').toLowerCase().includes(q)
      );
    });
  }, [secrets, activeMap, filterTab, search, isSecretIsolated]);

  const handleIsolate = async (secret: MikrotikPppSecret) => {
    if (!secret['.id']) return;
    setBusyId(secret['.id']);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/mikrotik/pppoe/isolate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          secretId: secret['.id'],
          username: secret.name,
          currentProfile: secret.profile || settings.defaultRestoreProfile || 'default',
          currentComment: secret.comment || '',
          isolateMode: settings.isolateMode,
          isolirProfile: settings.isolirProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengisolir pelanggan.');
      setFeedback(
        `Pelanggan ${secret.name} berhasil diisolir (${data.kickedSessions || 0} sesi aktif diputus).`
      );
      onSyncIsolateStatus?.(secret.name, true);
      await fetchPppoeData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal isolir PPPoE.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (secret: MikrotikPppSecret) => {
    if (!secret['.id']) return;
    setBusyId(secret['.id']);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/mikrotik/pppoe/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          secretId: secret['.id'],
          username: secret.name,
          fallbackProfile:
            settings.defaultRestoreProfile ||
            profiles.find((p) => !p.name.toLowerCase().includes('isolir'))?.name ||
            'default',
          currentComment: secret.comment || '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membuka isolir.');
      setFeedback(`Akses ${secret.name} dipulihkan ke profil ${data.restoredProfile}.`);
      onSyncIsolateStatus?.(secret.name, false);
      await fetchPppoeData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulihkan PPPoE.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteSecret = async (secret: MikrotikPppSecret) => {
    if (!secret['.id']) return;
    setBusyId(secret['.id']);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/mikrotik/pppoe/secrets/${encodeURIComponent(secret['.id'])}`,
        {
          method: 'DELETE',
          headers: authHeaders,
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus secret PPPoE.');
      setFeedback(`Pelanggan "${secret.name}" dihapus dari MikroTik.`);
      await fetchPppoeData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus PPPoE.');
    } finally {
      setBusyId(null);
    }
  };

  const openAddSecretModal = () => {
    setEditingSecretId(null);
    setNewName('');
    setNewPass('');
    setNewProfile(profiles[0]?.name || 'default');
    setNewComment('');
    setShowAddModal(true);
  };

  const openEditSecretModal = (secret: MikrotikPppSecret) => {
    setEditingSecretId(secret['.id'] || null);
    setNewName(secret.name);
    setNewPass('');
    setNewProfile(secret.profile || 'default');
    setNewComment(secret.comment || '');
    setShowAddModal(true);
  };

  const handleAddSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setFeedback(null);
    try {
      const url = editingSecretId
        ? `/api/mikrotik/pppoe/secrets/${encodeURIComponent(editingSecretId)}`
        : '/api/mikrotik/pppoe/secrets';
      const method = editingSecretId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          name: newName.trim(),
          password: newPass,
          profile: newProfile,
          comment: newComment.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error ||
            (editingSecretId ? 'Gagal memperbarui secret PPPoE.' : 'Gagal menambah secret PPPoE.')
        );
      }
      setFeedback(
        editingSecretId
          ? `Akun PPPoE "${newName.trim()}" berhasil diperbarui.`
          : `Akun PPPoE "${newName.trim()}" berhasil ditambahkan.`
      );
      setEditingSecretId(null);
      setNewName('');
      setNewPass('');
      setNewComment('');
      setShowAddModal(false);
      await fetchPppoeData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan PPPoE.');
    } finally {
      setCreating(false);
    }
  };

  const startEditProfile = (p: MikrotikPppProfile) => {
    setEditingProfileId(p['.id'] || null);
    setProfName(p.name);
    setProfRateLimit(p['rate-limit'] || '');
    setProfLocalAddr(p['local-address'] || '');
    setProfRemoteAddr(p['remote-address'] || '');
    setProfDnsServer(p['dns-server'] || '');
    setProfOnlyOne(
      p['only-one'] === 'yes' || p['only-one'] === 'no' ? p['only-one'] : 'default'
    );
    setError(null);
  };

  const cancelEditProfile = () => {
    setEditingProfileId(null);
    setProfName('');
    setProfRateLimit('10M/10M');
    setProfLocalAddr('');
    setProfRemoteAddr('');
    setProfDnsServer('8.8.8.8,1.1.1.1');
    setProfOnlyOne('yes');
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!routerStatus.connected) {
      onOpenConnectModal();
      return;
    }
    if (!profName.trim()) return;
    setCreatingProfile(true);
    setError(null);
    setFeedback(null);
    try {
      const url = editingProfileId
        ? `/api/mikrotik/pppoe/profiles/${encodeURIComponent(editingProfileId)}`
        : '/api/mikrotik/pppoe/profiles';
      const method = editingProfileId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          name: profName.trim(),
          rateLimit: profRateLimit.trim(),
          localAddress: profLocalAddr.trim(),
          remoteAddress: profRemoteAddr.trim(),
          dnsServer: profDnsServer.trim(),
          onlyOne: profOnlyOne,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error ||
            (editingProfileId ? 'Gagal memperbarui profil PPPoE.' : 'Gagal menambah profil PPPoE.')
        );
      }
      setFeedback(
        editingProfileId
          ? `Profil PPPoE "${profName.trim()}" berhasil diperbarui.`
          : `Profil PPPoE "${profName.trim()}" berhasil ditambahkan.`
      );
      cancelEditProfile();
      await fetchPppoeData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan profil PPPoE.');
    } finally {
      setCreatingProfile(false);
    }
  };

  const handleDeleteProfile = async (id?: string, name?: string) => {
    if (!id) return;
    setBusyId(id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/mikrotik/pppoe/profiles/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menghapus profil PPPoE.');
      setFeedback(`Profil "${name || id}" berhasil dihapus.`);
      await fetchPppoeData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus profil.');
    } finally {
      setBusyId(null);
    }
  };

  const subTabs: {
    id: PppoeSubTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    colorClass: string;
  }[] = [
    {
      id: 'pelanggan',
      label: 'Pelanggan',
      icon: Users,
      colorClass: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white',
    },
    {
      id: 'profile',
      label: 'Profile',
      icon: Sliders,
      colorClass: 'bg-gradient-to-r from-teal-600 to-emerald-600 text-white',
    },
    {
      id: 'pengaturan',
      label: 'Pengaturan',
      icon: Settings,
      colorClass: 'bg-gradient-to-r from-amber-600 to-orange-600 text-white',
    },
  ];

  const renderDisconnectedBanner = (desc: string) => (
    <div className="p-10 text-center">
      <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
        Router MikroTik belum terhubung
      </p>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{desc}</p>
      <button
        type="button"
        onClick={onOpenConnectModal}
        className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-green-700"
      >
        <Router className="h-3.5 w-3.5" />
        <span>Hubungkan MikroTik</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Header Status PPPoE */}
      {/* Banner PPPoE Full Warna */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-blue-700 via-indigo-700 to-violet-700 p-4 text-white shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 text-white">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-base font-bold text-white">
              Manajemen & Isolir PPPoE
            </h1>
            <p className="text-xs text-blue-100">
              {routerStatus.connected
                ? `${secrets.length} pelanggan · ${activeList.length} online · ${profiles.length} profile · ${
                    secrets.filter(isSecretIsolated).length
                  } terisolir`
                : 'Hubungkan server MikroTik untuk mengelola pelanggan, profil bandwidth, dan isolir otomatis.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {routerStatus.connected ? (
            <>
              <button
                type="button"
                onClick={fetchPppoeData}
                disabled={loading}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
              <button
                type="button"
                onClick={openAddSecretModal}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-500 to-green-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah PPPoE</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onOpenConnectModal}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-zinc-950 px-3.5 py-1.5 text-xs font-semibold text-green-400 hover:bg-zinc-900"
            >
              <Router className="h-3.5 w-3.5" />
              <span>Hubungkan MikroTik</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-Menu PPPoE Full Warna: Pelanggan, Profile, Pengaturan */}
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-max items-center gap-2">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const isActive = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                  t.colorClass
                } ${
                  isActive
                    ? 'ring-2 ring-zinc-950 shadow-sm brightness-105 dark:ring-white'
                    : 'opacity-80 hover:opacity-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-xs font-medium text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* SUB-MENU 1: PELANGGAN */}
      {subTab === 'pelanggan' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px]">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari username PPPoE atau komentar..."
                  className="min-h-[38px] w-full rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pr-3 pl-9 text-xs text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div className="flex items-center gap-1.5 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800">
                {(
                  [
                    { id: 'semua', label: 'Semua', color: 'bg-blue-600 text-white' },
                    { id: 'online', label: 'Online', color: 'bg-emerald-600 text-white' },
                    { id: 'offline', label: 'Offline', color: 'bg-amber-600 text-white' },
                    { id: 'terisolir', label: 'Terisolir', color: 'bg-rose-600 text-white' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFilterTab(t.id)}
                    className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                      filterTab === t.id
                        ? `${t.color} shadow-xs`
                        : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              Mode isolir aktif:{' '}
              <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-200">
                {settings.isolateMode === 'disable'
                  ? 'Nonaktifkan Secret'
                  : `Profil "${settings.isolirProfile}"`}
              </span>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {!routerStatus.connected ? (
              renderDisconnectedBanner(
                'Sambungkan ke server MikroTik Anda untuk mengelola PPPoE Secret, memantau sesi aktif, dan melakukan isolir 1-klik.'
              )
            ) : filteredSecrets.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                {loading ? 'Memuat daftar PPPoE dari MikroTik...' : 'Tidak ada data PPPoE yang cocok.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                      <th className="px-4 py-3">Username PPPoE</th>
                      <th className="px-4 py-3">Profil Paket</th>
                      <th className="px-4 py-3">Koneksi & IP Aktif</th>
                      <th className="px-4 py-3">Status Layanan</th>
                      <th className="px-4 py-3">Catatan</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {filteredSecrets.map((s) => {
                      const active = activeMap.get(s.name);
                      const isolated = isSecretIsolated(s);
                      const isBusy = busyId === s['.id'];
                      return (
                        <tr
                          key={s['.id'] || s.name}
                          className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                        >
                          <td className="px-4 py-3 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {s.name}
                          </td>
                          <td className="px-4 py-3 font-mono text-zinc-700 dark:text-zinc-300">
                            {s.profile || 'default'}
                          </td>
                          <td className="px-4 py-3">
                            {active ? (
                              <div>
                                <p className="font-mono font-medium text-green-700 dark:text-green-400">
                                  Online · {active.address || '-'}
                                </p>
                                <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                  Uptime {active.uptime || '-'} · {active['caller-id'] || ''}
                                </p>
                              </div>
                            ) : (
                              <span className="text-zinc-400">Offline</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`font-semibold ${
                                isolated
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-green-700 dark:text-green-400'
                              }`}
                            >
                              {isolated ? 'Terisolir' : 'Normal'}
                            </span>
                          </td>
                          <td className="max-w-[180px] truncate px-4 py-3 text-zinc-500 dark:text-zinc-400">
                            {s.comment || '-'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {isolated ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleRestore(s)}
                                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-green-600/30 bg-green-50 px-3 py-1 text-xs font-semibold text-green-700 hover:bg-green-100 disabled:opacity-60 dark:border-green-500/30 dark:bg-green-950/60 dark:text-green-300"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="h-3.5 w-3.5" />
                                  )}
                                  <span>Buka Isolir</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleIsolate(s)}
                                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-600/30 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60 dark:border-red-500/30 dark:bg-red-950/60 dark:text-red-300"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <ShieldAlert className="h-3.5 w-3.5" />
                                  )}
                                  <span>Isolir</span>
                                </button>
                              )}

                              {s['.id'] && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => openEditSecretModal(s)}
                                  aria-label={`Edit secret ${s.name}`}
                                  className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-green-600 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-800"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteSecret(s)}
                                aria-label={`Hapus secret ${s.name}`}
                                className="rounded-lg p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-MENU 2: PROFILE PPPoE */}
      {subTab === 'profile' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <form
            onSubmit={handleCreateProfile}
            className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 lg:col-span-4 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-green-600" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {editingProfileId ? 'Edit Profile PPPoE' : 'Tambah Profile PPPoE'}
                </h2>
              </div>
              {editingProfileId && (
                <button
                  type="button"
                  onClick={cancelEditProfile}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400"
                >
                  Batal Edit
                </button>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Nama Profile
              </label>
              <input
                type="text"
                required
                value={profName}
                onChange={(e) => setProfName(e.target.value)}
                placeholder="Misal: Paket-20Mbps"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Rate Limit (Upload/Download)
              </label>
              <input
                type="text"
                value={profRateLimit}
                onChange={(e) => setProfRateLimit(e.target.value)}
                placeholder="10M/10M"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Local Address
                </label>
                <input
                  type="text"
                  value={profLocalAddr}
                  onChange={(e) => setProfLocalAddr(e.target.value)}
                  placeholder="10.10.0.1"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Remote Address / Pool
                </label>
                <input
                  type="text"
                  value={profRemoteAddr}
                  onChange={(e) => setProfRemoteAddr(e.target.value)}
                  placeholder="pppoe-pool"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  DNS Server
                </label>
                <input
                  type="text"
                  value={profDnsServer}
                  onChange={(e) => setProfDnsServer(e.target.value)}
                  placeholder="8.8.8.8,1.1.1.1"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Only One Session
                </label>
                <select
                  value={profOnlyOne}
                  onChange={(e) => setProfOnlyOne(e.target.value as 'default' | 'yes' | 'no')}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  <option value="yes">Ya (1 Sesi)</option>
                  <option value="no">Tidak</option>
                  <option value="default">Default</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={creatingProfile}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-green-700 dark:hover:bg-green-600"
            >
              {creatingProfile ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : editingProfileId ? (
                <Pencil className="h-4 w-4" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>
                {!routerStatus.connected
                  ? 'Hubungkan Router'
                  : editingProfileId
                  ? 'Perbarui Profile MikroTik'
                  : 'Simpan Profile ke MikroTik'}
              </span>
            </button>
          </form>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white lg:col-span-8 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Daftar Profile PPPoE ({profiles.length})
              </h2>
            </div>

            {!routerStatus.connected ? (
              renderDisconnectedBanner(
                'Hubungkan router MikroTik untuk melihat dan mengelola profil kecepatan PPPoE.'
              )
            ) : profiles.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                {loading ? 'Memuat daftar profile...' : 'Belum ada profile PPPoE ditemukan.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                      <th className="px-4 py-2.5">Nama Profile</th>
                      <th className="px-4 py-2.5">Rate Limit</th>
                      <th className="px-4 py-2.5">Local / Remote</th>
                      <th className="px-4 py-2.5">DNS Server</th>
                      <th className="px-4 py-2.5">Only One</th>
                      <th className="px-4 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {profiles.map((p) => (
                      <tr key={p['.id'] || p.name} className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40">
                        <td className="px-4 py-2.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                          {p.name}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-zinc-700 dark:text-zinc-300">
                          {p['rate-limit'] || 'Unlimited'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-zinc-600 dark:text-zinc-400">
                          {p['local-address'] || '-'} / {p['remote-address'] || '-'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-zinc-600 dark:text-zinc-400">
                          {p['dns-server'] || '-'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-zinc-600 dark:text-zinc-400">
                          {p['only-one'] || 'default'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            {p['.id'] && (
                              <button
                                type="button"
                                onClick={() => startEditProfile(p)}
                                aria-label={`Edit profile ${p.name}`}
                                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-green-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {p.name !== 'default' && p.name !== 'default-encryption' && (
                              <button
                                type="button"
                                disabled={busyId === p['.id']}
                                onClick={() => handleDeleteProfile(p['.id'], p.name)}
                                aria-label={`Hapus profile ${p.name}`}
                                className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-MENU 3: PENGATURAN PPPoE */}
      {subTab === 'pengaturan' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 lg:col-span-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Pengaturan Kebijakan Isolir & Pemulihan
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Pengaturan otomatis tersimpan untuk aksi tombol Isolir dan Buka Isolir
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Metode Isolir Pelanggan
              </label>
              <select
                value={settings.isolateMode}
                onChange={(e) => {
                  updateSettings({
                    isolateMode: e.target.value as 'profile' | 'disable',
                  });
                  setFeedback('Metode isolir PPPoE diperbarui.');
                }}
                className="min-h-[40px] w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                <option value="profile">Pindah ke Profil Isolir (Halaman Tunggakan)</option>
                <option value="disable">Nonaktifkan Secret (Disable Akun)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Nama Profil Isolir di MikroTik
              </label>
              <input
                type="text"
                value={settings.isolirProfile}
                onChange={(e) => updateSettings({ isolirProfile: e.target.value })}
                placeholder="isolir"
                className="min-h-[40px] w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
              {profiles.length > 0 && (
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Profil tersedia: {profiles.map((p) => p.name).join(', ')}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Profil Bawaan Saat Buka Isolir (Fallback)
              </label>
              {profiles.length > 0 ? (
                <select
                  value={settings.defaultRestoreProfile}
                  onChange={(e) => {
                    updateSettings({ defaultRestoreProfile: e.target.value });
                    setFeedback('Profil pemulihan bawaan diperbarui.');
                  }}
                  className="min-h-[40px] w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  {profiles.map((p) => (
                    <option key={p['.id'] || p.name} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={settings.defaultRestoreProfile}
                  onChange={(e) => updateSettings({ defaultRestoreProfile: e.target.value })}
                  placeholder="default"
                  className="min-h-[40px] w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white lg:col-span-7 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="border-b border-zinc-100 px-5 py-4 dark:border-zinc-800">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Daftar PPPoE Server pada Router ({servers.length})
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Konfigurasi interface PPPoE Server yang sedang berjalan di MikroTik
              </p>
            </div>

            {!routerStatus.connected ? (
              renderDisconnectedBanner(
                'Hubungkan router MikroTik untuk melihat status konfigurasi PPPoE Server.'
              )
            ) : servers.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                {loading
                  ? 'Memuat konfigurasi PPPoE Server...'
                  : 'Belum ada PPPoE Server yang dikonfigurasi pada router ini.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                      <th className="px-4 py-2.5">Service Name</th>
                      <th className="px-4 py-2.5">Interface</th>
                      <th className="px-4 py-2.5">Default Profile</th>
                      <th className="px-4 py-2.5">MTU / MRU</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {servers.map((srv) => {
                      const isDisabled = srv.disabled === 'true' || srv.disabled === 'yes';
                      return (
                        <tr key={srv['.id'] || `${srv['service-name']}-${srv.interface}`}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {srv['service-name'] || 'service1'}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-zinc-700 dark:text-zinc-300">
                            {srv.interface || '-'}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-zinc-600 dark:text-zinc-400">
                            {srv['default-profile'] || 'default'}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                            {srv['max-mtu'] || '1480'} / {srv['max-mru'] || '1480'}
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`font-semibold ${
                                isDisabled
                                  ? 'text-zinc-500 dark:text-zinc-400'
                                  : 'text-green-700 dark:text-green-400'
                              }`}
                            >
                              {isDisabled ? 'Nonaktif' : 'Aktif'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Secret PPPoE */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleAddSecret}
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {editingSecretId ? 'Edit Akun PPPoE' : 'Tambah Akun PPPoE Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Username PPPoE
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="budi-melati01"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  {editingSecretId ? 'Password Baru (Opsional)' : 'Password PPPoE'}
                </label>
                <input
                  type="text"
                  required={!editingSecretId}
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  placeholder={editingSecretId ? 'Kosongkan jika tidak diubah' : 'Password PPPoE'}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Profil Paket
                </label>
                {profiles.length > 0 ? (
                  <select
                    value={newProfile}
                    onChange={(e) => setNewProfile(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  >
                    {profiles.map((p) => (
                      <option key={p['.id'] || p.name} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={newProfile}
                    onChange={(e) => setNewProfile(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Catatan / Nama Pelanggan
                </label>
                <input
                  type="text"
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Budi Santoso - ODP MLT 01"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creating}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-green-700"
              >
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{editingSecretId ? 'Perbarui Secret' : 'Simpan Secret'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
