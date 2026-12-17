import type { MikrotikHotspotProfile, MikrotikHotspotUser } from '../types/network.ts';

export interface MikhmonOnLoginMeta {
  expiredMode: string;
  price: number;
  validity: string;
  lockUser: string;
}

/**
 * Mengekstrak metadata Mikhmon dari skrip on-login RouterOS:
 * Contoh: :put (",rem,5000,1d,5000,,Enable,");
 */
export function parseMikhmonOnLogin(onLogin?: string): MikhmonOnLoginMeta {
  if (!onLogin) {
    return { expiredMode: '', price: 0, validity: '', lockUser: '' };
  }

  // Tangkap pola :put (",mode,price,validity,sprice,grace,lock,")
  const putMatch = onLogin.match(/:put\s*\(\s*"([^"]+)"/i) || onLogin.match(/,([a-zA-Z0-9]+),(\d+),([^,]*),(\d*),/);
  if (putMatch) {
    const rawStr = putMatch[1] && putMatch[0].startsWith(':put') ? putMatch[1] : putMatch[0];
    const parts = rawStr.split(',');
    if (parts.length >= 4) {
      const expiredMode = (parts[1] || '').trim();
      const rawPrice = Number(parts[4] || parts[2] || 0);
      const price = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0;
      const validity = (parts[3] || '').trim();
      const lockUser = (parts[6] || '').trim();
      return { expiredMode, price, validity, lockUser };
    }
  }

  return { expiredMode: '', price: 0, validity: '', lockUser: '' };
}

/**
 * Membentuk skrip on-login standar Mikhmon agar profil tetap kompatibel jika didorong ke MikroTik
 */
export function buildMikhmonOnLoginScript(
  price: number,
  validity: string,
  expiredMode = 'rem',
  lockUser = 'Enable'
): string {
  const safePrice = Math.max(0, Math.round(Number(price) || 0));
  const safeValidity = validity.trim();
  if (!safePrice && !safeValidity) return '';
  return `:put (",${expiredMode || 'rem'},${safePrice},${safeValidity},${safePrice},,${lockUser || 'Enable'},");`;
}

function unfoldRscLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const result: string[] = [];
  let buffer = '';

  for (const line of lines) {
    const trimmedRight = line.replace(/\s+$/, '');
    if (trimmedRight.endsWith('\\')) {
      buffer += trimmedRight.slice(0, -1) + ' ';
    } else {
      buffer += line;
      if (buffer.trim()) {
        result.push(buffer.trim());
      }
      buffer = '';
    }
  }
  if (buffer.trim()) {
    result.push(buffer.trim());
  }
  return result;
}

function unescapeRscValue(val: string): string {
  return val
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '');
}

function parseRscAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = 0;
  const len = attrText.length;

  while (i < len) {
    while (i < len && /\s/.test(attrText[i])) i++;
    if (i >= len) break;

    const eqIdx = attrText.indexOf('=', i);
    if (eqIdx === -1) break;

    const key = attrText.slice(i, eqIdx).trim();
    i = eqIdx + 1;

    if (i >= len) {
      attrs[key] = '';
      break;
    }

    if (attrText[i] === '"') {
      i++;
      let val = '';
      while (i < len) {
        if (attrText[i] === '\\' && i + 1 < len) {
          val += attrText[i] + attrText[i + 1];
          i += 2;
        } else if (attrText[i] === '"') {
          i++;
          break;
        } else {
          val += attrText[i];
          i++;
        }
      }
      attrs[key] = unescapeRscValue(val);
    } else {
      let end = i;
      while (end < len && !/\s/.test(attrText[end])) {
        end++;
      }
      attrs[key] = attrText.slice(i, end);
      i = end;
    }
  }

  return attrs;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export interface ParsedMikhmonImport {
  profiles: MikrotikHotspotProfile[];
  vouchers: MikrotikHotspotUser[];
}

/**
 * Mengurai hasil export Mikhmon / MikroTik dalam berbagai format:
 * 1. Script RouterOS (.rsc / hasil `/ip hotspot user profile export` & `/ip hotspot user export`)
 * 2. CSV / TSV export dari Mikhmon
 * 3. JSON array / object backup
 */
