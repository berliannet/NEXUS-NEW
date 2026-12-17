import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  FileUp,
  History,
  Laptop,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Router,
  Search,
  Sliders,
  Ticket,
  Trash2,
  Upload,
  UserX,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import {
  HotspotVoucherItem,
  MikrotikHotspotActive,
  MikrotikHotspotHost,
  MikrotikHotspotProfile,
  MikrotikHotspotUser,
  RouterStatusInfo,
  VoucherCharset,
  VoucherSaleRecord,
} from '../types/network';
import { formatBytes, formatRupiah } from '../utils/exportData';
import {
  buildMikhmonOnLoginScript,
  parseMikhmonInput,
  parseMikhmonOnLogin,
} from '../utils/mikhmonParser';

type VoucherSubTab = 'voucher' | 'profile' | 'online' | 'perangkat' | 'riwayat';

const MIGRATED_CACHE_KEY = 'berlian_mikhmon_migrated_v1';

interface SqlMigratedProfileRow {
  id: string;
  name: string;
  rateLimit: string;
  sharedUsers: string;
  sessionTimeout: string;
  validity: string;
  price: number;
  expiredMode: string;
  lockUser: string;
  onLogin: string;
  source: 'mikrotik' | 'mikhmon' | 'manual';
}

interface SqlMigratedVoucherRow {
  id: string;
  name: string;
  password: string;
  profile: string;
  limitUptime: string;
  limitBytesTotal: string;
  uptime: string;
  comment: string;
  disabled: string;
  source: 'mikrotik' | 'mikhmon' | 'manual';
}

function mapSqlProfile(row: SqlMigratedProfileRow): MikrotikHotspotProfile {
  return {
    id: row.id,
    name: row.name,
    'rate-limit': row.rateLimit,
    'shared-users': row.sharedUsers,
    'session-timeout': row.sessionTimeout,
    validity: row.validity || row.sessionTimeout,
    price: row.price || 0,
    expiredMode: row.expiredMode,
    lockUser: row.lockUser,
    'on-login': row.onLogin,
    source: row.source,
  };
}

function mapSqlVoucher(row: SqlMigratedVoucherRow): MikrotikHotspotUser {
  return {
    id: row.id,
    name: row.name,
    password: row.password || row.name,
    profile: row.profile || 'default',
    'limit-uptime': row.limitUptime,
    'limit-bytes-total': row.limitBytesTotal,
    uptime: row.uptime || '0s',
    comment: row.comment,
    disabled: row.disabled || 'false',
    source: row.source,
  };
}

function loadLocalMigratedCache(): {
  profiles: MikrotikHotspotProfile[];
  vouchers: MikrotikHotspotUser[];
} {
  try {
    const raw = localStorage.getItem(MIGRATED_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.profiles) && Array.isArray(parsed.vouchers)) {
        return parsed;
      }
    }
  } catch {
    // Abaikan jika cache lokal belum tersedia
  }
  return { profiles: [], vouchers: [] };
}

interface HotspotVoucherManagerProps {
  routerStatus: RouterStatusInfo;
  authHeaders: Record<string, string>;
  voucherSales: VoucherSaleRecord[];
  onOpenConnectModal: () => void;
  onRecordVoucherSale: (sale: {
    profile: string;
    batchNote: string;
    quantity: number;
    unitPrice: number;
  }) => void;
  onUpsertVoucherSale?: (record: VoucherSaleRecord) => void;
  onDeleteVoucherSale: (id: string) => void;
}

