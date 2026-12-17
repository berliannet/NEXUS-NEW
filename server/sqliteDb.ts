import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';
import path from 'path';

export interface SqlVoucherSaleRecord {
  id: string;
  date: string;
  profile: string;
  batchNote: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  source: 'mikrotik' | 'manual';
  createdAt: string;
}

export interface SqlPppoeBillingRecord {
  id: string;
  month: string;
  username: string;
  customerName: string;
  packageName: string;
  amount: number;
  dueDate: string;
  status: 'lunas' | 'belum_bayar' | 'terisolir';
  paidAt?: string;
  paymentMethod?: 'Tunai' | 'Transfer' | 'QRIS';
  notes?: string;
}

export interface SqlRouterPreset {
  id: string;
  label: string;
  host: string;
  port: number;
  protocol: 'api' | 'api-ssl' | 'rest-https' | 'rest-http';
  username: string;
  notes?: string;
  updatedAt: string;
}

export interface SqlHotspotProfile {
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
  updatedAt: string;
}

export interface SqlHotspotVoucher {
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
  createdAt: string;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.resolve(DATA_DIR, 'berlian_nexus.db');
const LEGACY_LEDGER_FILE = path.resolve(DATA_DIR, 'ledger.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
  CREATE TABLE IF NOT EXISTS voucher_sales (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    profile TEXT NOT NULL,
    batch_note TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL DEFAULT 0,
    unit_price INTEGER NOT NULL DEFAULT 0,
    total_amount INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pppoe_invoices (
    id TEXT PRIMARY KEY,
    month TEXT NOT NULL,
    username TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    package_name TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 0,
    due_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'belum_bayar',
    paid_at TEXT,
    payment_method TEXT,
    notes TEXT
  );

  CREATE TABLE IF NOT EXISTS router_presets (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 8728,
    protocol TEXT NOT NULL DEFAULT 'api',
    username TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS hotspot_profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    rate_limit TEXT NOT NULL DEFAULT '',
    shared_users TEXT NOT NULL DEFAULT '1',
    session_timeout TEXT NOT NULL DEFAULT '',
    validity TEXT NOT NULL DEFAULT '',
    price INTEGER NOT NULL DEFAULT 0,
    expired_mode TEXT NOT NULL DEFAULT '',
    lock_user TEXT NOT NULL DEFAULT '',
    on_login TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'mikhmon',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS hotspot_vouchers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL DEFAULT '',
    profile TEXT NOT NULL DEFAULT 'default',
    limit_uptime TEXT NOT NULL DEFAULT '',
    limit_bytes_total TEXT NOT NULL DEFAULT '',
    uptime TEXT NOT NULL DEFAULT '0s',
    comment TEXT NOT NULL DEFAULT '',
    disabled TEXT NOT NULL DEFAULT 'false',
    source TEXT NOT NULL DEFAULT 'mikhmon',
    created_at TEXT NOT NULL
  );
`);

function migrateLegacyLedgerIfEmpty() {
  const saleCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM voucher_sales')
    .get() as { cnt: number };
  const invCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM pppoe_invoices')
    .get() as { cnt: number };

  if (saleCountRow.cnt > 0 || invCountRow.cnt > 0) return;
  if (!fs.existsSync(LEGACY_LEDGER_FILE)) return;

  try {
    const raw = fs.readFileSync(LEGACY_LEDGER_FILE, 'utf8');
    const parsed = JSON.parse(raw) as {
      voucherSales?: SqlVoucherSaleRecord[];
      pppoeInvoices?: SqlPppoeBillingRecord[];
    };
    replaceLedgerInSqlite(
      Array.isArray(parsed.voucherSales) ? parsed.voucherSales : [],
      Array.isArray(parsed.pppoeInvoices) ? parsed.pppoeInvoices : []
    );
  } catch {
    // Abaikan jika file lama tidak valid
  }
}

migrateLegacyLedgerIfEmpty();

export function readLedgerFromSqlite(): {
  voucherSales: SqlVoucherSaleRecord[];
  pppoeInvoices: SqlPppoeBillingRecord[];
} {
  const saleRows = db
    .prepare(
      `SELECT id, date, profile, batch_note, quantity, unit_price, total_amount, source, created_at
       FROM voucher_sales
       ORDER BY date DESC, created_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const invRows = db
    .prepare(
      `SELECT id, month, username, customer_name, package_name, amount, due_date, status, paid_at, payment_method, notes
       FROM pppoe_invoices
       ORDER BY month DESC, username ASC`
    )
    .all() as Array<Record<string, unknown>>;

  return {
    voucherSales: saleRows.map((r) => ({
      id: String(r.id),
      date: String(r.date),
      profile: String(r.profile),
      batchNote: String(r.batch_note ?? ''),
      quantity: Number(r.quantity) || 0,
      unitPrice: Number(r.unit_price) || 0,
      totalAmount: Number(r.total_amount) || 0,
      source: r.source === 'mikrotik' ? 'mikrotik' : 'manual',
      createdAt: String(r.created_at),
    })),
    pppoeInvoices: invRows.map((r) => ({
      id: String(r.id),
      month: String(r.month),
      username: String(r.username),
      customerName: String(r.customer_name),
      packageName: String(r.package_name),
      amount: Number(r.amount) || 0,
      dueDate: String(r.due_date),
      status:
        r.status === 'lunas' || r.status === 'terisolir' ? r.status : 'belum_bayar',
      paidAt: r.paid_at ? String(r.paid_at) : undefined,
      paymentMethod:
        r.payment_method === 'Transfer' ||
        r.payment_method === 'QRIS' ||
        r.payment_method === 'Tunai'
          ? r.payment_method
          : undefined,
      notes: r.notes ? String(r.notes) : undefined,
    })),
  };
}

export function replaceLedgerInSqlite(
  voucherSales: SqlVoucherSaleRecord[],
  pppoeInvoices: SqlPppoeBillingRecord[]
) {
  const insertSale = db.prepare(`
    INSERT INTO voucher_sales (id, date, profile, batch_note, quantity, unit_price, total_amount, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertInv = db.prepare(`
    INSERT INTO pppoe_invoices (id, month, username, customer_name, package_name, amount, due_date, status, paid_at, payment_method, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec('DELETE FROM voucher_sales;');
    db.exec('DELETE FROM pppoe_invoices;');

    for (const s of voucherSales) {
      insertSale.run(
        s.id,
        s.date,
        s.profile,
        s.batchNote,
        s.quantity,
        s.unitPrice,
        s.totalAmount,
        s.source,
        s.createdAt
      );
    }

    for (const inv of pppoeInvoices) {
      insertInv.run(
        inv.id,
        inv.month,
        inv.username,
        inv.customerName,
        inv.packageName,
        inv.amount,
        inv.dueDate,
        inv.status,
        inv.paidAt ?? null,
        inv.paymentMethod ?? null,
        inv.notes ?? null
      );
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function upsertVoucherSale(s: SqlVoucherSaleRecord) {
  db.prepare(`
    INSERT INTO voucher_sales (id, date, profile, batch_note, quantity, unit_price, total_amount, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      date = excluded.date,
      profile = excluded.profile,
      batch_note = excluded.batch_note,
      quantity = excluded.quantity,
      unit_price = excluded.unit_price,
      total_amount = excluded.total_amount,
      source = excluded.source
  `).run(
    s.id,
    s.date,
    s.profile,
    s.batchNote,
    s.quantity,
    s.unitPrice,
    s.totalAmount,
    s.source,
    s.createdAt
  );
}

export function deleteVoucherSaleById(id: string): boolean {
  const info = db.prepare('DELETE FROM voucher_sales WHERE id = ?').run(id);
  return info.changes > 0;
}

export function upsertPppoeInvoice(inv: SqlPppoeBillingRecord) {
  db.prepare(`
    INSERT INTO pppoe_invoices (id, month, username, customer_name, package_name, amount, due_date, status, paid_at, payment_method, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      month = excluded.month,
      username = excluded.username,
      customer_name = excluded.customer_name,
      package_name = excluded.package_name,
      amount = excluded.amount,
      due_date = excluded.due_date,
      status = excluded.status,
      paid_at = excluded.paid_at,
      payment_method = excluded.payment_method,
      notes = excluded.notes
  `).run(
    inv.id,
    inv.month,
    inv.username,
    inv.customerName,
    inv.packageName,
    inv.amount,
    inv.dueDate,
    inv.status,
    inv.paidAt ?? null,
    inv.paymentMethod ?? null,
    inv.notes ?? null
  );
}

export function deletePppoeInvoiceById(id: string): boolean {
  const info = db.prepare('DELETE FROM pppoe_invoices WHERE id = ?').run(id);
  return info.changes > 0;
}

export function listRouterPresets(): SqlRouterPreset[] {
  const rows = db
    .prepare(
      `SELECT id, label, host, port, protocol, username, notes, updated_at
       FROM router_presets
       ORDER BY updated_at DESC`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    label: String(r.label),
    host: String(r.host),
    port: Number(r.port) || 8728,
    protocol:
      r.protocol === 'api-ssl' || r.protocol === 'rest-https' || r.protocol === 'rest-http'
        ? r.protocol
        : 'api',
    username: String(r.username),
    notes: r.notes ? String(r.notes) : '',
    updatedAt: String(r.updated_at),
  }));
}

export function upsertRouterPreset(preset: SqlRouterPreset) {
  db.prepare(`
    INSERT INTO router_presets (id, label, host, port, protocol, username, notes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      label = excluded.label,
      host = excluded.host,
      port = excluded.port,
      protocol = excluded.protocol,
      username = excluded.username,
      notes = excluded.notes,
      updated_at = excluded.updated_at
  `).run(
    preset.id,
    preset.label,
    preset.host,
    preset.port,
    preset.protocol,
    preset.username,
    preset.notes ?? '',
    preset.updatedAt
  );
}

export function deleteRouterPresetById(id: string): boolean {
  const info = db.prepare('DELETE FROM router_presets WHERE id = ?').run(id);
  return info.changes > 0;
}

export function readMigratedHotspotFromSqlite(): {
  profiles: SqlHotspotProfile[];
  vouchers: SqlHotspotVoucher[];
} {
  const profRows = db
    .prepare(
      `SELECT id, name, rate_limit, shared_users, session_timeout, validity, price, expired_mode, lock_user, on_login, source, updated_at
       FROM hotspot_profiles
       ORDER BY name ASC`
    )
    .all() as Array<Record<string, unknown>>;

  const voucherRows = db
    .prepare(
      `SELECT id, name, password, profile, limit_uptime, limit_bytes_total, uptime, comment, disabled, source, created_at
       FROM hotspot_vouchers
       ORDER BY created_at DESC, name ASC`
    )
    .all() as Array<Record<string, unknown>>;

  return {
    profiles: profRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      rateLimit: String(r.rate_limit ?? ''),
      sharedUsers: String(r.shared_users ?? '1'),
      sessionTimeout: String(r.session_timeout ?? ''),
      validity: String(r.validity ?? ''),
      price: Number(r.price) || 0,
      expiredMode: String(r.expired_mode ?? ''),
      lockUser: String(r.lock_user ?? ''),
      onLogin: String(r.on_login ?? ''),
      source:
        r.source === 'mikrotik' || r.source === 'manual' ? r.source : 'mikhmon',
      updatedAt: String(r.updated_at),
    })),
    vouchers: voucherRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      password: String(r.password ?? ''),
      profile: String(r.profile ?? 'default'),
      limitUptime: String(r.limit_uptime ?? ''),
      limitBytesTotal: String(r.limit_bytes_total ?? ''),
      uptime: String(r.uptime ?? '0s'),
      comment: String(r.comment ?? ''),
      disabled: String(r.disabled ?? 'false'),
      source:
        r.source === 'mikrotik' || r.source === 'manual' ? r.source : 'mikhmon',
      createdAt: String(r.created_at),
    })),
  };
}

