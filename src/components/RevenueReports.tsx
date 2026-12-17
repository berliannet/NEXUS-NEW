import React, { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  FinancialLedgerData,
  MikrotikPppSecret,
  PppoeBillingRecord,
  PppoePaymentStatus,
  RouterStatusInfo,
  VoucherSaleRecord,
} from '../types/network';
import {
  exportLedgerJSON,
  exportPppoeBillingCSV,
  exportVoucherSalesCSV,
  formatRupiah,
} from '../utils/exportData';

interface RevenueReportsProps {
  ledger: FinancialLedgerData;
  routerStatus: RouterStatusInfo;
  authHeaders: Record<string, string>;
  onUpdateLedger: (next: FinancialLedgerData) => void;
}

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agt',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export const RevenueReports: React.FC<RevenueReportsProps> = ({
  ledger,
  routerStatus,
  authHeaders,
  onUpdateLedger,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);
  const currentYear = Number(today.slice(0, 4));

  const [reportTab, setReportTab] = useState<'voucher_harian' | 'pppoe_bulanan' | 'ringkasan_tahunan'>(
    'voucher_harian'
  );
  const [selectedDate, setSelectedDate] = useState(today);
  const [voucherScope, setVoucherScope] = useState<'hari' | 'bulan' | 'semua'>('hari');
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [selectedYear, setSelectedYear] = useState(currentYear);

  // Modal Catat / Edit Penjualan Voucher Manual
  const [showSaleModal, setShowSaleModal] = useState(false);
  const [editingSaleRecord, setEditingSaleRecord] = useState<VoucherSaleRecord | null>(null);
  const [saleDate, setSaleDate] = useState(today);
  const [saleProfile, setSaleProfile] = useState('1 Hari');
  const [saleQty, setSaleQty] = useState(10);
  const [salePrice, setSalePrice] = useState(5000);
  const [saleNote, setSaleNote] = useState('');

  // Modal Tambah / Edit Tagihan PPPoE
  const [showPppModal, setShowPppModal] = useState(false);
  const [editingInvoiceRecord, setEditingInvoiceRecord] = useState<PppoeBillingRecord | null>(null);
  const [pppUsername, setPppUsername] = useState('');
  const [pppCustomerName, setPppCustomerName] = useState('');
  const [pppPackage, setPppPackage] = useState('Home 20 Mbps');
  const [pppAmount, setPppAmount] = useState(150000);
  const [pppDueDate, setPppDueDate] = useState(`${currentMonth}-20`);
  const [pppStatus, setPppStatus] = useState<PppoePaymentStatus>('belum_bayar');

  const [syncingPppoe, setSyncingPppoe] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // --- 1. Penjualan Voucher Harian ---
  const filteredVoucherSales = useMemo(() => {
    return ledger.voucherSales
      .filter((s) => {
        if (voucherScope === 'hari') return s.date === selectedDate;
        if (voucherScope === 'bulan') return s.date.startsWith(selectedDate.slice(0, 7));
        return true;
      })
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [ledger.voucherSales, voucherScope, selectedDate]);

  const voucherSummary = useMemo(() => {
    const totalQty = filteredVoucherSales.reduce((acc, s) => acc + s.quantity, 0);
    const totalRp = filteredVoucherSales.reduce((acc, s) => acc + s.totalAmount, 0);
    return { totalQty, totalRp };
  }, [filteredVoucherSales]);

  const openAddSaleModal = () => {
    setEditingSaleRecord(null);
    setSaleDate(today);
    setSaleProfile('1 Hari');
    setSaleQty(10);
    setSalePrice(5000);
    setSaleNote('');
    setShowSaleModal(true);
  };

  const openEditSaleModal = (rec: VoucherSaleRecord) => {
    setEditingSaleRecord(rec);
    setSaleDate(rec.date);
    setSaleProfile(rec.profile);
    setSaleQty(rec.quantity);
    setSalePrice(rec.unitPrice);
    setSaleNote(rec.batchNote);
    setShowSaleModal(true);
  };

  const handleAddVoucherSale = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.max(1, Number(saleQty) || 1);
    const unitPrice = Math.max(0, Number(salePrice) || 0);
    if (editingSaleRecord) {
      onUpdateLedger({
        ...ledger,
        voucherSales: ledger.voucherSales.map((item) =>
          item.id === editingSaleRecord.id
            ? {
                ...item,
                date: saleDate,
                profile: saleProfile.trim() || 'default',
                batchNote: saleNote.trim(),
                quantity: qty,
                unitPrice,
                totalAmount: qty * unitPrice,
              }
            : item
        ),
      });
    } else {
      const record: VoucherSaleRecord = {
        id: `vs-${Date.now()}`,
        date: saleDate,
        profile: saleProfile.trim() || 'default',
        batchNote: saleNote.trim(),
        quantity: qty,
        unitPrice,
        totalAmount: qty * unitPrice,
        source: 'manual',
        createdAt: new Date().toISOString(),
      };
      onUpdateLedger({
        ...ledger,
        voucherSales: [record, ...ledger.voucherSales],
      });
    }
    setEditingSaleRecord(null);
    setSaleNote('');
    setShowSaleModal(false);
  };

  const handleDeleteVoucherSale = (id: string) => {
    onUpdateLedger({
      ...ledger,
      voucherSales: ledger.voucherSales.filter((s) => s.id !== id),
    });
  };

  // --- 2. Pendapatan Bulanan PPPoE ---
  const monthlyInvoices = useMemo(() => {
    return ledger.pppoeInvoices.filter((inv) => inv.month === selectedMonth);
  }, [ledger.pppoeInvoices, selectedMonth]);

  const pppoeMonthlySummary = useMemo(() => {
    const totalBilled = monthlyInvoices.reduce((acc, i) => acc + i.amount, 0);
    const paidInvoices = monthlyInvoices.filter((i) => i.status === 'lunas');
    const unpaidInvoices = monthlyInvoices.filter((i) => i.status !== 'lunas');
    const totalPaid = paidInvoices.reduce((acc, i) => acc + i.amount, 0);
    const totalUnpaid = unpaidInvoices.reduce((acc, i) => acc + i.amount, 0);
    return {
      countAll: monthlyInvoices.length,
      countPaid: paidInvoices.length,
      countUnpaid: unpaidInvoices.length,
      totalBilled,
      totalPaid,
      totalUnpaid,
    };
  }, [monthlyInvoices]);

  const openAddPppModal = () => {
    setEditingInvoiceRecord(null);
    setPppUsername('');
    setPppCustomerName('');
    setPppPackage('Home 20 Mbps');
    setPppAmount(150000);
    setPppDueDate(`${selectedMonth}-20`);
    setPppStatus('belum_bayar');
    setShowPppModal(true);
  };

  const openEditPppModal = (inv: PppoeBillingRecord) => {
    setEditingInvoiceRecord(inv);
    setPppUsername(inv.username);
    setPppCustomerName(inv.customerName);
    setPppPackage(inv.packageName);
    setPppAmount(inv.amount);
    setPppDueDate(inv.dueDate);
    setPppStatus(inv.status);
    setShowPppModal(true);
  };

  const handleAddPppInvoice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pppUsername.trim()) return;
    if (editingInvoiceRecord) {
      onUpdateLedger({
        ...ledger,
        pppoeInvoices: ledger.pppoeInvoices.map((inv) =>
          inv.id === editingInvoiceRecord.id
            ? {
                ...inv,
                username: pppUsername.trim(),
                customerName: pppCustomerName.trim() || pppUsername.trim(),
                packageName: pppPackage.trim() || 'PPPoE',
                amount: Math.max(0, Number(pppAmount) || 0),
                dueDate: pppDueDate || `${inv.month}-20`,
                status: pppStatus,
                paidAt: pppStatus === 'lunas' ? inv.paidAt || today : undefined,
                paymentMethod: pppStatus === 'lunas' ? inv.paymentMethod || 'Tunai' : undefined,
              }
            : inv
        ),
      });
    } else {
      const rec: PppoeBillingRecord = {
        id: `ppp-${Date.now()}`,
        month: selectedMonth,
        username: pppUsername.trim(),
        customerName: pppCustomerName.trim() || pppUsername.trim(),
        packageName: pppPackage.trim() || 'PPPoE',
        amount: Math.max(0, Number(pppAmount) || 0),
        dueDate: pppDueDate || `${selectedMonth}-20`,
        status: pppStatus,
        paidAt: pppStatus === 'lunas' ? today : undefined,
        paymentMethod: pppStatus === 'lunas' ? 'Tunai' : undefined,
      };
      onUpdateLedger({
        ...ledger,
        pppoeInvoices: [rec, ...ledger.pppoeInvoices],
      });
    }
    setEditingInvoiceRecord(null);
    setPppUsername('');
    setPppCustomerName('');
    setShowPppModal(false);
  };

  const handleSetInvoiceStatus = (
    id: string,
    status: PppoePaymentStatus,
    method: 'Tunai' | 'Transfer' | 'QRIS' = 'Tunai'
  ) => {
    onUpdateLedger({
      ...ledger,
      pppoeInvoices: ledger.pppoeInvoices.map((inv) =>
        inv.id === id
          ? {
              ...inv,
              status,
              paidAt: status === 'lunas' ? today : undefined,
              paymentMethod: status === 'lunas' ? method : undefined,
            }
          : inv
      ),
    });
  };

  const handleDeleteInvoice = (id: string) => {
    onUpdateLedger({
      ...ledger,
      pppoeInvoices: ledger.pppoeInvoices.filter((inv) => inv.id !== id),
    });
  };

  const handleSyncPppoeFromRouter = async () => {
    if (!routerStatus.connected) return;
    setSyncingPppoe(true);
    setSyncMessage(null);
    try {
      const res = await fetch('/api/mikrotik/pppoe', { headers: authHeaders });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membaca secret PPPoE.');

      const secrets: MikrotikPppSecret[] = data.secrets || [];
      const existingKeys = new Set(
        ledger.pppoeInvoices
          .filter((i) => i.month === selectedMonth)
          .map((i) => i.username)
      );

      const newRecords: PppoeBillingRecord[] = [];
      for (const s of secrets) {
        if (!s.name || existingKeys.has(s.name)) continue;
        const isIsolir =
          s.disabled === 'true' ||
          s.disabled === 'yes' ||
          (s.profile || '').toLowerCase().includes('isolir');
        newRecords.push({
          id: `ppp-${Date.now()}-${s.name}`,
          month: selectedMonth,
          username: s.name,
          customerName: s.comment?.replace(/\[prev-profile:[^\]]*\]/g, '').trim() || s.name,
          packageName: s.profile || 'default',
          amount: 150000,
          dueDate: `${selectedMonth}-20`,
          status: isIsolir ? 'terisolir' : 'belum_bayar',
        });
      }

      if (newRecords.length > 0) {
        onUpdateLedger({
          ...ledger,
          pppoeInvoices: [...newRecords, ...ledger.pppoeInvoices],
        });
        setSyncMessage(
          `Berhasil mengimpor ${newRecords.length} tagihan PPPoE baru untuk bulan ${selectedMonth}.`
        );
      } else {
        setSyncMessage(`Semua secret PPPoE sudah terdaftar di tagihan bulan ${selectedMonth}.`);
      }
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Gagal sinkronisasi PPPoE.');
    } finally {
      setSyncingPppoe(false);
    }
  };

  // --- 3. Pendapatan Bulanan & Tahunan (Gabungan Voucher + PPPoE) ---
  const monthlyBreakdownForYear = useMemo(() => {
    return MONTH_NAMES.map((monthName, idx) => {
      const mm = String(idx + 1).padStart(2, '0');
      const ym = `${selectedYear}-${mm}`;

      const sales = ledger.voucherSales.filter((s) => s.date.startsWith(ym));
      const voucherQty = sales.reduce((acc, s) => acc + s.quantity, 0);
      const voucherRevenue = sales.reduce((acc, s) => acc + s.totalAmount, 0);

      const paidPpp = ledger.pppoeInvoices.filter(
        (i) => i.month === ym && i.status === 'lunas'
      );
      const pppoePaidCount = paidPpp.length;
      const pppoeRevenue = paidPpp.reduce((acc, i) => acc + i.amount, 0);

      return {
        monthIndex: idx,
        ym,
        monthName,
        shortName: SHORT_MONTHS[idx],
        voucherQty,
        voucherRevenue,
        pppoePaidCount,
        pppoeRevenue,
        totalRevenue: voucherRevenue + pppoeRevenue,
      };
    });
  }, [ledger.voucherSales, ledger.pppoeInvoices, selectedYear]);

  const annualTotals = useMemo(() => {
    const voucherYear = monthlyBreakdownForYear.reduce((acc, m) => acc + m.voucherRevenue, 0);
    const pppoeYear = monthlyBreakdownForYear.reduce((acc, m) => acc + m.pppoeRevenue, 0);
    const totalYear = voucherYear + pppoeYear;
    const activeMonths = monthlyBreakdownForYear.filter((m) => m.totalRevenue > 0).length || 1;
    return {
      voucherYear,
      pppoeYear,
      totalYear,
      monthlyAvg: Math.round(totalYear / activeMonths),
    };
  }, [monthlyBreakdownForYear]);

  const maxMonthlyBar = useMemo(() => {
    return Math.max(1, ...monthlyBreakdownForYear.map((m) => m.totalRevenue));
  }, [monthlyBreakdownForYear]);

  const multiYearSummary = useMemo(() => {
    const yearsSet = new Set<number>([currentYear]);
    ledger.voucherSales.forEach((s) => {
      const y = Number(s.date.slice(0, 4));
      if (!Number.isNaN(y) && y > 2000) yearsSet.add(y);
    });
    ledger.pppoeInvoices.forEach((i) => {
      const y = Number(i.month.slice(0, 4));
      if (!Number.isNaN(y) && y > 2000) yearsSet.add(y);
    });

    return Array.from(yearsSet)
      .sort((a, b) => b - a)
      .map((year) => {
        const yPrefix = `${year}-`;
        const vRev = ledger.voucherSales
          .filter((s) => s.date.startsWith(yPrefix))
          .reduce((acc, s) => acc + s.totalAmount, 0);
        const pRev = ledger.pppoeInvoices
          .filter((i) => i.month.startsWith(yPrefix) && i.status === 'lunas')
          .reduce((acc, i) => acc + i.amount, 0);
        return {
          year,
          voucherRevenue: vRev,
          pppoeRevenue: pRev,
          totalRevenue: vRev + pRev,
        };
      });
  }, [ledger.voucherSales, ledger.pppoeInvoices, currentYear]);

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as FinancialLedgerData;
        if (parsed && Array.isArray(parsed.voucherSales) && Array.isArray(parsed.pppoeInvoices)) {
          onUpdateLedger(parsed);
        }
      } catch {
        // Abaikan jika file tidak valid
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      {/* Sub-Navigasi Laporan Full Warna + Backup */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              {
                id: 'voucher_harian',
                label: 'Penjualan Voucher Harian',
                colorClass: 'bg-gradient-to-r from-emerald-600 to-green-600 text-white',
              },
              {
                id: 'pppoe_bulanan',
                label: 'Pendapatan Bulanan PPPoE',
                colorClass: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white',
              },
              {
                id: 'ringkasan_tahunan',
                label: 'Pendapatan Bulanan & Tahunan',
                colorClass: 'bg-gradient-to-r from-purple-600 to-fuchsia-600 text-white',
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setReportTab(tab.id)}
              className={`min-h-[38px] whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${
                tab.colorClass
              } ${
                reportTab === tab.id
                  ? 'ring-2 ring-zinc-950 shadow-sm brightness-105 dark:ring-white'
                  : 'opacity-80 hover:opacity-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportLedgerJSON(ledger)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Backup JSON</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json"
            onChange={handleImportBackup}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-500"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Pulihkan</span>
          </button>
        </div>
      </div>

      {/* TAB 1: PENJUALAN VOUCHER HARIAN */}
      {reportTab === 'voucher_harian' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-zinc-400" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="min-h-[38px] rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-zinc-800">
                {(
                  [
                    { id: 'hari', label: 'Tanggal Ini' },
                    { id: 'bulan', label: 'Bulan Ini' },
                    { id: 'semua', label: 'Semua' },
                  ] as const
                ).map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setVoucherScope(sc.id)}
                    className={`min-h-[32px] rounded-md px-2.5 py-1 text-xs font-medium ${
                      voucherScope === sc.id
                        ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => exportVoucherSalesCSV(filteredVoucherSales)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Ekspor CSV</span>
              </button>
              <button
                type="button"
                onClick={openAddSaleModal}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-zinc-950 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-green-700 dark:hover:bg-green-600"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Catat Penjualan</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-gradient-to-br from-amber-600 to-orange-700 p-5 text-white shadow-sm">
              <p className="text-xs font-medium text-amber-100">
                Total Voucher Terjual
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {voucherSummary.totalQty} voucher
              </p>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-emerald-600 to-green-700 p-5 text-white shadow-sm">
              <p className="text-xs font-medium text-emerald-100">
                Total Pendapatan Voucher
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {formatRupiah(voucherSummary.totalRp)}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {filteredVoucherSales.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Belum ada transaksi voucher pada periode ini
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Generate voucher dari menu Voucher atau klik Catat Penjualan untuk merekam pemasukan harian.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                      <th className="px-4 py-3">Tanggal</th>
                      <th className="px-4 py-3">Profil Voucher</th>
                      <th className="px-4 py-3">Reseller / Catatan</th>
                      <th className="px-4 py-3 text-right">Qty</th>
                      <th className="px-4 py-3 text-right">Harga Satuan</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {filteredVoucherSales.map((s) => (
                      <tr key={s.id} className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40">
                        <td className="px-4 py-3 font-mono text-zinc-700 tabular-nums dark:text-zinc-300">
                          {s.date}
                        </td>
                        <td className="px-4 py-3 font-semibold text-zinc-900 dark:text-zinc-100">
                          {s.profile}
                        </td>
                        <td className="px-4 py-3 text-zinc-500 dark:text-zinc-400">
                          {s.batchNote || (s.source === 'mikrotik' ? 'Generate MikroTik' : '-')}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-200">
                          {s.quantity}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {formatRupiah(s.unitPrice)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-green-700 dark:text-green-400">
                          {formatRupiah(s.totalAmount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditSaleModal(s)}
                              aria-label="Edit catatan penjualan"
                              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-green-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteVoucherSale(s.id)}
                              aria-label="Hapus catatan penjualan"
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

      {/* TAB 2: PENDAPATAN BULANAN PPPOE */}
      {reportTab === 'pppoe_bulanan' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Periode Bulan:
              </label>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="min-h-[38px] rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 font-mono text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {routerStatus.connected && (
                <button
                  type="button"
                  onClick={handleSyncPppoeFromRouter}
                  disabled={syncingPppoe}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-green-600/30 bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-100 dark:border-green-500/30 dark:bg-green-950/60 dark:text-green-300"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingPppoe ? 'animate-spin' : ''}`} />
                  <span>Impor Secret MikroTik</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => exportPppoeBillingCSV(monthlyInvoices, selectedMonth)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Ekspor CSV</span>
              </button>
              <button
                type="button"
                onClick={openAddPppModal}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-zinc-950 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-green-700 dark:hover:bg-green-600"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Tagihan</span>
              </button>
            </div>
          </div>

          {syncMessage && (
            <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-xs font-medium text-green-900 dark:border-green-800 dark:bg-green-950/40 dark:text-green-200">
              {syncMessage}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-sm">
              <p className="text-xs font-medium text-blue-100">
                Potensi Tagihan ({pppoeMonthlySummary.countAll} Pelanggan)
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {formatRupiah(pppoeMonthlySummary.totalBilled)}
              </p>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-emerald-600 to-green-700 p-5 text-white shadow-sm">
              <p className="text-xs font-medium text-emerald-100">
                Pendapatan Masuk ({pppoeMonthlySummary.countPaid} Lunas)
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {formatRupiah(pppoeMonthlySummary.totalPaid)}
              </p>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-amber-600 to-orange-700 p-5 text-white shadow-sm">
              <p className="text-xs font-medium text-amber-100">
                Tunggakan ({pppoeMonthlySummary.countUnpaid} Belum Lunas)
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {formatRupiah(pppoeMonthlySummary.totalUnpaid)}
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
            {monthlyInvoices.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Belum ada tagihan PPPoE untuk bulan {selectedMonth}
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Tambahkan tagihan secara manual atau impor daftar secret PPPoE langsung dari router MikroTik.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                      <th className="px-4 py-3">Pelanggan / Username</th>
                      <th className="px-4 py-3">Paket</th>
                      <th className="px-4 py-3 text-right">Tagihan</th>
                      <th className="px-4 py-3">Jatuh Tempo</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {monthlyInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {inv.customerName}
                          </p>
                          <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                            {inv.username}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-zinc-700 dark:text-zinc-300">
                          {inv.packageName}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatRupiah(inv.amount)}
                        </td>
                        <td className="px-4 py-3 font-mono text-zinc-500 tabular-nums dark:text-zinc-400">
                          {inv.dueDate}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`font-semibold ${
                              inv.status === 'lunas'
                                ? 'text-green-700 dark:text-green-400'
                                : inv.status === 'terisolir'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {inv.status === 'lunas'
                              ? `Lunas (${inv.paymentMethod || 'Tunai'})`
                              : inv.status === 'terisolir'
                              ? 'Terisolir'
                              : 'Belum Bayar'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {inv.status !== 'lunas' ? (
                              <button
                                type="button"
                                onClick={() => handleSetInvoiceStatus(inv.id, 'lunas', 'Tunai')}
                                className="inline-flex items-center gap-1 rounded-lg border border-green-600/30 bg-green-50 px-2.5 py-1 text-[11px] font-semibold text-green-700 hover:bg-green-100 dark:border-green-500/30 dark:bg-green-950/60 dark:text-green-300"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Tandai Lunas</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSetInvoiceStatus(inv.id, 'belum_bayar')}
                                className="rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
                              >
                                Batal Lunas
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditPppModal(inv)}
                              aria-label="Edit tagihan"
                              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-green-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteInvoice(inv.id)}
                              aria-label="Hapus tagihan"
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

      {/* TAB 3: PENDAPATAN BULANAN & TAHUNAN GABUNGAN */}
      {reportTab === 'ringkasan_tahunan' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-green-600" />
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Rekap Pendapatan Bulanan & Tahunan
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Pilih Tahun:
              </label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="min-h-[38px] rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 font-mono text-xs font-semibold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                {Array.from(
                  new Set([currentYear - 1, currentYear, currentYear + 1, ...multiYearSummary.map((y) => y.year)])
                )
                  .sort((a, b) => b - a)
                  .map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {/* 4 Kartu Ringkasan Tahunan Full Warna */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl bg-gradient-to-br from-purple-600 to-fuchsia-700 p-5 text-white shadow-sm">
              <p className="text-xs font-medium text-purple-100">
                Total Pendapatan {selectedYear}
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {formatRupiah(annualTotals.totalYear)}
              </p>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-emerald-600 to-green-700 p-5 text-white shadow-sm">
              <p className="text-xs font-medium text-emerald-100">
                Dari Voucher Hotspot
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {formatRupiah(annualTotals.voucherYear)}
              </p>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-sm">
              <p className="text-xs font-medium text-blue-100">
                Dari Langganan PPPoE
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {formatRupiah(annualTotals.pppoeYear)}
              </p>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-amber-600 to-orange-700 p-5 text-white shadow-sm">
              <p className="text-xs font-medium text-amber-100">
                Rata-Rata Bulan Aktif
              </p>
              <p className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {formatRupiah(annualTotals.monthlyAvg)}
              </p>
            </div>
          </div>

          {/* Grafik Batang Pendapatan Bulanan (Jan-Des) */}
          <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Grafik Pendapatan Bulanan {selectedYear}
              </h4>
              <div className="flex items-center gap-4 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-green-600" /> Voucher Hotspot
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-zinc-950 dark:bg-zinc-300" /> PPPoE Bulanan
                </span>
              </div>
            </div>

            <div className="mt-4 grid h-48 grid-cols-12 items-end gap-2">
              {monthlyBreakdownForYear.map((m) => {
                const vPct = Math.round((m.voucherRevenue / maxMonthlyBar) * 100);
                const pPct = Math.round((m.pppoeRevenue / maxMonthlyBar) * 100);
                return (
                  <div
                    key={m.ym}
                    className="flex h-full flex-col items-center justify-end gap-1"
                    title={`${m.monthName}: ${formatRupiah(m.totalRevenue)}`}
                  >
                    <div className="flex h-36 w-full max-w-[32px] flex-col justify-end overflow-hidden rounded-t-md bg-zinc-100 dark:bg-zinc-800">
                      {pPct > 0 && (
                        <div
                          className="w-full bg-zinc-950 dark:bg-zinc-300 transition-all"
                          style={{ height: `${pPct}%` }}
                        />
                      )}
                      {vPct > 0 && (
                        <div
                          className="w-full bg-green-600 transition-all"
                          style={{ height: `${vPct}%` }}
                        />
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                      {m.shortName}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Tabel Rincian Bulanan & Rekap Tahunan */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white lg:col-span-8 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Rincian Pendapatan Per Bulan ({selectedYear})
                </h4>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50/70 font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-300">
                      <th className="px-4 py-2.5">Bulan</th>
                      <th className="px-4 py-2.5 text-right">Voucher (Qty)</th>
                      <th className="px-4 py-2.5 text-right">Pendapatan Voucher</th>
                      <th className="px-4 py-2.5 text-right">PPPoE Lunas</th>
                      <th className="px-4 py-2.5 text-right">Pendapatan PPPoE</th>
                      <th className="px-4 py-2.5 text-right">Total Bulan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {monthlyBreakdownForYear.map((m) => (
                      <tr key={m.ym}>
                        <td className="px-4 py-2.5 font-medium text-zinc-900 dark:text-zinc-100">
                          {m.monthName}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {m.voucherQty}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-green-700 dark:text-green-400">
                          {formatRupiah(m.voucherRevenue)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {m.pppoePaidCount}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-green-700 dark:text-green-400">
                          {formatRupiah(m.pppoeRevenue)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatRupiah(m.totalRevenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white lg:col-span-4 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="border-b border-zinc-100 px-4 py-3 dark:border-zinc-800">
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Perbandingan Tahunan
                </h4>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {multiYearSummary.map((row) => (
                  <div key={row.year} className="space-y-1 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-sm font-bold text-zinc-900 dark:text-zinc-100">
                        Tahun {row.year}
                      </span>
                      <span className="font-mono text-sm font-bold text-zinc-900 tabular-nums dark:text-zinc-100">
                        {formatRupiah(row.totalRevenue)}
                      </span>
                    </div>
                    <div className="flex justify-between text-zinc-500 dark:text-zinc-400">
                      <span>Voucher: {formatRupiah(row.voucherRevenue)}</span>
                      <span>PPPoE: {formatRupiah(row.pppoeRevenue)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Catat Penjualan Voucher Manual */}
      {showSaleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleAddVoucherSale}
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {editingSaleRecord ? 'Edit Penjualan Voucher Harian' : 'Catat Penjualan Voucher Harian'}
              </h3>
              <button
                type="button"
                onClick={() => setShowSaleModal(false)}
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
                    value={saleDate}
                    onChange={(e) => setSaleDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Profil / Paket
                  </label>
                  <input
                    type="text"
                    required
                    value={saleProfile}
                    onChange={(e) => setSaleProfile(e.target.value)}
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
                    type="number"
                    min={1}
                    required
                    value={saleQty}
                    onChange={(e) => setSaleQty(Number(e.target.value) || 1)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Harga Satuan (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={salePrice}
                    onChange={(e) => setSalePrice(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Reseller / Keterangan
                </label>
                <input
                  type="text"
                  value={saleNote}
                  onChange={(e) => setSaleNote(e.target.value)}
                  placeholder="Setoran Konter Maju"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <p className="font-mono text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Total: {formatRupiah(saleQty * salePrice)}
              </p>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSaleModal(false)}
                className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-green-700"
              >
                {editingSaleRecord ? 'Perbarui Penjualan' : 'Simpan Penjualan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Tambah / Edit Tagihan PPPoE */}
      {showPppModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleAddPppInvoice}
            className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                {editingInvoiceRecord
                  ? `Edit Tagihan PPPoE (${editingInvoiceRecord.month})`
                  : `Tambah Tagihan PPPoE (${selectedMonth})`}
              </h3>
              <button
                type="button"
                onClick={() => setShowPppModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Username PPPoE
                  </label>
                  <input
                    type="text"
                    required
                    value={pppUsername}
                    onChange={(e) => setPppUsername(e.target.value)}
                    placeholder="budi-pppoe"
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Nama Pelanggan
                  </label>
                  <input
                    type="text"
                    value={pppCustomerName}
                    onChange={(e) => setPppCustomerName(e.target.value)}
                    placeholder="Budi Santoso"
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Paket Layanan
                  </label>
                  <input
                    type="text"
                    value={pppPackage}
                    onChange={(e) => setPppPackage(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Nominal Tagihan (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={pppAmount}
                    onChange={(e) => setPppAmount(Number(e.target.value) || 0)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Jatuh Tempo
                  </label>
                  <input
                    type="date"
                    value={pppDueDate}
                    onChange={(e) => setPppDueDate(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Status Awal
                  </label>
                  <select
                    value={pppStatus}
                    onChange={(e) => setPppStatus(e.target.value as PppoePaymentStatus)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  >
                    <option value="belum_bayar">Belum Bayar</option>
                    <option value="lunas">Lunas</option>
                    <option value="terisolir">Terisolir</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPppModal(false)}
                className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-semibold text-zinc-700 dark:border-zinc-700 dark:text-zinc-200"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-green-700"
              >
                {editingInvoiceRecord ? 'Perbarui Tagihan' : 'Simpan Tagihan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
