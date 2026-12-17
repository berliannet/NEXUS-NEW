export type MainTab = 'utama' | 'monitoring' | 'voucher' | 'pppoe' | 'laporan';

export type MikrotikProtocol = 'api' | 'api-ssl' | 'rest-https' | 'rest-http';

export interface RouterSystemTelemetry {
  boardName?: string;
  version?: string;
  architecture?: string;
  uptime?: string;
  cpuModel?: string;
  cpuCount?: number;
  cpuFrequencyMhz?: number;
  cpuLoad?: string;
  freeMemoryBytes?: number;
  totalMemoryBytes?: number;
  freeHddBytes?: number;
  totalHddBytes?: number;
}

export interface RouterStatusInfo extends RouterSystemTelemetry {
  connected: boolean;
  source: 'session' | 'env' | 'none';
  host?: string;
  port?: number;
  protocol?: MikrotikProtocol;
  identity?: string;
  hotspotOnlineCount?: number;
  pppoeOnlineCount?: number;
  error?: string;
}

export type VoucherCharset =
  | 'upper'
  | 'lower'
  | 'mixed'
  | 'alnum'
  | 'lower_alnum'
  | 'mixed_alnum'
  | 'digits';

export interface HotspotVoucherItem {
  username: string;
  password: string;
  profile: string;
  comment: string;
  priceLabel?: string;
  timeLimit?: string;
}

export interface MikrotikHotspotUser {
  '.id'?: string;
  id?: string;
  name: string;
  password?: string;
  profile?: string;
  'limit-uptime'?: string;
  'limit-bytes-total'?: string;
  uptime?: string;
  'bytes-in'?: string;
  'bytes-out'?: string;
  comment?: string;
  disabled?: string;
  source?: 'mikrotik' | 'mikhmon' | 'manual';
}

export interface MikrotikHotspotActive {
  '.id'?: string;
  user?: string;
  address?: string;
  'mac-address'?: string;
  uptime?: string;
  'bytes-in'?: string;
  'bytes-out'?: string;
  'packets-in'?: string;
  'packets-out'?: string;
}

export interface MikrotikHotspotProfile {
  '.id'?: string;
  id?: string;
  name: string;
  'rate-limit'?: string;
  'shared-users'?: string;
  'session-timeout'?: string;
  'keepalive-timeout'?: string;
  'on-login'?: string;
  validity?: string;
  price?: number;
  expiredMode?: string;
  lockUser?: string;
  source?: 'mikrotik' | 'mikhmon' | 'manual';
}

export interface MikrotikHotspotHost {
  '.id'?: string;
  'mac-address'?: string;
  address?: string;
  'to-address'?: string;
  server?: string;
  authorized?: string;
  bypassed?: string;
  uptime?: string;
  'bytes-in'?: string;
  'bytes-out'?: string;
  comment?: string;
}

export interface MikrotikPppSecret {
  '.id'?: string;
  name: string;
  password?: string;
  service?: string;
  profile?: string;
  comment?: string;
  disabled?: string;
  'remote-address'?: string;
}

export interface MikrotikPppActive {
  '.id'?: string;
  name: string;
  service?: string;
  'caller-id'?: string;
  address?: string;
  uptime?: string;
}

export interface MikrotikPppProfile {
  '.id'?: string;
  name: string;
  'rate-limit'?: string;
  'local-address'?: string;
  'remote-address'?: string;
  'dns-server'?: string;
  'only-one'?: string;
}

export interface MikrotikPppServer {
  '.id'?: string;
  'service-name'?: string;
  interface?: string;
  'max-mtu'?: string;
  'max-mru'?: string;
  authentication?: string;
  'default-profile'?: string;
  'one-session-per-host'?: string;
  disabled?: string;
}

export interface MikrotikInterface {
  '.id'?: string;
  name: string;
  type?: string;
  running?: string;
  disabled?: string;
  'rx-byte'?: string;
  'tx-byte'?: string;
}

export interface TrafficSnapshot {
  timestamp: number;
  selectedInterface: string;
  interfaces: MikrotikInterface[];
  overallRxBps: number;
  overallTxBps: number;
  hotspotActiveUsers: MikrotikHotspotActive[];
  hotspotTotalBytesIn: number;
  hotspotTotalBytesOut: number;
  pppoeActiveSessions: MikrotikPppActive[];
  pppoeInterfaces: MikrotikInterface[];
  pppoeTotalRxBytes: number;
  pppoeTotalTxBytes: number;
  system?: RouterSystemTelemetry;
}

export interface TrafficPoint {
  timeLabel: string;
  overallRxMbps: number;
  overallTxMbps: number;
  hotspotRxMbps: number;
  hotspotTxMbps: number;
  pppoeRxMbps: number;
  pppoeTxMbps: number;
}

export interface VoucherSaleRecord {
  id: string;
  date: string; // YYYY-MM-DD
  profile: string;
  batchNote: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  source: 'mikrotik' | 'manual';
  createdAt: string;
}

export type PppoePaymentStatus = 'lunas' | 'belum_bayar' | 'terisolir';

export interface PppoeBillingRecord {
  id: string;
  month: string; // YYYY-MM
  username: string;
  customerName: string;
  packageName: string;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  status: PppoePaymentStatus;
  paidAt?: string;
  paymentMethod?: 'Tunai' | 'Transfer' | 'QRIS';
  notes?: string;
}

export interface FinancialLedgerData {
  voucherSales: VoucherSaleRecord[];
  pppoeInvoices: PppoeBillingRecord[];
}

export interface RouterPreset {
  id: string;
  label: string;
  host: string;
  port: number;
  protocol: MikrotikProtocol;
  username: string;
  notes?: string;
  updatedAt: string;
}