export function importMigratedHotspotToSqlite(
  profiles: SqlHotspotProfile[],
  vouchers: SqlHotspotVoucher[],
  replaceExisting = false
) {
  const upsertProfile = db.prepare(`
    INSERT INTO hotspot_profiles (
      id, name, rate_limit, shared_users, session_timeout, validity, price, expired_mode, lock_user, on_login, source, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      rate_limit = excluded.rate_limit,
      shared_users = excluded.shared_users,
      session_timeout = excluded.session_timeout,
      validity = excluded.validity,
      price = excluded.price,
      expired_mode = excluded.expired_mode,
      lock_user = excluded.lock_user,
      on_login = excluded.on_login,
      source = excluded.source,
      updated_at = excluded.updated_at
  `);

  const upsertVoucher = db.prepare(`
    INSERT INTO hotspot_vouchers (
      id, name, password, profile, limit_uptime, limit_bytes_total, uptime, comment, disabled, source, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      password = excluded.password,
      profile = excluded.profile,
      limit_uptime = excluded.limit_uptime,
      limit_bytes_total = excluded.limit_bytes_total,
      uptime = excluded.uptime,
      comment = excluded.comment,
      disabled = excluded.disabled,
      source = excluded.source
  `);

  db.exec('BEGIN IMMEDIATE;');
  try {
    if (replaceExisting) {
      db.exec('DELETE FROM hotspot_profiles;');
      db.exec('DELETE FROM hotspot_vouchers;');
    }

    for (const p of profiles) {
      upsertProfile.run(
        p.id,
        p.name,
        p.rateLimit,
        p.sharedUsers,
        p.sessionTimeout,
        p.validity,
        p.price,
        p.expiredMode,
        p.lockUser,
        p.onLogin,
        p.source,
        p.updatedAt
      );
    }

    for (const v of vouchers) {
      upsertVoucher.run(
        v.id,
        v.name,
        v.password,
        v.profile,
        v.limitUptime,
        v.limitBytesTotal,
        v.uptime,
        v.comment,
        v.disabled,
        v.source,
        v.createdAt
      );
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function deleteMigratedHotspotProfileById(idOrName: string): boolean {
  const info = db
    .prepare('DELETE FROM hotspot_profiles WHERE id = ? OR name = ?')
    .run(idOrName, idOrName);
  return info.changes > 0;
}

export function deleteMigratedHotspotVoucherById(idOrName: string): boolean {
  const info = db
    .prepare('DELETE FROM hotspot_vouchers WHERE id = ? OR name = ?')
    .run(idOrName, idOrName);
  return info.changes > 0;
}

