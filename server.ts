import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import {
  executeMikrotikBatch,
  type MikrotikConfig,
  type MikrotikProtocol,
  validatePublicRouterHost,
} from './server/mikrotikClient.ts';
import {
  deleteMigratedHotspotProfileById,
  deleteMigratedHotspotVoucherById,
  deletePppoeInvoiceById,
  deleteRouterPresetById,
  deleteVoucherSaleById,
  importMigratedHotspotToSqlite,
  listRouterPresets,
  readLedgerFromSqlite,
  readMigratedHotspotFromSqlite,
  replaceLedgerInSqlite,
  upsertPppoeInvoice,
  upsertRouterPreset,
  upsertVoucherSale,
  type SqlHotspotProfile,
  type SqlHotspotVoucher,
  type SqlPppoeBillingRecord,
  type SqlRouterPreset,
  type SqlVoucherSaleRecord,
} from './server/sqliteDb.ts';
import {
  buildMikhmonOnLoginScript,
  parseMikhmonOnLogin,
} from './src/utils/mikhmonParser.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const SESSION_TTL_MS = 4 * 60 * 60 * 1000;

interface RouterSession {
  config: MikrotikConfig;
  createdAt: number;
}

const sessions = new Map<string, RouterSession>();

function getEnvRouterConfig(): MikrotikConfig | null {
  const host = process.env.MIKROTIK_HOST?.trim();
  const username = process.env.MIKROTIK_USER?.trim();
  const password = process.env.MIKROTIK_PASS ?? '';
  if (!host || !username) return null;

  const rawProto = (process.env.MIKROTIK_PROTOCOL || 'api').trim();
  const protocol: MikrotikProtocol =
    rawProto === 'api-ssl' || rawProto === 'rest-https' || rawProto === 'rest-http'
      ? rawProto
      : 'api';
  const defaultPort =
    protocol === 'api-ssl' ? 8729 : protocol === 'rest-https' ? 443 : protocol === 'rest-http' ? 80 : 8728;
  const port = Number(process.env.MIKROTIK_PORT) || defaultPort;

  return { host, port, protocol, username, password };
}

function getSessionFromRequest(req: express.Request): {
  config: MikrotikConfig | null;
  source: 'session' | 'env' | 'none';
} {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    const sess = sessions.get(token);
    if (sess) {
      if (Date.now() - sess.createdAt > SESSION_TTL_MS) {
        sessions.delete(token);
      } else {
        return { config: sess.config, source: 'session' };
      }
    }
  }

  const envCfg = getEnvRouterConfig();
  if (envCfg) {
    return { config: envCfg, source: 'env' };
  }
  return { config: null, source: 'none' };
}

type ServerVoucherCharset =
  | 'upper'
  | 'lower'
  | 'mixed'
  | 'alnum'
  | 'lower_alnum'
  | 'mixed_alnum'
  | 'digits';

