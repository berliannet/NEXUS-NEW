import { FinancialLedgerData, PppoeBillingRecord, VoucherSaleRecord } from '../types/network';

function escapeCsv(val: string | number): string {
  const s = String(val ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export function formatBitsPerSec(bps: number): string {
  if (!bps || bps <= 0) return '0 bps';
  if (bps >= 1_000_000_000) return `${(bps / 1_000_000_000).toFixed(2)} Gbps`;
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(2)} Mbps`;
  if (bps >= 1_000) return `${(bps / 1_000).toFixed(1)} Kbps`;
  return `${Math.round(bps)} bps`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

export function exportVoucherSalesCSV(sales: VoucherSaleRecord[], filenamePrefix = 'laporan-voucher-harian') {
  const headers = [
    'Tanggal',
    'Profil Voucher',
    'Keterangan / Reseller',
    'Jumlah (Qty)',
    'Harga Satuan (Rp)',
    'Total Pendapatan (Rp)',
    'Sumber',
  ];
  const rows = sales.map((s) =>
    [
      s.date,
      s.profile,
      s.batchNote || '-',
      s.quantity,
      s.unitPrice,
      s.totalAmount,
      s.source === 'mikrotik' ? 'Generate MikroTik' : 'Catat Manual',
    ]
      .map(escapeCsv)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportPppoeBillingCSV(invoices: PppoeBillingRecord[], monthLabel: string) {
  const headers = [
    'Bulan',
    'Username PPPoE',
    'Nama Pelanggan',
    'Paket',
    'Tagihan (Rp)',
    'Jatuh Tempo',
    'Status',
    'Tanggal Bayar',
    'Metode Bayar',
  ];
  const statusMap = {
    lunas: 'Lunas',
    belum_bayar: 'Belum Bayar',
    terisolir: 'Terisolir',
  };
  const rows = invoices.map((inv) =>
    [
      inv.month,
      inv.username,
      inv.customerName,
      inv.packageName,
      inv.amount,
      inv.dueDate,
      statusMap[inv.status],
      inv.paidAt || '-',
      inv.paymentMethod || '-',
    ]
      .map(escapeCsv)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `laporan-pendapatan-pppoe-${monthLabel}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportLedgerJSON(data: FinancialLedgerData) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `backup-laporan-keuangan-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