export const HotspotVoucherManager: React.FC<HotspotVoucherManagerProps> = ({
  routerStatus,
  authHeaders,
  voucherSales,
  onOpenConnectModal,
  onRecordVoucherSale,
  onUpsertVoucherSale,
  onDeleteVoucherSale,
}) => {
  const [subTab, setSubTab] = useState<VoucherSubTab>('voucher');

  // Data live dari MikroTik
  const [liveProfiles, setLiveProfiles] = useState<MikrotikHotspotProfile[]>([]);
  const [liveUsers, setLiveUsers] = useState<MikrotikHotspotUser[]>([]);
  const [activeUsers, setActiveUsers] = useState<MikrotikHotspotActive[]>([]);
  const [hosts, setHosts] = useState<MikrotikHotspotHost[]>([]);

  // Data tersimpan di SQLite (hasil migrasi Mikhmon / simpan lokal)
  const initialCache = useMemo(loadLocalMigratedCache, []);
  const [savedProfiles, setSavedProfiles] = useState<MikrotikHotspotProfile[]>(
    initialCache.profiles
  );
  const [savedVouchers, setSavedVouchers] = useState<MikrotikHotspotUser[]>(
    initialCache.vouchers
  );

  const [loading, setLoading] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Form Generator Voucher (tanpa Prefix, Catatan Batch, Judul Kartu, Batas Waktu, dan Kuota)
  const [qty, setQty] = useState('12');
  const [mode, setMode] = useState<'same' | 'pair'>('same');
  const [length, setLength] = useState('6');
  const [charset, setCharset] = useState<VoucherCharset>('alnum');
  const [profile, setProfile] = useState('default');
  const [unitPrice, setUnitPrice] = useState('5000');
  const [recordToReport, setRecordToReport] = useState(true);
  const [creating, setCreating] = useState(false);

  // Form Tambah / Edit Profile Hotspot
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [editingProfileLiveId, setEditingProfileLiveId] = useState<string | null>(null);
  const [profName, setProfName] = useState('');
  const [profRateLimit, setProfRateLimit] = useState('2M/5M');
  const [profSharedUsers, setProfSharedUsers] = useState('1');
  const [profSessionTimeout, setProfSessionTimeout] = useState('1d');
  const [profPrice, setProfPrice] = useState('5000');
  const [creatingProfile, setCreatingProfile] = useState(false);

  // Modal Tambah / Edit Riwayat Voucher (SQLite CRUD, tanpa Catatan Batch)
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [editingHistoryItem, setEditingHistoryItem] = useState<VoucherSaleRecord | null>(null);
  const [histDate, setHistDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [histProfile, setHistProfile] = useState('1 Hari');
  const [histQty, setHistQty] = useState('10');
  const [histPrice, setHistPrice] = useState('5000');

  // Modal Migrasi / Impor Mikhmon
  const [showMikhmonModal, setShowMikhmonModal] = useState(false);
  const [mikhmonTab, setMikhmonTab] = useState<'router' | 'file'>('router');
  const [mikhmonRawInput, setMikhmonRawInput] = useState('');
  const [pushToRouterToo, setPushToRouterToo] = useState(false);
  const [migratingMikhmon, setMigratingMikhmon] = useState(false);
  const mikhmonFileRef = useRef<HTMLInputElement | null>(null);

  // Pencarian per sub-tab
  const [printableVouchers, setPrintableVouchers] = useState<HotspotVoucherItem[]>([]);
  const [search, setSearch] = useState('');
  const [onlineSearch, setOnlineSearch] = useState('');
  const [hostSearch, setHostSearch] = useState('');
  const [historySearch, setHistorySearch] = useState('');

  const saveMigratedCache = useCallback(
    (profs: MikrotikHotspotProfile[], vchs: MikrotikHotspotUser[]) => {
      setSavedProfiles(profs);
      setSavedVouchers(vchs);
      try {
        localStorage.setItem(
          MIGRATED_CACHE_KEY,
          JSON.stringify({ profiles: profs, vouchers: vchs })
        );
      } catch {
        // Abaikan error penyimpanan cache lokal
      }
    },
    []
  );

  const fetchMigratedFromSqlite = useCallback(async () => {
    try {
      const res = await fetch('/api/sqlite/hotspot-migrated');
      if (!res.ok) return;
      const data = await res.json();
      const mappedProfs = Array.isArray(data.profiles)
        ? (data.profiles as SqlMigratedProfileRow[]).map(mapSqlProfile)
        : [];
      const mappedVouchers = Array.isArray(data.vouchers)
        ? (data.vouchers as SqlMigratedVoucherRow[]).map(mapSqlVoucher)
        : [];
      saveMigratedCache(mappedProfs, mappedVouchers);
    } catch {
      // Gunakan cache localStorage jika offline
    }
  }, [saveMigratedCache]);

  useEffect(() => {
    fetchMigratedFromSqlite();
  }, [fetchMigratedFromSqlite]);

  const fetchHotspotData = useCallback(async () => {
    if (!routerStatus.connected) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/mikrotik/hotspot', { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memuat data Hotspot.');
      const fetchedProfiles: MikrotikHotspotProfile[] = (data.profiles || []).map(
        (p: MikrotikHotspotProfile) => {
          const meta = parseMikhmonOnLogin(p['on-login']);
          return {
            ...p,
            validity: p.validity || meta.validity || p['session-timeout'] || '',
            price: p.price ?? meta.price ?? 0,
            expiredMode: p.expiredMode || meta.expiredMode,
            lockUser: p.lockUser || meta.lockUser,
            source: 'mikrotik',
          };
        }
      );
      setLiveProfiles(fetchedProfiles);
      setLiveUsers(data.users || []);
      setActiveUsers(data.active || []);
      setHosts(data.hosts || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data Hotspot.');
    } finally {
      setLoading(false);
    }
  }, [routerStatus.connected, authHeaders]);

  useEffect(() => {
    fetchHotspotData();
  }, [fetchHotspotData]);

  // Gabungkan profil live MikroTik + profil hasil migrasi Mikhmon dari SQLite
  const profiles = useMemo<MikrotikHotspotProfile[]>(() => {
    const map = new Map<string, MikrotikHotspotProfile>();
    for (const sp of savedProfiles) {
      map.set(sp.name, sp);
    }
    for (const lp of liveProfiles) {
      const existing = map.get(lp.name);
      map.set(lp.name, {
        ...existing,
        ...lp,
        price: lp.price || existing?.price || 0,
        validity: lp.validity || lp['session-timeout'] || existing?.validity || '',
      });
    }
    return Array.from(map.values());
  }, [savedProfiles, liveProfiles]);

  // Gabungkan voucher live MikroTik + voucher hasil migrasi Mikhmon dari SQLite
  const users = useMemo<MikrotikHotspotUser[]>(() => {
    const map = new Map<string, MikrotikHotspotUser>();
    for (const sv of savedVouchers) {
      map.set(sv.name, sv);
    }
    for (const lu of liveUsers) {
      if (lu.name === 'default-trial') continue;
      const existing = map.get(lu.name);
      map.set(lu.name, {
        ...existing,
        ...lu,
        password: lu.password || existing?.password || lu.name,
        source: 'mikrotik',
      });
    }
    return Array.from(map.values());
  }, [savedVouchers, liveUsers]);

  // Pastikan profil terpilih selalu valid dan sinkronkan harga saat ganti profil
  useEffect(() => {
    if (profiles.length > 0 && !profiles.some((p) => p.name === profile)) {
      const first = profiles[0];
      setProfile(first.name);
      if (first.price && first.price > 0) {
        setUnitPrice(String(first.price));
      }
    }
  }, [profiles, profile]);

  const handleSelectVoucherProfile = (nextName: string) => {
    setProfile(nextName);
    const matched = profiles.find((p) => p.name === nextName);
    if (matched && matched.price && matched.price > 0) {
      setUnitPrice(String(matched.price));
    }
  };

  const priceLabel = useMemo(
    () =>
      new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        maximumFractionDigits: 0,
      }).format(Number(unitPrice) || 0),
    [unitPrice]
  );

  const parsedMikhmonPreview = useMemo(
    () => parseMikhmonInput(mikhmonRawInput),
    [mikhmonRawInput]
  );

  const handleSyncFromMikhmonRouter = async () => {
    if (!routerStatus.connected) {
      onOpenConnectModal();
      return;
    }
    setMigratingMikhmon(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/mikrotik/hotspot/sync-from-mikhmon', {
        method: 'POST',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menarik profil & voucher Mikhmon dari MikroTik.');
      }
      const mappedProfs = Array.isArray(data.profiles)
        ? (data.profiles as SqlMigratedProfileRow[]).map(mapSqlProfile)
        : [];
      const mappedVouchers = Array.isArray(data.vouchers)
        ? (data.vouchers as SqlMigratedVoucherRow[]).map(mapSqlVoucher)
        : [];
      saveMigratedCache(mappedProfs, mappedVouchers);
      setFeedback(
        `Berhasil memindahkan ${data.importedProfiles || 0} profile dan ${data.importedVouchers || 0} voucher dari Mikhmon / MikroTik ke aplikasi.`
      );
      setShowMikhmonModal(false);
      await fetchHotspotData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal menarik profil & voucher Mikhmon dari MikroTik.'
      );
    } finally {
      setMigratingMikhmon(false);
    }
  };

  const handlePushSavedToRouter = async () => {
    if (!routerStatus.connected) {
      onOpenConnectModal();
      return;
    }
    setMigratingMikhmon(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/mikrotik/hotspot/push-to-router', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mengirim profil & voucher ke MikroTik.');
      }
      setFeedback(
        `Berhasil mengirim ${data.pushedProfiles || 0} profile baru dan ${data.pushedVouchers || 0} voucher baru ke router MikroTik.`
      );
      setShowMikhmonModal(false);
      await fetchHotspotData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal mengirim profil & voucher ke MikroTik.'
      );
    } finally {
      setMigratingMikhmon(false);
    }
  };

  const handleMikhmonFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setMikhmonRawInput(String(reader.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleImportMikhmonText = async () => {
    const { profiles: parsedProfs, vouchers: parsedVouchers } = parsedMikhmonPreview;
    if (parsedProfs.length === 0 && parsedVouchers.length === 0) {
      setError('Tidak ada profile atau voucher Mikhmon yang terdeteksi dari file/teks tersebut.');
      return;
    }

    setMigratingMikhmon(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch('/api/sqlite/hotspot-migrated/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profiles: parsedProfs,
          vouchers: parsedVouchers,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyimpan data impor Mikhmon.');
      }

      const mappedProfs = Array.isArray(data.profiles)
        ? (data.profiles as SqlMigratedProfileRow[]).map(mapSqlProfile)
        : [];
      const mappedVouchers = Array.isArray(data.vouchers)
        ? (data.vouchers as SqlMigratedVoucherRow[]).map(mapSqlVoucher)
        : [];
      saveMigratedCache(mappedProfs, mappedVouchers);

      let pushInfo = '';
      if (pushToRouterToo && routerStatus.connected) {
        const pushRes = await fetch('/api/mikrotik/hotspot/push-to-router', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            profiles: parsedProfs,
            vouchers: parsedVouchers,
          }),
        });
        const pushData = await pushRes.json();
        if (pushRes.ok) {
          pushInfo = ` (${pushData.pushedProfiles || 0} profile & ${pushData.pushedVouchers || 0} voucher juga dikirim ke MikroTik).`;
        }
        await fetchHotspotData();
      }

      setFeedback(
        `Berhasil memindahkan ${data.importedProfiles || 0} profile dan ${data.importedVouchers || 0} voucher Mikhmon ke aplikasi${pushInfo}`
      );
      setMikhmonRawInput('');
      setShowMikhmonModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor data Mikhmon.');
    } finally {
      setMigratingMikhmon(false);
    }
  };

  const handleGenerateVouchers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!routerStatus.connected) {
      onOpenConnectModal();
      return;
    }

    setCreating(true);
    setError(null);
    setFeedback(null);
    try {
      const safeQty = Math.min(100, Math.max(1, Number(qty) || 1));
      const safeLength = Math.min(12, Math.max(4, Number(length) || 6));
      const res = await fetch('/api/mikrotik/hotspot/vouchers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          qty: safeQty,
          mode,
          prefix: '',
          length: safeLength,
          charset,
          profile,
          timeLimit: '',
          dataLimitMb: 0,
          comment: '',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membuat voucher di MikroTik.');

      const createdList: HotspotVoucherItem[] = (data.vouchers || []).map(
        (v: HotspotVoucherItem) => ({
          ...v,
          priceLabel,
        })
      );
      setPrintableVouchers(createdList);
      if (recordToReport && createdList.length > 0) {
        onRecordVoucherSale({
          profile,
          batchNote: '',
          quantity: createdList.length,
          unitPrice: Math.max(0, Number(unitPrice) || 0),
        });
      }
      setFeedback(`${createdList.length} voucher berhasil dibuat di MikroTik.`);
      await fetchHotspotData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat voucher.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteUser = async (u: MikrotikHotspotUser) => {
    const busyKey = u['.id'] || u.id || u.name;
    setBusyActionId(busyKey);
    setError(null);
    try {
      if (u['.id'] && routerStatus.connected) {
        const res = await fetch(`/api/mikrotik/hotspot/users/${encodeURIComponent(u['.id'])}`, {
          method: 'DELETE',
          headers: authHeaders,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal menghapus voucher di MikroTik.');
        await fetchHotspotData();
      }
      // Hapus juga jika tersimpan di SQLite lokal
      const localMatch = savedVouchers.find((sv) => sv.name === u.name);
      if (localMatch) {
        await fetch(
          `/api/sqlite/hotspot-migrated/vouchers/${encodeURIComponent(localMatch.id || u.name)}`,
          { method: 'DELETE' }
        );
        saveMigratedCache(
          savedProfiles,
          savedVouchers.filter((sv) => sv.name !== u.name)
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus voucher.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleStartEditProfile = (p: MikrotikHotspotProfile) => {
    setEditingProfileId(p['.id'] || p.id || p.name);
    setEditingProfileLiveId(p['.id'] || null);
    setProfName(p.name);
    setProfRateLimit(p['rate-limit'] || '');
    setProfSharedUsers(p['shared-users'] || '1');
    setProfSessionTimeout(p.validity || p['session-timeout'] || '');
    setProfPrice(p.price !== undefined && p.price !== null ? String(p.price) : '0');
    setError(null);
  };

  const handleCancelEditProfile = () => {
    setEditingProfileId(null);
    setEditingProfileLiveId(null);
    setProfName('');
    setProfRateLimit('2M/5M');
    setProfSharedUsers('1');
    setProfSessionTimeout('1d');
    setProfPrice('5000');
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = profName.trim();
    if (!cleanName) return;

    setCreatingProfile(true);
    setError(null);
    setFeedback(null);
    try {
      const safePrice = Math.max(0, Math.round(Number(profPrice) || 0));
      const safeSharedUsers = String(Math.max(1, Math.round(Number(profSharedUsers) || 1)));
      const cleanValidity = profSessionTimeout.trim();
      const onLoginScript = buildMikhmonOnLoginScript(safePrice, cleanValidity);

      if (routerStatus.connected) {
        const url = editingProfileLiveId
          ? `/api/mikrotik/hotspot/profiles/${encodeURIComponent(editingProfileLiveId)}`
          : '/api/mikrotik/hotspot/profiles';
        const method = editingProfileLiveId ? 'PUT' : 'POST';
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            name: cleanName,
            rateLimit: profRateLimit.trim(),
            sharedUsers: safeSharedUsers,
            sessionTimeout: cleanValidity,
            validity: cleanValidity,
            price: safePrice,
            onLogin: onLoginScript,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(
            data.error ||
              (editingProfileLiveId
                ? 'Gagal memperbarui profil Hotspot.'
                : 'Gagal menambah profil Hotspot.')
          );
        }
        await fetchHotspotData();
      }

      // Simpan juga di SQLite agar profil selalu tersedia di aplikasi
      const sqliteRes = await fetch('/api/sqlite/hotspot-migrated/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profiles: [
            {
              id: editingProfileId || `mkp-${cleanName}`,
              name: cleanName,
              'rate-limit': profRateLimit.trim(),
              'shared-users': safeSharedUsers,
              'session-timeout': cleanValidity,
              validity: cleanValidity,
              price: safePrice,
              'on-login': onLoginScript,
              source: routerStatus.connected ? 'mikrotik' : 'manual',
            },
          ],
          vouchers: [],
        }),
      });
      if (sqliteRes.ok) {
        const sData = await sqliteRes.json();
        if (Array.isArray(sData.profiles)) {
          saveMigratedCache(
            (sData.profiles as SqlMigratedProfileRow[]).map(mapSqlProfile),
            savedVouchers
          );
        }
      }

      setFeedback(
        editingProfileId
          ? `Profile Hotspot "${cleanName}" berhasil diperbarui.`
          : `Profile Hotspot "${cleanName}" berhasil disimpan.`
      );
      handleCancelEditProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan profil Hotspot.');
    } finally {
      setCreatingProfile(false);
    }
  };

  const openAddHistoryModal = () => {
    setEditingHistoryItem(null);
    setHistDate(new Date().toISOString().slice(0, 10));
    setHistProfile(profiles[0]?.name || '1 Hari');
    setHistQty('10');
    setHistPrice(String(profiles[0]?.price || 5000));
    setShowHistoryModal(true);
  };

  const openEditHistoryModal = (item: VoucherSaleRecord) => {
    setEditingHistoryItem(item);
    setHistDate(item.date);
    setHistProfile(item.profile);
    setHistQty(String(item.quantity));
    setHistPrice(String(item.unitPrice));
    setShowHistoryModal(true);
  };

  const handleSaveHistoryRecord = (e: React.FormEvent) => {
    e.preventDefault();
    const safeQty = Math.max(1, Number(histQty) || 1);
    const safePrice = Math.max(0, Number(histPrice) || 0);
    if (editingHistoryItem && onUpsertVoucherSale) {
      onUpsertVoucherSale({
        ...editingHistoryItem,
        date: histDate,
        profile: histProfile.trim() || 'default',
        batchNote: '',
        quantity: safeQty,
        unitPrice: safePrice,
        totalAmount: safeQty * safePrice,
      });
      setFeedback('Riwayat voucher berhasil diperbarui.');
    } else if (onUpsertVoucherSale) {
      onUpsertVoucherSale({
        id: `vs-${Date.now()}`,
        date: histDate,
        profile: histProfile.trim() || 'default',
        batchNote: '',
        quantity: safeQty,
        unitPrice: safePrice,
        totalAmount: safeQty * safePrice,
        source: 'manual',
        createdAt: new Date().toISOString(),
      });
      setFeedback('Riwayat voucher baru berhasil ditambahkan.');
    } else {
      onRecordVoucherSale({
        profile: histProfile.trim() || 'default',
        batchNote: '',
        quantity: safeQty,
        unitPrice: safePrice,
      });
    }
    setShowHistoryModal(false);
  };

  const handleDeleteProfile = async (p: MikrotikHotspotProfile) => {
    const busyKey = p['.id'] || p.id || p.name;
    setBusyActionId(busyKey);
    setError(null);
    setFeedback(null);
    try {
      if (p['.id'] && routerStatus.connected) {
        const res = await fetch(
          `/api/mikrotik/hotspot/profiles/${encodeURIComponent(p['.id'])}`,
          {
            method: 'DELETE',
            headers: authHeaders,
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal menghapus profil Hotspot.');
        await fetchHotspotData();
      }
      const localMatch = savedProfiles.find((sp) => sp.name === p.name);
      if (localMatch) {
        await fetch(
          `/api/sqlite/hotspot-migrated/profiles/${encodeURIComponent(localMatch.id || p.name)}`,
          { method: 'DELETE' }
        );
        saveMigratedCache(
          savedProfiles.filter((sp) => sp.name !== p.name),
          savedVouchers
        );
      }
      setFeedback(`Profil "${p.name}" berhasil dihapus.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus profil.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleKickActiveUser = async (id?: string, user?: string) => {
    if (!id) return;
    setBusyActionId(id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/mikrotik/hotspot/active/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal memutuskan sesi user.');
      setFeedback(`Sesi user "${user || id}" berhasil diputuskan.`);
      await fetchHotspotData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memutuskan sesi.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleRemoveHost = async (id?: string, mac?: string) => {
    if (!id) return;
    setBusyActionId(id);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch(`/api/mikrotik/hotspot/hosts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mereset perangkat.');
      setFeedback(`Perangkat "${mac || id}" dihapus dari daftar host aktif.`);
      await fetchHotspotData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus perangkat.');
    } finally {
      setBusyActionId(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        (u.profile || '').toLowerCase().includes(q)
      );
    });
  }, [users, search]);

  const handlePreparePrintFromList = () => {
    const profMap = new Map(profiles.map((p) => [p.name, p]));
    const items: HotspotVoucherItem[] = filteredUsers.slice(0, 60).map((u) => {
      const prof = profMap.get(u.profile || 'default');
      const cardPrice = prof?.price && prof.price > 0 ? formatRupiah(prof.price) : priceLabel;
      return {
        username: u.name,
        password: u.password || u.name,
        profile: u.profile || 'default',
        comment: u.comment || '',
        priceLabel: cardPrice,
      };
    });
    setPrintableVouchers(items);
  };

  const filteredActive = useMemo(() => {
    const q = onlineSearch.trim().toLowerCase();
    return activeUsers.filter((u) => {
      if (!q) return true;
      return (
        (u.user || '').toLowerCase().includes(q) ||
        (u.address || '').toLowerCase().includes(q) ||
        (u['mac-address'] || '').toLowerCase().includes(q)
      );
    });
  }, [activeUsers, onlineSearch]);

  const filteredHosts = useMemo(() => {
    const q = hostSearch.trim().toLowerCase();
    return hosts.filter((h) => {
      if (!q) return true;
      return (
        (h['mac-address'] || '').toLowerCase().includes(q) ||
        (h.address || '').toLowerCase().includes(q) ||
        (h['to-address'] || '').toLowerCase().includes(q) ||
        (h.server || '').toLowerCase().includes(q)
      );
    });
  }, [hosts, hostSearch]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return voucherSales.filter((s) => {
      if (!q) return true;
      return s.profile.toLowerCase().includes(q) || s.date.toLowerCase().includes(q);
    });
  }, [voucherSales, historySearch]);

  const historySummary = useMemo(() => {
    const totalVoucher = filteredHistory.reduce((acc, s) => acc + s.quantity, 0);
    const totalRevenue = filteredHistory.reduce((acc, s) => acc + s.totalAmount, 0);
    return { batches: filteredHistory.length, totalVoucher, totalRevenue };
  }, [filteredHistory]);

  const subTabs: {
    id: VoucherSubTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    colorClass: string;
  }[] = [
    {
      id: 'voucher',
      label: 'Voucher',
      icon: Ticket,
      colorClass: 'bg-gradient-to-r from-emerald-600 to-green-600 text-white',
    },
    {
      id: 'profile',
      label: 'Profile',
      icon: Sliders,
      colorClass: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white',
    },
    {
      id: 'online',
      label: 'Pengguna Online',
      icon: Users,
      colorClass: 'bg-gradient-to-r from-cyan-600 to-teal-600 text-white',
    },
    {
      id: 'perangkat',
      label: 'Daftar Perangkat',
      icon: Laptop,
      colorClass: 'bg-gradient-to-r from-violet-600 to-purple-600 text-white',
    },
    {
      id: 'riwayat',
      label: 'Riwayat Voucher',
      icon: History,
      colorClass: 'bg-gradient-to-r from-amber-600 to-orange-600 text-white',
    },
  ];

  const renderDisconnectedBanner = (desc: string) => (
    <div className="p-10 text-center">
      <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
        Belum ada koneksi ke server MikroTik
      </p>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{desc}</p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={onOpenConnectModal}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-110"
        >
          <Router className="h-3.5 w-3.5" />
          <span>Hubungkan MikroTik</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMikhmonTab('file');
            setShowMikhmonModal(true);
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
        >
          <ArrowRightLeft className="h-3.5 w-3.5" />
          <span>Impor dari Mikhmon</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Status Banner Router Full Warna (No-Print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-amber-600 via-orange-600 to-emerald-700 p-4 text-white shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/15 text-white">
            <Wifi className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-base font-bold text-white">
              Manajemen Hotspot & Voucher
            </h1>
            <p className="text-xs text-amber-50">
              {routerStatus.connected
                ? `${routerStatus.identity} · ${users.length} voucher · ${profiles.length} profile · ${activeUsers.length} online · ${hosts.length} perangkat`
                : `${users.length} voucher tersimpan · ${profiles.length} profile tersimpan · Hubungkan router atau impor langsung dari Mikhmon.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMikhmonTab(routerStatus.connected ? 'router' : 'file');
              setShowMikhmonModal(true);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            <span>Impor Mikhmon</span>
          </button>
          {routerStatus.connected && (
            <button
              type="button"
              onClick={fetchHotspotData}
              disabled={loading}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenConnectModal}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-zinc-950 px-3.5 py-1.5 text-xs font-semibold text-green-400 hover:bg-zinc-900"
          >
            <Router className="h-3.5 w-3.5" />
            <span>{routerStatus.connected ? 'Pengaturan Router' : 'Hubungkan MikroTik'}</span>
          </button>
        </div>
      </div>

      {/* Sub-Menu Hotspot Full Warna: Voucher, Profile, Pengguna Online, Daftar Perangkat, Riwayat Voucher */}
      <div className="no-print overflow-x-auto rounded-xl border border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-max items-center gap-2">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const isActive = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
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
        <div className="no-print rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-xs font-medium text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200">
          {feedback}
        </div>
      )}

      {error && (
        <div className="no-print rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* SUB-MENU 1: VOUCHER */}
      {subTab === 'voucher' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <form
            onSubmit={handleGenerateVouchers}
            className="no-print space-y-3 rounded-xl border border-zinc-200 bg-white p-4 lg:col-span-4 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <Ticket className="h-4 w-4 text-green-600" />
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Buat Voucher Hotspot
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Jumlah Voucher
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={qty}
                  placeholder="12"
                  onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Mode Kode
                </label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'same' | 'pair')}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  <option value="same">Kode = Password</option>
                  <option value="pair">User & Password</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Panjang Kode
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={length}
                  placeholder="6"
                  onChange={(e) => setLength(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Pilihan Karakter
                </label>
                <select
                  value={charset}
                  onChange={(e) => setCharset(e.target.value as VoucherCharset)}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  <option value="upper">BERLIAN</option>
                  <option value="lower">berlian</option>
                  <option value="mixed">BerLIaN</option>
                  <option value="alnum">B6E7RL3IAN</option>
                  <option value="lower_alnum">b2er9li6an</option>
                  <option value="mixed_alnum">B3eR6Li7aN</option>
                  <option value="digits">4619746267</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Profil Hotspot
                </label>
                {profiles.length > 0 ? (
                  <select
                    value={profile}
                    onChange={(e) => handleSelectVoucherProfile(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  >
                    {profiles.map((p) => (
                      <option key={p['.id'] || p.id || p.name} value={p.name}>
                        {p.name}
                        {p.price && p.price > 0 ? ` (${formatRupiah(p.price)})` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={profile}
                    onChange={(e) => setProfile(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Harga Satuan (Rp)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={unitPrice}
                  placeholder="5000"
                  onChange={(e) => setUnitPrice(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={recordToReport}
                onChange={(e) => setRecordToReport(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 text-green-600 focus:ring-green-600"
              />
              <span>Catat otomatis ke Riwayat & Laporan Harian</span>
            </label>

            <button
              type="submit"
              disabled={creating}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60"
            >
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {routerStatus.connected
                  ? qty
                    ? `Generate ${qty} Voucher ke MikroTik`
                    : 'Generate Voucher ke MikroTik'
                  : 'Hubungkan Router untuk Generate'}
              </span>
            </button>
          </form>

          {/* Daftar Voucher & Lembar Cetak */}
          <div className="space-y-4 lg:col-span-8">
            {printableVouchers.length > 0 && (
              <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Pratinjau Cetak Kartu Voucher ({printableVouchers.length} kartu)
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Siap cetak ke printer thermal atau kertas A4
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPrintableVouchers([])}
                      className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      Tutup
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-600"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Cetak Voucher</span>
                    </button>
                  </div>
                </div>

                <div className="print-only-sheet grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                  {printableVouchers.map((v, idx) => (
                    <div
                      key={`${v.username}-${idx}`}
                      className="rounded-lg border border-dashed border-zinc-400 bg-white p-2.5 text-zinc-900"
                    >
                      <div className="flex items-center justify-between border-b border-zinc-200 pb-1 text-[10px] font-semibold">
                        <span className="truncate">{v.profile}</span>
                        <span className="font-mono">{v.priceLabel}</span>
                      </div>
                      <div className="my-2 text-center">
                        <p className="text-[10px] text-zinc-500">
                          {v.username === v.password ? 'Kode Voucher' : 'Username / Password'}
                        </p>
                        <p className="font-mono text-sm font-bold tracking-wider text-zinc-950">
                          {v.username}
                        </p>
                        {v.username !== v.password && (
                          <p className="font-mono text-xs font-semibold text-zinc-700">
                            {v.password}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="no-print overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 p-3 dark:border-zinc-800">
                <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Cari kode voucher atau profil..."
                    className="min-h-[38px] w-full rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pr-3 pl-9 text-xs text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {routerStatus.connected && savedVouchers.length > 0 && (
                    <button
                      type="button"
                      disabled={migratingMikhmon}
                      onClick={handlePushSavedToRouter}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Kirim ke MikroTik</span>
                    </button>
                  )}

                  {filteredUsers.length > 0 && (
                    <button
                      type="button"
                      onClick={handlePreparePrintFromList}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Siapkan Cetak ({Math.min(60, filteredUsers.length)})</span>
                    </button>
                  )}
                </div>
              </div>

              {filteredUsers.length === 0 ? (
                !routerStatus.connected ? (
                  renderDisconnectedBanner(
                    'Hubungkan router MikroTik Anda atau gunakan tombol Impor dari Mikhmon untuk memindahkan daftar voucher & profil ke aplikasi ini.'
                  )
                ) : (
                  <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    {loading
                      ? 'Memuat daftar voucher dari MikroTik...'
                      : 'Tidak ada voucher Hotspot yang ditemukan.'}
                  </div>
                )
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                        <th className="px-4 py-2.5">Username / Kode</th>
                        <th className="px-4 py-2.5">Password</th>
                        <th className="px-4 py-2.5">Profil</th>
                        <th className="px-4 py-2.5">Terpakai</th>
                        <th className="px-4 py-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {filteredUsers.slice(0, 150).map((u) => {
                        const rowKey = u['.id'] || u.id || u.name;
                        return (
                          <tr
                            key={rowKey}
                            className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                          >
                            <td className="px-4 py-2.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                              {u.name}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-zinc-600 dark:text-zinc-400">
                              {u.password || u.name}
                            </td>
                            <td className="px-4 py-2.5 text-zinc-700 dark:text-zinc-300">
                              {u.profile || 'default'}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-zinc-600 tabular-nums dark:text-zinc-400">
                              {u.uptime || '0s'}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={busyActionId === rowKey}
                                onClick={() => handleDeleteUser(u)}
                                aria-label={`Hapus voucher ${u.name}`}
                                className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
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
        </div>
      )}

      {/* SUB-MENU 2: PROFILE HOTSPOT */}
      {subTab === 'profile' && (
        <div className="no-print grid grid-cols-1 gap-4 lg:grid-cols-12">
          <form
            onSubmit={handleCreateProfile}
            className="space-y-3 rounded-xl border border-zinc-200 bg-white p-4 lg:col-span-4 dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-green-600" />
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {editingProfileId ? 'Edit Profile Hotspot' : 'Tambah Profile Hotspot'}
                </h2>
              </div>
              {editingProfileId && (
                <button
                  type="button"
                  onClick={handleCancelEditProfile}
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
                placeholder="Misal: 1Hari-5000"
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
                placeholder="2M/5M"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Shared Users
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={profSharedUsers}
                  placeholder="1"
                  onChange={(e) => setProfSharedUsers(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Masa Aktif / Timeout
                </label>
                <input
                  type="text"
                  value={profSessionTimeout}
                  onChange={(e) => setProfSessionTimeout(e.target.value)}
                  placeholder="1d / 6h"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Harga Voucher (Rp)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={profPrice}
                placeholder="5000"
                onChange={(e) => setProfPrice(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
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
                {editingProfileId
                  ? 'Perbarui Profile'
                  : routerStatus.connected
                  ? 'Simpan Profile ke MikroTik'
                  : 'Simpan Profile ke Aplikasi'}
              </span>
            </button>
          </form>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white lg:col-span-8 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Daftar Profile Hotspot ({profiles.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {routerStatus.connected && savedProfiles.length > 0 && (
                  <button
                    type="button"
                    disabled={migratingMikhmon}
                    onClick={handlePushSavedToRouter}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Kirim ke MikroTik</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMikhmonTab(routerStatus.connected ? 'router' : 'file');
                    setShowMikhmonModal(true);
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>Impor Mikhmon</span>
                </button>
              </div>
            </div>

            {profiles.length === 0 ? (
              !routerStatus.connected ? (
                renderDisconnectedBanner(
                  'Hubungkan router MikroTik atau impor file profile Mikhmon untuk memindahkan daftar profile ke aplikasi.'
                )
              ) : (
                <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  {loading ? 'Memuat daftar profile...' : 'Belum ada profile Hotspot terdaftar.'}
                </div>
              )
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                      <th className="px-4 py-2.5">Nama Profile</th>
                      <th className="px-4 py-2.5">Rate Limit</th>
                      <th className="px-4 py-2.5">Masa Aktif</th>
                      <th className="px-4 py-2.5">Shared</th>
                      <th className="px-4 py-2.5 text-right">Harga</th>
                      <th className="px-4 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {profiles.map((p) => {
                      const rowKey = p['.id'] || p.id || p.name;
                      return (
                        <tr
                          key={rowKey}
                          className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                        >
                          <td className="px-4 py-2.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                            {p.name}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-zinc-700 dark:text-zinc-300">
                            {p['rate-limit'] || 'Unlimited'}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                            {p.validity || p['session-timeout'] || '-'}
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                            {p['shared-users'] || '1'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-green-700 dark:text-green-400">
                            {p.price && p.price > 0 ? formatRupiah(p.price) : '-'}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleStartEditProfile(p)}
                                aria-label={`Edit profile ${p.name}`}
                                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-green-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              {p.name !== 'default' && (
                                <button
                                  type="button"
                                  disabled={busyActionId === rowKey}
                                  onClick={() => handleDeleteProfile(p)}
                                  aria-label={`Hapus profile ${p.name}`}
                                  className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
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

      {/* SUB-MENU 3: PENGGUNA ONLINE HOTSPOT */}
      {subTab === 'online' && (
        <div className="no-print overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 p-4 dark:border-zinc-800">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Pengguna Online Hotspot ({activeUsers.length})
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Daftar sesi Hotspot yang sedang login dan aktif menggunakan internet
              </p>
            </div>
            <div className="relative min-w-[220px]">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={onlineSearch}
                onChange={(e) => setOnlineSearch(e.target.value)}
                placeholder="Cari user, IP, atau MAC..."
                className="min-h-[38px] w-full rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pr-3 pl-9 text-xs text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
          </div>

          {!routerStatus.connected ? (
            renderDisconnectedBanner(
              'Hubungkan router MikroTik untuk memantau pengguna Hotspot yang sedang online.'
            )
          ) : filteredActive.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {loading ? 'Memuat pengguna online...' : 'Tidak ada pengguna Hotspot yang sedang online.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                    <th className="px-4 py-2.5">Username</th>
                    <th className="px-4 py-2.5">IP Address</th>
                    <th className="px-4 py-2.5">MAC Address</th>
                    <th className="px-4 py-2.5">Uptime</th>
                    <th className="px-4 py-2.5 text-right">Pemakaian</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filteredActive.map((u) => {
                    const totalBytes =
                      (Number(u['bytes-in']) || 0) + (Number(u['bytes-out']) || 0);
                    return (
                      <tr
                        key={u['.id'] || `${u.user}-${u.address}`}
                        className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                      >
                        <td className="px-4 py-2.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                          {u.user || '-'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-zinc-700 dark:text-zinc-300">
                          {u.address || '-'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-zinc-500 dark:text-zinc-400">
                          {u['mac-address'] || '-'}
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {u.uptime || '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-200">
                          {formatBytes(totalBytes)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={busyActionId === u['.id']}
                            onClick={() => handleKickActiveUser(u['.id'], u.user)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
                          >
                            <UserX className="h-3.5 w-3.5" />
                            <span>Putuskan</span>
                          </button>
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

      {/* SUB-MENU 4: DAFTAR PERANGKAT (HOTSPOT HOSTS) */}
      {subTab === 'perangkat' && (
        <div className="no-print overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 p-4 dark:border-zinc-800">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Daftar Perangkat Terhubung ({hosts.length})
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Semua perangkat klien (HP/laptop/AP) yang terdeteksi di interface Hotspot
              </p>
            </div>
            <div className="relative min-w-[220px]">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={hostSearch}
                onChange={(e) => setHostSearch(e.target.value)}
                placeholder="Cari MAC, IP, atau server..."
                className="min-h-[38px] w-full rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pr-3 pl-9 text-xs text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
          </div>

          {!routerStatus.connected ? (
            renderDisconnectedBanner(
              'Hubungkan router MikroTik untuk melihat daftar perangkat klien pada Hotspot.'
            )
          ) : filteredHosts.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {loading ? 'Memuat daftar perangkat...' : 'Tidak ada perangkat yang terdeteksi di Hotspot.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                    <th className="px-4 py-2.5">MAC Address</th>
                    <th className="px-4 py-2.5">IP Address</th>
                    <th className="px-4 py-2.5">Server</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Uptime</th>
                    <th className="px-4 py-2.5 text-right">Pemakaian</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {filteredHosts.map((h) => {
                    const totalBytes =
                      (Number(h['bytes-in']) || 0) + (Number(h['bytes-out']) || 0);
                    const isBypassed = h.bypassed === 'true' || h.bypassed === 'yes';
                    const isAuth = h.authorized === 'true' || h.authorized === 'yes';
                    const statusLabel = isBypassed
                      ? 'Bypass'
                      : isAuth
                      ? 'Terotorisasi'
                      : 'Belum Login';
                    return (
                      <tr
                        key={h['.id'] || `${h['mac-address']}-${h.address}`}
                        className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                      >
                        <td className="px-4 py-2.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                          {h['mac-address'] || '-'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-zinc-700 dark:text-zinc-300">
                          {h['to-address'] || h.address || '-'}
                        </td>
                        <td className="px-4 py-2.5 text-zinc-600 dark:text-zinc-400">
                          {h.server || '-'}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`font-semibold ${
                              isBypassed
                                ? 'text-green-600 dark:text-green-400'
                                : isAuth
                                ? 'text-green-700 dark:text-green-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                          {h.uptime || '-'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-200">
                          {formatBytes(totalBytes)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={busyActionId === h['.id']}
                            onClick={() => handleRemoveHost(h['.id'], h['mac-address'])}
                            aria-label={`Reset perangkat ${h['mac-address']}`}
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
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

      {/* SUB-MENU 5: RIWAYAT VOUCHER (tanpa Catatan Batch) */}
      {subTab === 'riwayat' && (
        <div className="no-print space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 p-4 text-white shadow-sm">
              <p className="text-xs font-medium text-blue-100">Total Transaksi Tercatat</p>
              <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                {historySummary.batches}
              </p>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-amber-600 to-orange-700 p-4 text-white shadow-sm">
              <p className="text-xs font-medium text-amber-100">Total Lembar Voucher</p>
              <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                {historySummary.totalVoucher}
              </p>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-emerald-600 to-green-700 p-4 text-white shadow-sm">
              <p className="text-xs font-medium text-emerald-100">Total Nilai Voucher</p>
              <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
                {formatRupiah(historySummary.totalRevenue)}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 p-4 dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Riwayat Pembuatan & Penjualan Voucher
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Catatan seluruh transaksi voucher yang tersimpan di database SQLite
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px]">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Cari tanggal atau profil..."
                    className="min-h-[38px] w-full rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pr-3 pl-9 text-xs text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
                <button
                  type="button"
                  onClick={openAddHistoryModal}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-green-700 dark:hover:bg-green-600"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Riwayat</span>
                </button>
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Belum ada riwayat voucher yang tercatat.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                      <th className="px-4 py-2.5">Tanggal</th>
                      <th className="px-4 py-2.5">Profil</th>
                      <th className="px-4 py-2.5 text-right">Jumlah</th>
                      <th className="px-4 py-2.5 text-right">Harga Satuan</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                      <th className="px-4 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {filteredHistory.map((item) => (
                      <tr
                        key={item.id}
                        className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                      >
                        <td className="px-4 py-2.5 font-mono text-zinc-700 tabular-nums dark:text-zinc-300">
                          {item.date}
                        </td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                          {item.profile}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-200">
                          {item.quantity}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                          {formatRupiah(item.unitPrice)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-green-700 dark:text-green-400">
                          {formatRupiah(item.totalAmount)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditHistoryModal(item)}
                              aria-label={`Edit riwayat ${item.profile} ${item.date}`}
                              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-green-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteVoucherSale(item.id)}
                              aria-label={`Hapus riwayat ${item.profile} ${item.date}`}
                              className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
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

      {/* Modal Tambah / Edit Riwayat Voucher (tanpa Catatan Batch) */}
      {showHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveHistoryRecord}
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {editingHistoryItem ? 'Edit Riwayat Voucher' : 'Tambah Riwayat Voucher'}
              </h3>
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Tanggal
                  </label>
                  <input
                    type="date"
                    required
                    value={histDate}
                    onChange={(e) => setHistDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Profil Voucher
                  </label>
                  <input
                    type="text"
                    required
                    value={histProfile}
                    onChange={(e) => setHistProfile(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Jumlah Voucher
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={histQty}
                    placeholder="10"
                    onChange={(e) => setHistQty(e.target.value.replace(/[^0-9]/g, ''))}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Harga Satuan (Rp)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={histPrice}
                    placeholder="5000"
                    onChange={(e) => setHistPrice(e.target.value.replace(/[^0-9]/g, ''))}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
              </div>

              <p className="font-mono text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Total: {formatRupiah((Number(histQty) || 0) * (Number(histPrice) || 0))}
              </p>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowHistoryModal(false)}
                className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-green-700"
              >
                {editingHistoryItem ? 'Perbarui Riwayat' : 'Simpan Riwayat'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Migrasi Profile & Voucher dari Mikhmon */}
      {showMikhmonModal && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div>
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  Pindahkan Profile & Voucher dari Mikhmon
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Tarik langsung dari MikroTik Mikhmon atau impor dari file export (.rsc / .csv / .json)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMikhmonModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Pilihan Mode Migrasi */}
            <div className="mt-4 flex items-center gap-2 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800">
              <button
                type="button"
                onClick={() => setMikhmonTab('router')}
                className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                  mikhmonTab === 'router'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Tarik dari Router MikroTik
              </button>
              <button
                type="button"
                onClick={() => setMikhmonTab('file')}
                className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors ${
                  mikhmonTab === 'file'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                Impor File / Skrip (.rsc / .csv)
              </button>
            </div>

            {mikhmonTab === 'router' ? (
              <div className="mt-4 space-y-4">
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Sinkronisasi Otomatis dari Mikhmon via MikroTik
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Profile dan voucher yang Anda buat di Mikhmon tersimpan langsung di MikroTik (termasuk
                    harga dan masa aktif di skrip <span className="font-mono">on-login</span>). Tekan
                    tombol di bawah untuk menarik seluruh profile beserta vouchernya ke database aplikasi ini.
                  </p>
                </div>

                {routerStatus.connected ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={migratingMikhmon}
                      onClick={handleSyncFromMikhmonRouter}
                      className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60"
                    >
                      {migratingMikhmon ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      <span>Tarik Semua Profile & Voucher Mikhmon</span>
                    </button>

                    {(savedProfiles.length > 0 || savedVouchers.length > 0) && (
                      <button
                        type="button"
                        disabled={migratingMikhmon}
                        onClick={handlePushSavedToRouter}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Kirim Data Tersimpan ke MikroTik</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-center dark:border-amber-900 dark:bg-amber-950/40">
                    <p className="text-xs font-medium text-amber-800 dark:text-amber-200">
                      Router MikroTik belum terhubung. Hubungkan router yang sama dengan Mikhmon Anda, atau gunakan tab Impor File / Skrip.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setShowMikhmonModal(false);
                        onOpenConnectModal();
                      }}
                      className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-green-700"
                    >
                      <Router className="h-3.5 w-3.5" />
                      <span>Hubungkan MikroTik</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Cara Export dari MikroTik / Mikhmon:
                  </p>
                  <p className="mt-1">
                    1. Di Terminal Winbox/Mikhmon jalankan:{' '}
                    <code className="rounded bg-zinc-200 px-1.5 py-0.5 font-mono text-[11px] dark:bg-zinc-700">
                      /ip hotspot user profile export
                    </code>{' '}
                    dan{' '}
                    <code className="rounded bg-zinc-200 px-1.5 py-0.5 font-mono text-[11px] dark:bg-zinc-700">
                      /ip hotspot user export
                    </code>
                  </p>
                  <p className="mt-1">
                    2. Atau unggah file <span className="font-mono">.rsc</span> / export{' '}
                    <span className="font-mono">.csv</span> voucher dari Mikhmon, lalu tempel di bawah ini.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    ref={mikhmonFileRef}
                    type="file"
                    accept=".rsc,.txt,.csv,.json"
                    onChange={handleMikhmonFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => mikhmonFileRef.current?.click()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    <span>Pilih File (.rsc / .csv / .json)</span>
                  </button>

                  {mikhmonRawInput.trim() && (
                    <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      Terdeteksi: {parsedMikhmonPreview.profiles.length} Profile ·{' '}
                      {parsedMikhmonPreview.vouchers.length} Voucher
                    </span>
                  )}
                </div>

                <textarea
                  rows={7}
                  value={mikhmonRawInput}
                  onChange={(e) => setMikhmonRawInput(e.target.value)}
                  placeholder={`Tempel skrip .rsc atau CSV Mikhmon di sini...\nContoh:\n/ip hotspot user profile\nadd name="1Hari-5K" rate-limit="2M/5M" on-login=":put (\\",rem,5000,1d,5000,,Enable,\\");"\n/ip hotspot user\nadd name=A7B9K2 password=A7B9K2 profile="1Hari-5K" limit-uptime=1d`}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs text-zinc-900 focus:border-green-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />

                {(parsedMikhmonPreview.profiles.length > 0 ||
                  parsedMikhmonPreview.vouchers.length > 0) && (
                  <div className="max-h-40 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-700">
                    <table className="w-full border-collapse text-left text-[11px]">
                      <thead>
                        <tr className="border-b border-zinc-200 bg-zinc-50 font-semibold text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          <th className="px-3 py-1.5">Tipe</th>
                          <th className="px-3 py-1.5">Nama / Kode</th>
                          <th className="px-3 py-1.5">Detail (Rate / Profil)</th>
                          <th className="px-3 py-1.5 text-right">Masa Aktif / Harga</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {parsedMikhmonPreview.profiles.slice(0, 10).map((p) => (
                          <tr key={`prev-p-${p.name}`}>
                            <td className="px-3 py-1 font-semibold text-blue-600 dark:text-blue-400">
                              Profile
                            </td>
                            <td className="px-3 py-1 font-mono font-semibold">{p.name}</td>
                            <td className="px-3 py-1 font-mono">
                              {p['rate-limit'] || 'Unlimited'}
                            </td>
                            <td className="px-3 py-1 text-right font-mono tabular-nums">
                              {p.validity || p['session-timeout'] || '-'}{' '}
                              {p.price ? `· ${formatRupiah(p.price)}` : ''}
                            </td>
                          </tr>
                        ))}
                        {parsedMikhmonPreview.vouchers.slice(0, 15).map((v) => (
                          <tr key={`prev-v-${v.name}`}>
                            <td className="px-3 py-1 font-semibold text-emerald-600 dark:text-emerald-400">
                              Voucher
                            </td>
                            <td className="px-3 py-1 font-mono font-semibold">{v.name}</td>
                            <td className="px-3 py-1">{v.profile || 'default'}</td>
                            <td className="px-3 py-1 text-right font-mono tabular-nums">
                              {v['limit-uptime'] || '-'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {routerStatus.connected && (
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                    <input
                      type="checkbox"
                      checked={pushToRouterToo}
                      onChange={(e) => setPushToRouterToo(e.target.checked)}
                      className="h-4 w-4 rounded border-zinc-300 text-green-600 focus:ring-green-600"
                    />
                    <span>Sekaligus kirim profil & voucher ini ke router MikroTik yang terhubung</span>
                  </label>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowMikhmonModal(false)}
                    className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={
                      migratingMikhmon ||
                      (parsedMikhmonPreview.profiles.length === 0 &&
                        parsedMikhmonPreview.vouchers.length === 0)
                    }
                    onClick={handleImportMikhmonText}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
                  >
                    {migratingMikhmon && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Pindahkan ke Aplikasi</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