function generateVoucherString(
  length: number,
  charset: ServerVoucherCharset
): string {
  const pools: Record<ServerVoucherCharset, string> = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    mixed: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
    alnum: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
    lower_alnum: 'abcdefghijklmnopqrstuvwxyz0123456789',
    mixed_alnum: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
    digits: '0123456789',
  };
  const chars = pools[charset];
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function formatSystemTelemetry(resource: Record<string, string>) {
  return {
    boardName: resource['board-name'] || '-',
    version: resource.version || '-',
    architecture: resource['architecture-name'] || resource.platform || '-',
    uptime: resource.uptime || '-',
    cpuModel: resource.cpu || '-',
    cpuCount: Number(resource['cpu-count']) || 1,
    cpuFrequencyMhz: Number(resource['cpu-frequency']) || 0,
    cpuLoad: resource['cpu-load'] || '0',
    freeMemoryBytes: Number(resource['free-memory']) || 0,
    totalMemoryBytes: Number(resource['total-memory']) || 0,
    freeHddBytes: Number(resource['free-hdd-space']) || 0,
    totalHddBytes: Number(resource['total-hdd-space']) || 0,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Periodic expired session cleanup
  setInterval(() => {
    const now = Date.now();
    for (const [token, sess] of sessions.entries()) {
      if (now - sess.createdAt > SESSION_TTL_MS) {
        sessions.delete(token);
      }
    }
  }, 15 * 60 * 1000).unref();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Check active MikroTik router connection status
  app.get('/api/mikrotik/status', async (req, res) => {
    const { config, source } = getSessionFromRequest(req);
    if (!config) {
      res.json({ connected: false, source: 'none' });
      return;
    }

    try {
      const [identityRows, resourceRows, hotspotActiveRows, pppoeActiveRows] =
        await executeMikrotikBatch(config, [
          { cmd: '/system/identity/print' },
          { cmd: '/system/resource/print' },
          { cmd: '/ip/hotspot/active/print' },
          { cmd: '/ppp/active/print' },
        ]);
      const identity = identityRows[0]?.name || 'MikroTik';
      const resource = resourceRows[0] || {};
      res.json({
        connected: true,
        source,
        host: config.host,
        port: config.port,
        protocol: config.protocol,
        identity,
        hotspotOnlineCount: hotspotActiveRows.length,
        pppoeOnlineCount: pppoeActiveRows.length,
        ...formatSystemTelemetry(resource),
      });
    } catch (err) {
      res.status(502).json({
        connected: false,
        source,
        error: err instanceof Error ? err.message : 'Gagal terhubung ke MikroTik.',
      });
    }
  });

  // Connect to a MikroTik router with public host / tunnel validation
  app.post('/api/mikrotik/connect', async (req, res) => {
    try {
      const { host, port, protocol, username, password } = req.body || {};
      if (typeof host !== 'string' || typeof username !== 'string' || typeof password !== 'string') {
        res.status(400).json({ error: 'Host, username, dan password wajib diisi.' });
        return;
      }

      const validProto: MikrotikProtocol =
        protocol === 'api-ssl' || protocol === 'rest-https' || protocol === 'rest-http'
          ? protocol
          : 'api';

      const numericPort = Number(port);
      if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
        res.status(400).json({ error: 'Nomor port harus antara 1 sampai 65535.' });
        return;
      }

      const safeHost = await validatePublicRouterHost(host);
      const config: MikrotikConfig = {
        host: safeHost,
        port: numericPort,
        protocol: validProto,
        username: username.trim(),
        password,
      };

      const [identityRows, resourceRows, hotspotActiveRows, pppoeActiveRows] =
        await executeMikrotikBatch(config, [
          { cmd: '/system/identity/print' },
          { cmd: '/system/resource/print' },
          { cmd: '/ip/hotspot/active/print' },
          { cmd: '/ppp/active/print' },
        ]);

      const token = crypto.randomBytes(32).toString('hex');
      sessions.set(token, { config, createdAt: Date.now() });

      const identity = identityRows[0]?.name || 'MikroTik';
      const resource = resourceRows[0] || {};

      res.json({
        token,
        router: {
          connected: true,
          source: 'session',
          host: config.host,
          port: config.port,
          protocol: config.protocol,
          identity,
          hotspotOnlineCount: hotspotActiveRows.length,
          pppoeOnlineCount: pppoeActiveRows.length,
          ...formatSystemTelemetry(resource),
        },
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menghubungkan ke router MikroTik.',
      });
    }
  });

  app.post('/api/mikrotik/disconnect', (req, res) => {
    const auth = req.headers.authorization;
    if (auth && auth.startsWith('Bearer ')) {
      sessions.delete(auth.slice(7).trim());
    }
    res.json({ ok: true });
  });

  // Hotspot: fetch profiles, users, active sessions, and connected hosts
  app.get('/api/mikrotik/hotspot', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const [rawProfiles, users, active, hosts] = await executeMikrotikBatch(config, [
        { cmd: '/ip/hotspot/user/profile/print' },
        { cmd: '/ip/hotspot/user/print' },
        { cmd: '/ip/hotspot/active/print' },
        { cmd: '/ip/hotspot/host/print' },
      ]);
      const profiles = rawProfiles.map((p) => {
        const meta = parseMikhmonOnLogin(p['on-login']);
        return {
          ...p,
          validity: meta.validity || p['session-timeout'] || '',
          price: meta.price,
          expiredMode: meta.expiredMode,
          lockUser: meta.lockUser,
          source: 'mikrotik',
        };
      });
      res.json({ profiles, users, active, hosts });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memuat data Hotspot.',
      });
    }
  });

  // Hotspot: create user profile
  app.post('/api/mikrotik/hotspot/profiles', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const {
        name,
        rateLimit = '',
        sharedUsers = '1',
        sessionTimeout = '',
        validity = '',
        price = 0,
        onLogin = '',
      } = req.body || {};

      const cleanName = typeof name === 'string' ? name.trim().slice(0, 64) : '';
      if (!cleanName) {
        res.status(400).json({ error: 'Nama profil Hotspot wajib diisi.' });
        return;
      }

      const effectiveTimeout = String(sessionTimeout || validity || '').trim().slice(0, 32);
      const numericPrice = Math.max(0, Math.round(Number(price) || 0));
      const effectiveOnLogin =
        typeof onLogin === 'string' && onLogin.trim()
          ? onLogin.trim().slice(0, 2048)
          : buildMikhmonOnLoginScript(numericPrice, String(validity || effectiveTimeout));

      const params: Record<string, string> = {
        name: cleanName,
        'shared-users': String(Math.max(1, Number(sharedUsers) || 1)),
      };
      if (typeof rateLimit === 'string' && rateLimit.trim()) {
        params['rate-limit'] = rateLimit.trim().slice(0, 64);
      }
      if (effectiveTimeout) {
        params['session-timeout'] = effectiveTimeout;
      }
      if (effectiveOnLogin) {
        params['on-login'] = effectiveOnLogin;
      }

      await executeMikrotikBatch(config, [
        { cmd: '/ip/hotspot/user/profile/add', params },
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menambah profil Hotspot.',
      });
    }
  });

  // Hotspot: update user profile by .id
  app.put('/api/mikrotik/hotspot/profiles/:id', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID profil tidak valid.' });
        return;
      }

      const {
        name,
        rateLimit = '',
        sharedUsers = '1',
        sessionTimeout = '',
        validity = '',
        price = 0,
        onLogin = '',
      } = req.body || {};
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 64) : '';
      if (!cleanName) {
        res.status(400).json({ error: 'Nama profil Hotspot wajib diisi.' });
        return;
      }

      const effectiveTimeout = String(sessionTimeout || validity || '').trim().slice(0, 32);
      const numericPrice = Math.max(0, Math.round(Number(price) || 0));
      const effectiveOnLogin =
        typeof onLogin === 'string' && onLogin.trim()
          ? onLogin.trim().slice(0, 2048)
          : buildMikhmonOnLoginScript(numericPrice, String(validity || effectiveTimeout));

      const params: Record<string, string> = {
        '.id': id,
        name: cleanName,
        'shared-users': String(Math.max(1, Number(sharedUsers) || 1)),
        'rate-limit': typeof rateLimit === 'string' ? rateLimit.trim().slice(0, 64) : '',
        'session-timeout': effectiveTimeout,
      };
      if (effectiveOnLogin) {
        params['on-login'] = effectiveOnLogin;
      }

      await executeMikrotikBatch(config, [{ cmd: '/ip/hotspot/user/profile/set', params }]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui profil Hotspot.',
      });
    }
  });

  // Hotspot: remove user profile by .id
  app.delete('/api/mikrotik/hotspot/profiles/:id', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID profil tidak valid.' });
        return;
      }
      await executeMikrotikBatch(config, [
        { cmd: '/ip/hotspot/user/profile/remove', params: { '.id': id } },
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus profil Hotspot.',
      });
    }
  });

  // Hotspot: disconnect active session by .id
  app.delete('/api/mikrotik/hotspot/active/:id', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID sesi aktif tidak valid.' });
        return;
      }
      await executeMikrotikBatch(config, [
        { cmd: '/ip/hotspot/active/remove', params: { '.id': id } },
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memutuskan sesi Hotspot.',
      });
    }
  });

  // Hotspot: remove/reset connected device host by .id
  app.delete('/api/mikrotik/hotspot/hosts/:id', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID perangkat tidak valid.' });
        return;
      }
      await executeMikrotikBatch(config, [
        { cmd: '/ip/hotspot/host/remove', params: { '.id': id } },
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal mereset perangkat Hotspot.',
      });
    }
  });

  // Hotspot: batch-generate vouchers directly on MikroTik
  app.post('/api/mikrotik/hotspot/vouchers', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const {
        qty = 10,
        mode = 'same',
        prefix = '',
        length = 6,
        charset = 'alnum',
        profile = 'default',
        timeLimit = '',
        dataLimitMb = 0,
        comment = '',
      } = req.body || {};

      const safeQty = Math.min(100, Math.max(1, Number(qty) || 1));
      const safeLen = Math.min(12, Math.max(4, Number(length) || 6));
      const safeCharset: ServerVoucherCharset =
        charset === 'upper' ||
        charset === 'lower' ||
        charset === 'mixed' ||
        charset === 'alnum' ||
        charset === 'lower_alnum' ||
        charset === 'mixed_alnum' ||
        charset === 'digits'
          ? charset
          : charset === 'alpha'
          ? 'upper'
          : 'alnum';
      const cleanPrefix = String(prefix || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
      const batchTag = comment ? String(comment).slice(0, 60) : '';

      const commands: { cmd: string; params: Record<string, string> }[] = [];
      const generated: { username: string; password: string; profile: string; comment: string }[] =
        [];

      for (let i = 0; i < safeQty; i++) {
        const code = cleanPrefix + generateVoucherString(safeLen, safeCharset);
        const password =
          mode === 'same' ? code : generateVoucherString(safeLen, safeCharset);

        const params: Record<string, string> = {
          name: code,
          password,
          profile: String(profile || 'default'),
        };
        if (batchTag) {
          params.comment = batchTag;
        }
        if (timeLimit && String(timeLimit).trim()) {
          params['limit-uptime'] = String(timeLimit).trim();
        }
        const mb = Number(dataLimitMb);
        if (mb > 0) {
          params['limit-bytes-total'] = String(Math.round(mb * 1024 * 1024));
        }

        commands.push({ cmd: '/ip/hotspot/user/add', params });
        generated.push({
          username: code,
          password,
          profile: params.profile,
          comment: batchTag,
        });
      }

      await executeMikrotikBatch(config, commands);
      res.json({ created: generated.length, vouchers: generated });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal membuat voucher di MikroTik.',
      });
    }
  });

  // Mikhmon Sync: Tarik seluruh profile (termasuk metadata on-login Mikhmon) & voucher dari router MikroTik ke SQLite aplikasi
  app.post('/api/mikrotik/hotspot/sync-from-mikhmon', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const [rawProfiles, rawUsers] = await executeMikrotikBatch(config, [
        { cmd: '/ip/hotspot/user/profile/print' },
        { cmd: '/ip/hotspot/user/print' },
      ]);

      const now = new Date().toISOString();
      const sqlProfiles: SqlHotspotProfile[] = rawProfiles
        .filter((p) => p.name)
        .map((p) => {
          const meta = parseMikhmonOnLogin(p['on-login']);
          return {
            id: p['.id'] || `mkp-${p.name}`,
            name: String(p.name).trim(),
            rateLimit: String(p['rate-limit'] || ''),
            sharedUsers: String(p['shared-users'] || '1'),
            sessionTimeout: String(p['session-timeout'] || ''),
            validity: String(meta.validity || p['session-timeout'] || ''),
            price: meta.price,
            expiredMode: meta.expiredMode,
            lockUser: meta.lockUser,
            onLogin: String(p['on-login'] || ''),
            source: 'mikhmon',
            updatedAt: now,
          };
        });

      const sqlVouchers: SqlHotspotVoucher[] = rawUsers
        .filter((u) => u.name && u.name !== 'default-trial')
        .map((u) => ({
          id: u['.id'] || `mkv-${u.name}`,
          name: String(u.name).trim(),
          password: String(u.password || u.name),
          profile: String(u.profile || 'default'),
          limitUptime: String(u['limit-uptime'] || ''),
          limitBytesTotal: String(u['limit-bytes-total'] || ''),
          uptime: String(u.uptime || '0s'),
          comment: String(u.comment || ''),
          disabled: String(u.disabled || 'false'),
          source: 'mikhmon',
          createdAt: now,
        }));

      importMigratedHotspotToSqlite(sqlProfiles, sqlVouchers, false);
      const saved = readMigratedHotspotFromSqlite();

      res.json({
        importedProfiles: sqlProfiles.length,
        importedVouchers: sqlVouchers.length,
        profiles: saved.profiles,
        vouchers: saved.vouchers,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menarik profil & voucher Mikhmon dari MikroTik.',
      });
    }
  });

  // Push migrated Mikhmon profiles & vouchers from app SQLite into connected MikroTik router
  app.post('/api/mikrotik/hotspot/push-to-router', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const body = (req.body || {}) as {
        profiles?: Array<Record<string, unknown>>;
        vouchers?: Array<Record<string, unknown>>;
      };

      const saved = readMigratedHotspotFromSqlite();
      const inputProfiles = Array.isArray(body.profiles) ? body.profiles : null;
      const inputVouchers = Array.isArray(body.vouchers) ? body.vouchers : null;

      const [existingProfiles, existingUsers] = await executeMikrotikBatch(config, [
        { cmd: '/ip/hotspot/user/profile/print' },
        { cmd: '/ip/hotspot/user/print' },
      ]);

      const existingProfileNames = new Set(existingProfiles.map((p) => p.name));
      const existingUserNames = new Set(existingUsers.map((u) => u.name));

      const commands: { cmd: string; params: Record<string, string> }[] = [];
      let pushedProfiles = 0;
      let pushedVouchers = 0;

      const profilesToPush: Array<Record<string, unknown>> = inputProfiles
        ? inputProfiles
        : saved.profiles.map((p) => ({
            name: p.name,
            'rate-limit': p.rateLimit,
            'shared-users': p.sharedUsers,
            'session-timeout': p.sessionTimeout,
            validity: p.validity,
            price: p.price,
            'on-login': p.onLogin,
          }));

      for (const p of profilesToPush) {
        const name = String(p.name || '').trim().slice(0, 64);
        if (!name || name === 'default' || existingProfileNames.has(name)) continue;

        const rateLimit = String(p['rate-limit'] ?? p.rateLimit ?? '').trim();
        const sharedUsers = String(p['shared-users'] ?? p.sharedUsers ?? '1').trim();
        const validity = String(p.validity ?? p['session-timeout'] ?? p.sessionTimeout ?? '').trim();
        const price = Math.max(0, Math.round(Number(p.price) || 0));
        const onLogin = String(p['on-login'] ?? p.onLogin ?? '').trim() ||
          buildMikhmonOnLoginScript(price, validity);

        const params: Record<string, string> = {
          name,
          'shared-users': String(Math.max(1, Number(sharedUsers) || 1)),
        };
        if (rateLimit) params['rate-limit'] = rateLimit.slice(0, 64);
        if (validity) params['session-timeout'] = validity.slice(0, 32);
        if (onLogin) params['on-login'] = onLogin.slice(0, 2048);

        commands.push({ cmd: '/ip/hotspot/user/profile/add', params });
        existingProfileNames.add(name);
        pushedProfiles++;
      }

      const vouchersToPush: Array<Record<string, unknown>> = inputVouchers
        ? inputVouchers
        : saved.vouchers.map((v) => ({
            name: v.name,
            password: v.password,
            profile: v.profile,
            'limit-uptime': v.limitUptime,
            'limit-bytes-total': v.limitBytesTotal,
            comment: v.comment,
          }));

      for (const v of vouchersToPush.slice(0, 500)) {
        const name = String(v.name || '').trim().slice(0, 64);
        if (!name || existingUserNames.has(name)) continue;

        const password = String(v.password ?? name).slice(0, 128);
        const profileName = String(v.profile || 'default').trim().slice(0, 64);
        const limitUptime = String(v['limit-uptime'] ?? v.limitUptime ?? '').trim();
        const limitBytes = String(v['limit-bytes-total'] ?? v.limitBytesTotal ?? '').trim();
        const comment = String(v.comment || '').trim().slice(0, 120);

        const params: Record<string, string> = {
          name,
          password,
          profile: existingProfileNames.has(profileName) ? profileName : 'default',
        };
        if (limitUptime) params['limit-uptime'] = limitUptime;
        if (limitBytes && Number(limitBytes) > 0) params['limit-bytes-total'] = limitBytes;
        if (comment) params.comment = comment;

        commands.push({ cmd: '/ip/hotspot/user/add', params });
        existingUserNames.add(name);
        pushedVouchers++;
      }

      if (commands.length > 0) {
        await executeMikrotikBatch(config, commands);
      }

      res.json({ ok: true, pushedProfiles, pushedVouchers });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal mengirim profil & voucher ke MikroTik.',
      });
    }
  });

  // Hotspot: remove user/voucher by MikroTik .id
  app.delete('/api/mikrotik/hotspot/users/:id', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ error: 'ID user tidak valid.' });
        return;
      }
      await executeMikrotikBatch(config, [
        { cmd: '/ip/hotspot/user/remove', params: { '.id': id } },
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus voucher di MikroTik.',
      });
    }
  });

  // PPPoE: fetch secrets, active connections, profiles, and PPPoE server interfaces
  app.get('/api/mikrotik/pppoe', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const [profiles, secrets, active, servers] = await executeMikrotikBatch(config, [
        { cmd: '/ppp/profile/print' },
        { cmd: '/ppp/secret/print' },
        { cmd: '/ppp/active/print' },
        { cmd: '/interface/pppoe-server/server/print' },
      ]);
      res.json({ profiles, secrets, active, servers });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memuat data PPPoE.',
      });
    }
  });

  // PPPoE: create new secret
  app.post('/api/mikrotik/pppoe/secrets', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const { name, password, profile = 'default', comment = '' } = req.body || {};
      if (!name || !password) {
        res.status(400).json({ error: 'Username dan password PPPoE wajib diisi.' });
        return;
      }
      await executeMikrotikBatch(config, [
        {
          cmd: '/ppp/secret/add',
          params: {
            name: String(name).trim().slice(0, 64),
            password: String(password).slice(0, 128),
            service: 'pppoe',
            profile: String(profile || 'default').slice(0, 64),
            comment: String(comment || '').slice(0, 160),
          },
        },
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menambah secret PPPoE.',
      });
    }
  });

  // PPPoE: update secret by .id
  app.put('/api/mikrotik/pppoe/secrets/:id', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID secret PPPoE tidak valid.' });
        return;
      }

      const { name, password, profile = 'default', comment = '' } = req.body || {};
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 64) : '';
      if (!cleanName) {
        res.status(400).json({ error: 'Username PPPoE wajib diisi.' });
        return;
      }

      const params: Record<string, string> = {
        '.id': id,
        name: cleanName,
        profile: String(profile || 'default').trim().slice(0, 64),
        comment: String(comment || '').slice(0, 160),
      };
      if (typeof password === 'string' && password.length > 0) {
        params.password = password.slice(0, 128);
      }

      await executeMikrotikBatch(config, [{ cmd: '/ppp/secret/set', params }]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui secret PPPoE.',
      });
    }
  });

  // PPPoE: delete secret by .id
  app.delete('/api/mikrotik/pppoe/secrets/:id', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID secret PPPoE tidak valid.' });
        return;
      }
      await executeMikrotikBatch(config, [
        { cmd: '/ppp/secret/remove', params: { '.id': id } },
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus secret PPPoE.',
      });
    }
  });

  // PPPoE: create profile
  app.post('/api/mikrotik/pppoe/profiles', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const {
        name,
        rateLimit = '',
        localAddress = '',
        remoteAddress = '',
        dnsServer = '',
        onlyOne = 'default',
      } = req.body || {};

      const cleanName = typeof name === 'string' ? name.trim().slice(0, 64) : '';
      if (!cleanName) {
        res.status(400).json({ error: 'Nama profil PPPoE wajib diisi.' });
        return;
      }

      const params: Record<string, string> = {
        name: cleanName,
      };
      if (typeof rateLimit === 'string' && rateLimit.trim()) {
        params['rate-limit'] = rateLimit.trim().slice(0, 64);
      }
      if (typeof localAddress === 'string' && localAddress.trim()) {
        params['local-address'] = localAddress.trim().slice(0, 64);
      }
      if (typeof remoteAddress === 'string' && remoteAddress.trim()) {
        params['remote-address'] = remoteAddress.trim().slice(0, 64);
      }
      if (typeof dnsServer === 'string' && dnsServer.trim()) {
        params['dns-server'] = dnsServer.trim().slice(0, 64);
      }
      if (onlyOne === 'yes' || onlyOne === 'no' || onlyOne === 'default') {
        params['only-one'] = onlyOne;
      }

      await executeMikrotikBatch(config, [{ cmd: '/ppp/profile/add', params }]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menambah profil PPPoE.',
      });
    }
  });

  // PPPoE: update profile by .id
  app.put('/api/mikrotik/pppoe/profiles/:id', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID profil PPPoE tidak valid.' });
        return;
      }

      const {
        name,
        rateLimit = '',
        localAddress = '',
        remoteAddress = '',
        dnsServer = '',
        onlyOne = 'default',
      } = req.body || {};

      const cleanName = typeof name === 'string' ? name.trim().slice(0, 64) : '';
      if (!cleanName) {
        res.status(400).json({ error: 'Nama profil PPPoE wajib diisi.' });
        return;
      }

      const params: Record<string, string> = {
        '.id': id,
        name: cleanName,
        'rate-limit': typeof rateLimit === 'string' ? rateLimit.trim().slice(0, 64) : '',
        'local-address':
          typeof localAddress === 'string' ? localAddress.trim().slice(0, 64) : '',
        'remote-address':
          typeof remoteAddress === 'string' ? remoteAddress.trim().slice(0, 64) : '',
        'dns-server': typeof dnsServer === 'string' ? dnsServer.trim().slice(0, 64) : '',
      };
      if (onlyOne === 'yes' || onlyOne === 'no' || onlyOne === 'default') {
        params['only-one'] = onlyOne;
      }

      await executeMikrotikBatch(config, [{ cmd: '/ppp/profile/set', params }]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memperbarui profil PPPoE.',
      });
    }
  });

  // PPPoE: delete profile by .id
  app.delete('/api/mikrotik/pppoe/profiles/:id', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID profil PPPoE tidak valid.' });
        return;
      }
      await executeMikrotikBatch(config, [
        { cmd: '/ppp/profile/remove', params: { '.id': id } },
      ]);
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus profil PPPoE.',
      });
    }
  });

  // PPPoE: Isolate customer (switch to isolir profile or disable + kick active session)
  app.post('/api/mikrotik/pppoe/isolate', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const {
        secretId,
        username,
        currentProfile = 'default',
        currentComment = '',
        isolateMode = 'profile',
        isolirProfile = 'isolir',
      } = req.body || {};

      if (!secretId || !username) {
        res.status(400).json({ error: 'ID dan username secret PPPoE wajib diisi.' });
        return;
      }

      const cleanComment = String(currentComment).replace(/\[prev-profile:[^\]]*\]/g, '').trim();
      const nextComment = `${cleanComment} [prev-profile:${currentProfile}]`.trim();

      const setParams: Record<string, string> =
        isolateMode === 'disable'
          ? { '.id': String(secretId), disabled: 'yes', comment: nextComment }
          : {
              '.id': String(secretId),
              profile: String(isolirProfile || 'isolir'),
              comment: nextComment,
            };

      // Fetch active sessions to find matching active PPPoE connection
      const [activeRows] = await executeMikrotikBatch(config, [{ cmd: '/ppp/active/print' }]);
      const matchingActive = activeRows.filter((a) => a.name === username && a['.id']);

      const batch: { cmd: string; params: Record<string, string> }[] = [
        { cmd: '/ppp/secret/set', params: setParams },
      ];
      for (const act of matchingActive) {
        batch.push({ cmd: '/ppp/active/remove', params: { '.id': act['.id'] } });
      }

      await executeMikrotikBatch(config, batch);
      res.json({ ok: true, kickedSessions: matchingActive.length });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal melakukan isolir PPPoE.',
      });
    }
  });

  // PPPoE: Restore customer from isolation
  app.post('/api/mikrotik/pppoe/restore', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const { secretId, username, fallbackProfile = 'default', currentComment = '' } =
        req.body || {};

      if (!secretId || !username) {
        res.status(400).json({ error: 'ID dan username secret PPPoE wajib diisi.' });
        return;
      }

      const match = String(currentComment).match(/\[prev-profile:([^\]]+)\]/);
      const restoredProfile = match?.[1] || String(fallbackProfile || 'default');
      const cleanComment = String(currentComment).replace(/\[prev-profile:[^\]]*\]/g, '').trim();

      const [activeRows] = await executeMikrotikBatch(config, [{ cmd: '/ppp/active/print' }]);
      const matchingActive = activeRows.filter((a) => a.name === username && a['.id']);

      const batch: { cmd: string; params: Record<string, string> }[] = [
        {
          cmd: '/ppp/secret/set',
          params: {
            '.id': String(secretId),
            disabled: 'no',
            profile: restoredProfile,
            comment: cleanComment,
          },
        },
      ];
      for (const act of matchingActive) {
        batch.push({ cmd: '/ppp/active/remove', params: { '.id': act['.id'] } });
      }

      await executeMikrotikBatch(config, batch);
      res.json({ ok: true, restoredProfile });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal memulihkan PPPoE.',
      });
    }
  });

  // Live Traffic Monitoring: Overall Interface, Hotspot Active, and PPPoE
  app.get('/api/mikrotik/traffic', async (req, res) => {
    const { config } = getSessionFromRequest(req);
    if (!config) {
      res.status(401).json({ error: 'Belum terhubung ke router MikroTik.' });
      return;
    }

    try {
      const [interfaces, hotspotActiveUsers, pppoeActiveSessions, resourceRows] =
        await executeMikrotikBatch(config, [
          { cmd: '/interface/print' },
          { cmd: '/ip/hotspot/active/print' },
          { cmd: '/ppp/active/print' },
          { cmd: '/system/resource/print' },
        ]);

      const requestedIf =
        typeof req.query.interface === 'string'
          ? req.query.interface.replace(/[\r\n\0]/g, '').slice(0, 64)
          : '';

      const availableNames = new Set(interfaces.map((i) => i.name));
      const fallbackIface =
        interfaces.find((i) => i.type !== 'pppoe-in' && i.running === 'true')?.name ||
        interfaces.find((i) => i.type !== 'pppoe-in')?.name ||
        interfaces[0]?.name ||
        '';

      const selectedInterface =
        requestedIf && availableNames.has(requestedIf) ? requestedIf : fallbackIface;

      let overallRxBps = 0;
      let overallTxBps = 0;
      if (selectedInterface) {
        try {
          const [monRows] = await executeMikrotikBatch(config, [
            {
              cmd: '/interface/monitor-traffic',
              params: { interface: selectedInterface, once: '' },
            },
          ]);
          const row = monRows[0];
          if (row) {
            overallRxBps = Number(row['rx-bits-per-second']) || 0;
            overallTxBps = Number(row['tx-bits-per-second']) || 0;
          }
        } catch {
          // Abaikan jika tipe interface tertentu tidak mendukung monitor-traffic
        }
      }

      const hotspotTotalBytesIn = hotspotActiveUsers.reduce(
        (acc, u) => acc + (Number(u['bytes-in']) || 0),
        0
      );
      const hotspotTotalBytesOut = hotspotActiveUsers.reduce(
        (acc, u) => acc + (Number(u['bytes-out']) || 0),
        0
      );

      const pppoeInterfaces = interfaces.filter(
        (i) => i.type === 'pppoe-in' || (i.name && i.name.startsWith('<pppoe'))
      );
      const pppoeTotalRxBytes = pppoeInterfaces.reduce(
        (acc, i) => acc + (Number(i['rx-byte']) || 0),
        0
      );
      const pppoeTotalTxBytes = pppoeInterfaces.reduce(
        (acc, i) => acc + (Number(i['tx-byte']) || 0),
        0
      );

      res.json({
        timestamp: Date.now(),
        selectedInterface,
        interfaces,
        overallRxBps,
        overallTxBps,
        hotspotActiveUsers,
        hotspotTotalBytesIn,
        hotspotTotalBytesOut,
        pppoeActiveSessions,
        pppoeInterfaces,
        pppoeTotalRxBytes,
        pppoeTotalTxBytes,
        system: formatSystemTelemetry(resourceRows[0] || {}),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal mengambil data trafik.',
      });
    }
  });

  // Financial Ledger Store backed by SQLite (.data/berlian_nexus.db)
  const sanitizeVoucherSale = (
    raw: Record<string, unknown>,
    forcedId?: string
  ): SqlVoucherSaleRecord => {
    const qty = Math.max(0, Math.round(Number(raw.quantity) || 0));
    const unitPrice = Math.max(0, Math.round(Number(raw.unitPrice) || 0));
    return {
      id: (forcedId || String(raw.id || `vs-${Date.now()}`)).trim().slice(0, 64),
      date: String(raw.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
      profile: String(raw.profile || 'default').trim().slice(0, 64) || 'default',
      batchNote: String(raw.batchNote || '').slice(0, 120),
      quantity: qty,
      unitPrice,
      totalAmount:
        raw.totalAmount !== undefined ? Math.max(0, Math.round(Number(raw.totalAmount) || 0)) : qty * unitPrice,
      source: raw.source === 'mikrotik' ? 'mikrotik' : 'manual',
      createdAt: String(raw.createdAt || new Date().toISOString()).slice(0, 32),
    };
  };

  const sanitizePppoeInvoice = (
    raw: Record<string, unknown>,
    forcedId?: string
  ): SqlPppoeBillingRecord => ({
    id: (forcedId || String(raw.id || `ppp-${Date.now()}`)).trim().slice(0, 64),
    month: String(raw.month || new Date().toISOString().slice(0, 7)).slice(0, 7),
    username: String(raw.username || '').trim().slice(0, 64),
    customerName: String(raw.customerName || raw.username || '').trim().slice(0, 100),
    packageName: String(raw.packageName || 'PPPoE').trim().slice(0, 64),
    amount: Math.max(0, Math.round(Number(raw.amount) || 0)),
    dueDate: String(raw.dueDate || '').slice(0, 10),
    status:
      raw.status === 'lunas' || raw.status === 'terisolir' ? raw.status : 'belum_bayar',
    paidAt: raw.paidAt ? String(raw.paidAt).slice(0, 10) : undefined,
    paymentMethod:
      raw.paymentMethod === 'Transfer' ||
      raw.paymentMethod === 'QRIS' ||
      raw.paymentMethod === 'Tunai'
        ? raw.paymentMethod
        : undefined,
    notes: raw.notes ? String(raw.notes).slice(0, 200) : undefined,
  });

  app.get('/api/ledger', (_req, res) => {
    try {
      res.json(readLedgerFromSqlite());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membaca database SQLite.',
      });
    }
  });

  app.put('/api/ledger', (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Format ledger tidak valid.' });
        return;
      }

      const rawSales = Array.isArray(body.voucherSales) ? body.voucherSales.slice(0, 2000) : [];
      const rawInvoices = Array.isArray(body.pppoeInvoices)
        ? body.pppoeInvoices.slice(0, 2000)
        : [];

      const voucherSales = rawSales.map((s: Record<string, unknown>) => sanitizeVoucherSale(s));
      const pppoeInvoices = rawInvoices.map((inv: Record<string, unknown>) =>
        sanitizePppoeInvoice(inv)
      );

      replaceLedgerInSqlite(voucherSales, pppoeInvoices);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan laporan ke SQLite.',
      });
    }
  });

  // SQLite CRUD: Penjualan Voucher
  app.post('/api/sqlite/voucher-sales', (req, res) => {
    try {
      const record = sanitizeVoucherSale((req.body || {}) as Record<string, unknown>);
      upsertVoucherSale(record);
      res.status(201).json({ item: record });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menambah transaksi voucher.' });
    }
  });

  app.put('/api/sqlite/voucher-sales/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID transaksi tidak valid.' });
        return;
      }
      const record = sanitizeVoucherSale((req.body || {}) as Record<string, unknown>, id);
      upsertVoucherSale(record);
      res.json({ item: record });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui transaksi voucher.' });
    }
  });

  app.delete('/api/sqlite/voucher-sales/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      const deleted = deleteVoucherSaleById(id);
      res.json({ ok: true, deleted });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menghapus transaksi voucher.' });
    }
  });

  // SQLite CRUD: Tagihan Bulanan PPPoE
  app.post('/api/sqlite/pppoe-invoices', (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      if (!String(body.username || '').trim()) {
        res.status(400).json({ error: 'Username PPPoE wajib diisi.' });
        return;
      }
      const record = sanitizePppoeInvoice(body);
      upsertPppoeInvoice(record);
      res.status(201).json({ item: record });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menambah tagihan PPPoE.' });
    }
  });

  app.put('/api/sqlite/pppoe-invoices/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID tagihan tidak valid.' });
        return;
      }
      const record = sanitizePppoeInvoice((req.body || {}) as Record<string, unknown>, id);
      if (!record.username) {
        res.status(400).json({ error: 'Username PPPoE wajib diisi.' });
        return;
      }
      upsertPppoeInvoice(record);
      res.json({ item: record });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui tagihan PPPoE.' });
    }
  });

  app.delete('/api/sqlite/pppoe-invoices/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      const deleted = deletePppoeInvoiceById(id);
      res.json({ ok: true, deleted });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menghapus tagihan PPPoE.' });
    }
  });

  // SQLite CRUD: Router Presets (tanpa menyimpan password demi keamanan)
  const sanitizeRouterPreset = (
    raw: Record<string, unknown>,
    forcedId?: string
  ): { preset?: SqlRouterPreset; error?: string } => {
    const label = String(raw.label || '').trim().slice(0, 80);
    const host = String(raw.host || '').trim().slice(0, 120);
    const username = String(raw.username || '').trim().slice(0, 64);
    const port = Number(raw.port);
    const proto: MikrotikProtocol =
      raw.protocol === 'api-ssl' || raw.protocol === 'rest-https' || raw.protocol === 'rest-http'
        ? raw.protocol
        : 'api';

    if (!label || !host || !username) {
      return { error: 'Nama router, host, dan username wajib diisi.' };
    }
    if (/[\s\r\n\0]/.test(host)) {
      return { error: 'Format host router tidak boleh mengandung spasi.' };
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return { error: 'Port router harus berupa angka 1 sampai 65535.' };
    }

    return {
      preset: {
        id: (forcedId || String(raw.id || `rt-${Date.now()}`)).trim().slice(0, 64),
        label,
        host,
        port,
        protocol: proto,
        username,
        notes: String(raw.notes || '').trim().slice(0, 160),
        updatedAt: new Date().toISOString(),
      },
    };
  };

  app.get('/api/sqlite/routers', (_req, res) => {
    try {
      res.json({ routers: listRouterPresets() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat daftar router.' });
    }
  });

  app.post('/api/sqlite/routers', (req, res) => {
    try {
      const { preset, error: validationErr } = sanitizeRouterPreset(
        (req.body || {}) as Record<string, unknown>
      );
      if (validationErr || !preset) {
        res.status(400).json({ error: validationErr || 'Data router tidak valid.' });
        return;
      }
      upsertRouterPreset(preset);
      res.status(201).json({ router: preset });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan preset router.' });
    }
  });

  app.put('/api/sqlite/routers/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      if (!id) {
        res.status(400).json({ error: 'ID preset router tidak valid.' });
        return;
      }
      const { preset, error: validationErr } = sanitizeRouterPreset(
        (req.body || {}) as Record<string, unknown>,
        id
      );
      if (validationErr || !preset) {
        res.status(400).json({ error: validationErr || 'Data router tidak valid.' });
        return;
      }
      upsertRouterPreset(preset);
      res.json({ router: preset });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui preset router.' });
    }
  });

  app.delete('/api/sqlite/routers/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim().slice(0, 64);
      const deleted = deleteRouterPresetById(id);
      res.json({ ok: true, deleted });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menghapus preset router.' });
    }
  });

  // SQLite CRUD: Profil & Voucher Hotspot Hasil Migrasi Mikhmon
  app.get('/api/sqlite/hotspot-migrated', (_req, res) => {
    try {
      res.json(readMigratedHotspotFromSqlite());
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membaca profil & voucher tersimpan.',
      });
    }
  });

  app.post('/api/sqlite/hotspot-migrated/import', (req, res) => {
    try {
      const body = (req.body || {}) as {
        profiles?: Array<Record<string, unknown>>;
        vouchers?: Array<Record<string, unknown>>;
        replaceExisting?: boolean;
      };
      const now = new Date().toISOString();

      const rawProfiles = Array.isArray(body.profiles) ? body.profiles.slice(0, 500) : [];
      const rawVouchers = Array.isArray(body.vouchers) ? body.vouchers.slice(0, 10000) : [];

      const profiles: SqlHotspotProfile[] = rawProfiles
        .map((p) => {
          const name = String(p.name || '').trim().slice(0, 64);
          if (!name) return null;
          const onLogin = String(p['on-login'] ?? p.onLogin ?? '').slice(0, 4000);
          const meta = parseMikhmonOnLogin(onLogin);
          const validity = String(
            p.validity ?? meta.validity ?? p['session-timeout'] ?? p.sessionTimeout ?? ''
          )
            .trim()
            .slice(0, 32);
          const price = Math.max(0, Math.round(Number(p.price ?? meta.price ?? 0) || 0));
          return {
            id: String(p.id || p['.id'] || `mkp-${name}`).slice(0, 64),
            name,
            rateLimit: String(p['rate-limit'] ?? p.rateLimit ?? '').trim().slice(0, 64),
            sharedUsers: String(p['shared-users'] ?? p.sharedUsers ?? '1').trim().slice(0, 16) || '1',
            sessionTimeout: String(p['session-timeout'] ?? p.sessionTimeout ?? validity)
              .trim()
              .slice(0, 32),
            validity,
            price,
            expiredMode: String(p.expiredMode || meta.expiredMode || '').slice(0, 24),
            lockUser: String(p.lockUser || meta.lockUser || '').slice(0, 24),
            onLogin: onLogin || buildMikhmonOnLoginScript(price, validity),
            source:
              p.source === 'mikrotik' || p.source === 'manual' ? p.source : 'mikhmon',
            updatedAt: now,
          } as SqlHotspotProfile;
        })
        .filter((x): x is SqlHotspotProfile => x !== null);

      const vouchers: SqlHotspotVoucher[] = rawVouchers
        .map((v) => {
          const name = String(v.name ?? v.username ?? '').trim().slice(0, 64);
          if (!name) return null;
          return {
            id: String(v.id || v['.id'] || `mkv-${name}`).slice(0, 64),
            name,
            password: String(v.password ?? name).slice(0, 128),
            profile: String(v.profile || 'default').trim().slice(0, 64) || 'default',
            limitUptime: String(v['limit-uptime'] ?? v.limitUptime ?? '').trim().slice(0, 32),
            limitBytesTotal: String(v['limit-bytes-total'] ?? v.limitBytesTotal ?? '')
              .trim()
              .slice(0, 32),
            uptime: String(v.uptime || '0s').trim().slice(0, 32),
            comment: String(v.comment || '').trim().slice(0, 160),
            disabled: String(v.disabled || 'false').trim().slice(0, 16),
            source:
              v.source === 'mikrotik' || v.source === 'manual' ? v.source : 'mikhmon',
            createdAt: String(v.createdAt || now).slice(0, 32),
          } as SqlHotspotVoucher;
        })
        .filter((x): x is SqlHotspotVoucher => x !== null);

      importMigratedHotspotToSqlite(profiles, vouchers, Boolean(body.replaceExisting));
      const saved = readMigratedHotspotFromSqlite();
      res.json({
        ok: true,
        importedProfiles: profiles.length,
        importedVouchers: vouchers.length,
        profiles: saved.profiles,
        vouchers: saved.vouchers,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan data impor Mikhmon.',
      });
    }
  });

  app.delete('/api/sqlite/hotspot-migrated/profiles/:id', (req, res) => {
    try {
      const id = decodeURIComponent(String(req.params.id || '')).trim().slice(0, 64);
      const deleted = deleteMigratedHotspotProfileById(id);
      res.json({ ok: true, deleted });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus profil tersimpan.',
      });
    }
  });

  app.delete('/api/sqlite/hotspot-migrated/vouchers/:id', (req, res) => {
    try {
      const id = decodeURIComponent(String(req.params.id || '')).trim().slice(0, 64);
      const deleted = deleteMigratedHotspotVoucherById(id);
      res.json({ ok: true, deleted });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus voucher tersimpan.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // HMR dinonaktifkan di lingkungan iframe preview: cegah @vite/client membuka WebSocket port 24678
    app.use('/@vite/client', (req, res, next) => {
      const originalEnd = res.end.bind(res);
      const originalWrite = res.write.bind(res);
      const chunks: Buffer[] = [];

      res.write = ((chunk: unknown, ..._args: unknown[]) => {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        return true;
      }) as typeof res.write;

      res.end = ((chunk?: unknown, ..._args: unknown[]) => {
        if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        const rawBody = Buffer.concat(chunks).toString('utf8');
        const patchedBody = rawBody.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR disabled in preview */'
        );
        res.removeHeader('Content-Length');
        res.setHeader('Content-Type', 'text/javascript');
        res.write = originalWrite;
        res.end = originalEnd;
        return originalEnd(patchedBody);
      }) as typeof res.end;

      next();
    });

    // Bersihkan service worker dev lama jika masih tersimpan di cache browser agar tidak memicu SendBeforeConnectError
    app.get('/dev-sw.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(
        "self.addEventListener('install', () => self.skipWaiting());\n" +
          "self.addEventListener('activate', (event) => {\n" +
          "  event.waitUntil((async () => {\n" +
          "    const keys = await caches.keys();\n" +
          "    await Promise.all(keys.map((k) => caches.delete(k)));\n" +
          "    await self.registration.unregister();\n" +
          "    const clients = await self.clients.matchAll({ type: 'window' });\n" +
          "    clients.forEach((client) => client.navigate(client.url));\n" +
          "  })());\n" +
          "});\n"
      );
    });

    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send('export default function registerDevSW() {}\n');
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BERLIAN NEXUS Server berjalan di port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal memulai server:', err);
  process.exit(1);
});