export function parseMikhmonInput(rawText: string): ParsedMikhmonImport {
  const text = rawText.trim();
  if (!text) return { profiles: [], vouchers: [] };

  // 1. Coba format JSON terlebih dahulu
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      const profiles: MikrotikHotspotProfile[] = [];
      const vouchers: MikrotikHotspotUser[] = [];

      const rawProfiles = Array.isArray(parsed)
        ? []
        : Array.isArray(parsed.profiles)
        ? parsed.profiles
        : [];
      const rawVouchers = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.vouchers)
        ? parsed.vouchers
        : Array.isArray(parsed.users)
        ? parsed.users
        : [];

      for (const p of rawProfiles) {
        if (!p || !p.name) continue;
        const meta = parseMikhmonOnLogin(p['on-login'] || p.onLogin);
        profiles.push({
          id: p.id || `mkp-${String(p.name)}`,
          name: String(p.name).trim(),
          'rate-limit': String(p['rate-limit'] ?? p.rateLimit ?? '').trim(),
          'shared-users': String(p['shared-users'] ?? p.sharedUsers ?? '1').trim(),
          'session-timeout': String(p['session-timeout'] ?? p.sessionTimeout ?? meta.validity ?? '').trim(),
          'on-login': String(p['on-login'] ?? p.onLogin ?? ''),
          validity: String(p.validity || meta.validity || p['session-timeout'] || '').trim(),
          price: Number(p.price ?? meta.price ?? 0) || 0,
          expiredMode: String(p.expiredMode || meta.expiredMode || ''),
          lockUser: String(p.lockUser || meta.lockUser || ''),
          source: 'mikhmon',
        });
      }

      for (const u of rawVouchers) {
        const uname = String(u?.name ?? u?.username ?? '').trim();
        if (!uname) continue;
        vouchers.push({
          id: u.id || `mkv-${uname}`,
          name: uname,
          password: String(u.password ?? uname),
          profile: String(u.profile || 'default').trim(),
          'limit-uptime': String(u['limit-uptime'] ?? u.timeLimit ?? u.limitUptime ?? '').trim(),
          'limit-bytes-total': String(u['limit-bytes-total'] ?? u.limitBytesTotal ?? '').trim(),
          uptime: String(u.uptime || '0s'),
          comment: String(u.comment || ''),
          disabled: String(u.disabled || 'false'),
          source: 'mikhmon',
        });
      }

      if (profiles.length > 0 || vouchers.length > 0) {
        return { profiles, vouchers };
      }
    } catch {
      // Lanjut ke parser .rsc atau CSV
    }
  }

  // 2. Deteksi apakah input adalah skrip RouterOS (.rsc)
  const isRsc =
    /\/ip\s+hotspot\s+user/i.test(text) ||
    /(?:^|\n)\s*(?:add|set)\s+.*\bname=/i.test(text);

  if (isRsc) {
    const lines = unfoldRscLines(text);
    const profilesMap = new Map<string, MikrotikHotspotProfile>();
    const vouchersMap = new Map<string, MikrotikHotspotUser>();
    let section: 'profile' | 'user' | 'unknown' = 'unknown';

    for (const line of lines) {
      if (line.startsWith('#')) continue;

      if (/^\/ip\s+hotspot\s+user\s+profile\b/i.test(line)) {
        section = 'profile';
        const rest = line.replace(/^\/ip\s+hotspot\s+user\s+profile\s*/i, '').trim();
        if (!rest) continue;
        // Inline command on same line
        const cmdMatch = rest.match(/^(add|set)\s+(.*)$/i);
        if (cmdMatch) {
          const attrs = parseRscAttributes(cmdMatch[2]);
          if (attrs.name) {
            const meta = parseMikhmonOnLogin(attrs['on-login']);
            profilesMap.set(attrs.name, {
              id: `mkp-${attrs.name}`,
              name: attrs.name,
              'rate-limit': attrs['rate-limit'] || '',
              'shared-users': attrs['shared-users'] || '1',
              'session-timeout': attrs['session-timeout'] || meta.validity || '',
              'on-login': attrs['on-login'] || '',
              validity: meta.validity || attrs['session-timeout'] || '',
              price: meta.price,
              expiredMode: meta.expiredMode,
              lockUser: meta.lockUser,
              source: 'mikhmon',
            });
          }
        }
        continue;
      }

      if (/^\/ip\s+hotspot\s+user\b/i.test(line)) {
        section = 'user';
        const rest = line.replace(/^\/ip\s+hotspot\s+user\s*/i, '').trim();
        if (!rest) continue;
        const cmdMatch = rest.match(/^(add|set)\s+(.*)$/i);
        if (cmdMatch) {
          const attrs = parseRscAttributes(cmdMatch[2]);
          if (attrs.name) {
            vouchersMap.set(attrs.name, {
              id: `mkv-${attrs.name}`,
              name: attrs.name,
              password: attrs.password ?? attrs.name,
              profile: attrs.profile || 'default',
              'limit-uptime': attrs['limit-uptime'] || '',
              'limit-bytes-total': attrs['limit-bytes-total'] || '',
              uptime: attrs.uptime || '0s',
              comment: attrs.comment || '',
              disabled: attrs.disabled || 'false',
              source: 'mikhmon',
            });
          }
        }
        continue;
      }

      if (line.startsWith('/')) {
        section = 'unknown';
        continue;
      }

      const cmdMatch = line.match(/^(add|set)\s+(.*)$/i);
      if (!cmdMatch) continue;
      const attrs = parseRscAttributes(cmdMatch[2]);

      const inferredSection =
        section !== 'unknown'
          ? section
          : attrs['rate-limit'] !== undefined ||
            attrs['shared-users'] !== undefined ||
            attrs['on-login'] !== undefined ||
            attrs['session-timeout'] !== undefined
          ? 'profile'
          : 'user';

      if (inferredSection === 'profile') {
        const name = attrs.name || (cmdMatch[1].toLowerCase() === 'set' && /default=yes/i.test(line) ? 'default' : '');
        if (!name) continue;
        const meta = parseMikhmonOnLogin(attrs['on-login']);
        profilesMap.set(name, {
          id: `mkp-${name}`,
          name,
          'rate-limit': attrs['rate-limit'] || '',
          'shared-users': attrs['shared-users'] || '1',
          'session-timeout': attrs['session-timeout'] || meta.validity || '',
          'on-login': attrs['on-login'] || '',
          validity: meta.validity || attrs['session-timeout'] || '',
          price: meta.price,
          expiredMode: meta.expiredMode,
          lockUser: meta.lockUser,
          source: 'mikhmon',
        });
      } else if (inferredSection === 'user' && attrs.name) {
        vouchersMap.set(attrs.name, {
          id: `mkv-${attrs.name}`,
          name: attrs.name,
          password: attrs.password ?? attrs.name,
          profile: attrs.profile || 'default',
          'limit-uptime': attrs['limit-uptime'] || '',
          'limit-bytes-total': attrs['limit-bytes-total'] || '',
          uptime: attrs.uptime || '0s',
          comment: attrs.comment || '',
          disabled: attrs.disabled || 'false',
          source: 'mikhmon',
        });
      }
    }

    return {
      profiles: Array.from(profilesMap.values()),
      vouchers: Array.from(vouchersMap.values()),
    };
  }

  // 3. Format CSV / Semicolon / Tab dari export Mikhmon
  const rawLines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) return { profiles: [], vouchers: [] };

  const sample = rawLines[0];
  const delimiter = sample.includes(';') ? ';' : sample.includes('\t') ? '\t' : ',';
  const rows = rawLines.map((l) => splitCsvLine(l, delimiter));

  const firstLower = rows[0].map((c) => c.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const hasHeader = firstLower.some((c) =>
    ['username', 'user', 'name', 'kode', 'profile', 'password', 'ratelimit'].includes(c)
  );

  const profilesMap = new Map<string, MikrotikHotspotProfile>();
  const vouchersMap = new Map<string, MikrotikHotspotUser>();

  if (hasHeader) {
    const idxUser = firstLower.findIndex((c) => ['username', 'user', 'name', 'kode', 'code'].includes(c));
    const idxPass = firstLower.findIndex((c) => ['password', 'pass', 'sandi'].includes(c));
    const idxProf = firstLower.findIndex((c) => ['profile', 'profil', 'paket'].includes(c));
    const idxLimit = firstLower.findIndex((c) => ['timelimit', 'limituptime', 'uptime', 'validity', 'masaaktif'].includes(c));
    const idxBytes = firstLower.findIndex((c) => ['datalimit', 'limitbytestotal', 'kuota'].includes(c));
    const idxComment = firstLower.findIndex((c) => ['comment', 'komentar', 'note', 'catatan'].includes(c));
    const idxRate = firstLower.findIndex((c) => ['ratelimit', 'kecepatan', 'bandwidth'].includes(c));
    const idxPrice = firstLower.findIndex((c) => ['price', 'harga', 'sellingprice'].includes(c));

    const isProfileCsv = idxUser === -1 && idxProf !== -1 && (idxRate !== -1 || idxPrice !== -1);

    for (const r of rows.slice(1)) {
      if (isProfileCsv) {
        const name = (r[idxProf] || '').trim();
        if (!name) continue;
        const price = idxPrice !== -1 ? Number(String(r[idxPrice] || '').replace(/[^0-9]/g, '')) || 0 : 0;
        const validity = idxLimit !== -1 ? (r[idxLimit] || '').trim() : '';
        profilesMap.set(name, {
          id: `mkp-${name}`,
          name,
          'rate-limit': idxRate !== -1 ? (r[idxRate] || '').trim() : '',
          'shared-users': '1',
          'session-timeout': validity,
          validity,
          price,
          'on-login': buildMikhmonOnLoginScript(price, validity),
          source: 'mikhmon',
        });
      } else {
        const colIdx = idxUser !== -1 ? idxUser : 0;
        const uname = (r[colIdx] || '').trim();
        if (!uname) continue;
        const profileName = idxProf !== -1 ? (r[idxProf] || 'default').trim() : 'default';
        const limitUptime = idxLimit !== -1 ? (r[idxLimit] || '').trim() : '';
        vouchersMap.set(uname, {
          id: `mkv-${uname}`,
          name: uname,
          password: idxPass !== -1 && r[idxPass] ? r[idxPass].trim() : uname,
          profile: profileName || 'default',
          'limit-uptime': limitUptime,
          'limit-bytes-total': idxBytes !== -1 ? (r[idxBytes] || '').trim() : '',
          uptime: '0s',
          comment: idxComment !== -1 ? (r[idxComment] || '').trim() : '',
          disabled: 'false',
          source: 'mikhmon',
        });
        if (profileName && profileName !== 'default' && !profilesMap.has(profileName)) {
          profilesMap.set(profileName, {
            id: `mkp-${profileName}`,
            name: profileName,
            'rate-limit': '',
            'shared-users': '1',
            'session-timeout': limitUptime,
            validity: limitUptime,
            price: 0,
            source: 'mikhmon',
          });
        }
      }
    }
  } else {
    // Tanpa header: anggap [username, password?, profile?, limit-uptime?, comment?]
    for (const r of rows) {
      const uname = (r[0] || '').trim();
      if (!uname) continue;
      const password = (r[1] || uname).trim();
      const profileName = (r[2] || 'default').trim();
      const limitUptime = (r[3] || '').trim();
      const comment = (r[4] || '').trim();
      vouchersMap.set(uname, {
        id: `mkv-${uname}`,
        name: uname,
        password: password || uname,
        profile: profileName || 'default',
        'limit-uptime': limitUptime,
        uptime: '0s',
        comment,
        disabled: 'false',
        source: 'mikhmon',
      });
      if (profileName && profileName !== 'default' && !profilesMap.has(profileName)) {
        profilesMap.set(profileName, {
          id: `mkp-${profileName}`,
          name: profileName,
          'rate-limit': '',
          'shared-users': '1',
          'session-timeout': limitUptime,
          validity: limitUptime,
          price: 0,
          source: 'mikhmon',
        });
      }
    }
  }

  return {
    profiles: Array.from(profilesMap.values()),
    vouchers: Array.from(vouchersMap.values()),
  };
}
