import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import tls from 'tls';

export type MikrotikProtocol = 'api' | 'api-ssl' | 'rest-https' | 'rest-http';

export interface MikrotikConfig {
  host: string;
  port: number;
  protocol: MikrotikProtocol;
  username: string;
  password: string;
}

export interface MikrotikRecord {
  [key: string]: string;
}

function isPrivateOrForbiddenIP(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT shared space
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) {
        return isPrivateOrForbiddenIP(mapped);
      }
    }
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd')
    ) {
      return true;
    }
    return false;
  }

  return true;
}

export async function validatePublicRouterHost(rawHost: string): Promise<string> {
  const host = rawHost.trim().replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
  if (!host || host.length > 253) {
    throw new Error('Alamat host router tidak valid.');
  }
  if (/[\s@\\'"\0\r\n]/.test(host)) {
    throw new Error('Karakter tidak diizinkan pada alamat host.');
  }
  const lower = host.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    throw new Error(
      'Host lokal/privat tidak dapat diakses langsung dari server cloud. Gunakan domain publik, DDNS, atau Cloudflare Tunnel (atau jalankan lewat .env di server lokal).'
    );
  }

  if (net.isIP(host)) {
    if (isPrivateOrForbiddenIP(host)) {
      throw new Error(
        'IP privat/lokal (192.168.x.x / 10.x.x.x / 127.x.x.x) diblokir dari antarmuka web. Gunakan IP publik/tunnel atau atur MIKROTIK_HOST pada file .env di server lokal Anda.'
      );
    }
    return host;
  }

  const resolved = await dns.lookup(host, { all: true });
  if (!resolved.length) {
    throw new Error('Host router tidak ditemukan (DNS gagal).');
  }
  for (const addr of resolved) {
    if (isPrivateOrForbiddenIP(addr.address)) {
      throw new Error('Hostname mengarah ke alamat IP privat atau terlarang.');
    }
  }
  return host;
}

function sanitizeAttr(value: string): string {
  return String(value ?? '').replace(/[\r\n\0]/g, '');
}

function encodeLength(len: number): Buffer {
  if (len < 0x80) {
    return Buffer.from([len]);
  }
  if (len < 0x4000) {
    const v = len | 0x8000;
    return Buffer.from([(v >> 8) & 0xff, v & 0xff]);
  }
  if (len < 0x200000) {
    const v = len | 0xc00000;
    return Buffer.from([(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
  }
  if (len < 0x10000000) {
    const v = len | 0xe0000000;
    return Buffer.from([(v >> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
  }
  return Buffer.from([
    0xf0,
    (len >> 24) & 0xff,
    (len >> 16) & 0xff,
    (len >> 8) & 0xff,
    len & 0xff,
  ]);
}

function encodeSentence(words: string[]): Buffer {
  const parts: Buffer[] = [];
  for (const w of words) {
    const buf = Buffer.from(w, 'utf8');
    parts.push(encodeLength(buf.length), buf);
  }
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

class SentenceDecoder {
  private buffer = Buffer.alloc(0);
  private currentSentence: string[] = [];

  push(chunk: Buffer): string[][] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const sentences: string[][] = [];

    while (this.buffer.length > 0) {
      const first = this.buffer[0];
      let len = 0;
      let headerSize = 0;

      if ((first & 0x80) === 0x00) {
        len = first;
        headerSize = 1;
      } else if ((first & 0xc0) === 0x80) {
        if (this.buffer.length < 2) break;
        len = ((first & ~0xc0) << 8) + this.buffer[1];
        headerSize = 2;
      } else if ((first & 0xe0) === 0xc0) {
        if (this.buffer.length < 3) break;
        len = ((first & ~0xe0) << 16) + (this.buffer[1] << 8) + this.buffer[2];
        headerSize = 3;
      } else if ((first & 0xf0) === 0xe0) {
        if (this.buffer.length < 4) break;
        len =
          ((first & ~0xf0) << 24) +
          (this.buffer[1] << 16) +
          (this.buffer[2] << 8) +
          this.buffer[3];
        headerSize = 4;
      } else if ((first & 0xf8) === 0xf0) {
        if (this.buffer.length < 5) break;
        len =
          (this.buffer[1] << 24) +
          (this.buffer[2] << 16) +
          (this.buffer[3] << 8) +
          this.buffer[4];
        headerSize = 5;
      } else {
        throw new Error('Format panjang paket RouterOS tidak valid.');
      }

      if (this.buffer.length < headerSize + len) break;
      const word = this.buffer.subarray(headerSize, headerSize + len).toString('utf8');
      this.buffer = this.buffer.subarray(headerSize + len);

      if (len === 0) {
        sentences.push(this.currentSentence);
        this.currentSentence = [];
      } else {
        this.currentSentence.push(word);
      }
    }

    return sentences;
  }
}

function parseSentenceAttrs(words: string[]): MikrotikRecord {
  const rec: MikrotikRecord = {};
  for (const w of words.slice(1)) {
    if (w.startsWith('=')) {
      const idx = w.indexOf('=', 1);
      if (idx > 0) {
        rec[w.slice(1, idx)] = w.slice(idx + 1);
      }
    }
  }
  return rec;
}

async function runBinaryApiCommands(
  config: MikrotikConfig,
  commands: { cmd: string; params?: Record<string, string> }[]
): Promise<MikrotikRecord[][]> {
  return new Promise((resolve, reject) => {
    const socket =
      config.protocol === 'api-ssl'
        ? tls.connect({
            host: config.host,
            port: config.port,
            timeout: 8000,
          })
        : net.connect({
            host: config.host,
            port: config.port,
            timeout: 8000,
          });

    const decoder = new SentenceDecoder();
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err);
    };

    const waitForSentenceBatch = (): Promise<string[][]> =>
      new Promise((res, rej) => {
        const collected: string[][] = [];
        const onData = (chunk: Buffer) => {
          try {
            const list = decoder.push(chunk);
            for (const s of list) {
              collected.push(s);
              if (s[0] === '!done' || s[0] === '!trap' || s[0] === '!fatal') {
                if (s[0] === '!done') {
                  cleanup();
                  res(collected);
                  return;
                }
                if (s[0] === '!trap' || s[0] === '!fatal') {
                  const attrs = parseSentenceAttrs(s);
                  cleanup();
                  rej(new Error(attrs.message || 'Perintah ditolak oleh MikroTik.'));
                  return;
                }
              }
            }
          } catch (e) {
            cleanup();
            rej(e instanceof Error ? e : new Error(String(e)));
          }
        };
        const onErr = (e: Error) => {
          cleanup();
          rej(e);
        };
        const cleanup = () => {
          socket.off('data', onData);
          socket.off('error', onErr);
        };
        socket.on('data', onData);
        socket.on('error', onErr);
      });

    socket.on('timeout', () => fail(new Error('Koneksi ke MikroTik timeout (8 detik).')));
    socket.on('error', (err) => fail(err));

    const connectEvent = config.protocol === 'api-ssl' ? 'secureConnect' : 'connect';
    socket.once(connectEvent, async () => {
      try {
        // Login step (RouterOS 6.43+ plain login, with legacy MD5 challenge fallback)
        const loginWait = waitForSentenceBatch();
        socket.write(
          encodeSentence([
            '/login',
            `=name=${sanitizeAttr(config.username)}`,
            `=password=${sanitizeAttr(config.password)}`,
          ])
        );
        const loginResp = await loginWait;
        const retChallenge = loginResp
          .map(parseSentenceAttrs)
          .find((a) => typeof a.ret === 'string')?.ret;

        if (retChallenge) {
          const challengeBytes = Buffer.from(retChallenge, 'hex');
          const md5 = crypto
            .createHash('md5')
            .update(
              Buffer.concat([
                Buffer.from([0]),
                Buffer.from(sanitizeAttr(config.password), 'utf8'),
                challengeBytes,
              ])
            )
            .digest('hex');
          const challengeWait = waitForSentenceBatch();
          socket.write(
            encodeSentence([
              '/login',
              `=name=${sanitizeAttr(config.username)}`,
              `=response=00${md5}`,
            ])
          );
          await challengeWait;
        }

        const results: MikrotikRecord[][] = [];
        for (const item of commands) {
          const words = [sanitizeAttr(item.cmd)];
          if (item.params) {
            for (const [k, v] of Object.entries(item.params)) {
              words.push(`=${sanitizeAttr(k)}=${sanitizeAttr(v)}`);
            }
          }
          const cmdWait = waitForSentenceBatch();
          socket.write(encodeSentence(words));
          const resp = await cmdWait;
          const rows = resp
            .filter((s) => s[0] === '!re')
            .map((s) => parseSentenceAttrs(s));
          results.push(rows);
        }

        settled = true;
        socket.end();
        resolve(results);
      } catch (err) {
        fail(err instanceof Error ? err : new Error(String(err)));
      }
    });
  });
}

async function runRestApiCommand(
  config: MikrotikConfig,
  cmd: string,
  params?: Record<string, string>
): Promise<MikrotikRecord[]> {
  const scheme = config.protocol === 'rest-https' ? 'https' : 'http';
  const authHeader =
    'Basic ' + Buffer.from(`${config.username}:${config.password}`).toString('base64');

  const cleanCmd = cmd.replace(/^\//, '');
  const parts = cleanCmd.split('/');
  const action = parts[parts.length - 1];
  const resourcePath = parts.slice(0, -1).join('/');

  let method = 'GET';
  let url = `${scheme}://${config.host}:${config.port}/rest/${resourcePath}`;
  let body: string | undefined;

  if (action === 'print') {
    method = 'GET';
  } else if (action === 'add') {
    method = 'PUT';
    body = JSON.stringify(params || {});
  } else if (action === 'set') {
    method = 'PATCH';
    const id = params?.['.id'] || params?.numbers;
    if (!id) throw new Error('Parameter .id wajib ada untuk update REST.');
    const restParams = { ...(params || {}) };
    delete restParams['.id'];
    delete restParams.numbers;
    url = `${url}/${encodeURIComponent(id)}`;
    body = JSON.stringify(restParams);
  } else if (action === 'remove') {
    method = 'DELETE';
    const id = params?.['.id'] || params?.numbers;
    if (!id) throw new Error('Parameter .id wajib ada untuk hapus REST.');
    url = `${url}/${encodeURIComponent(id)}`;
  } else {
    method = 'POST';
    url = `${scheme}://${config.host}:${config.port}/rest/${cleanCmd}`;
    const restBody: Record<string, string | boolean> = { ...(params || {}) };
    if ('once' in restBody && restBody.once === '') {
      restBody.once = true;
    }
    body = JSON.stringify(restBody);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body,
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`MikroTik REST HTTP ${res.status}: ${errText || res.statusText}`);
    }
    if (res.status === 204) return [];
    const text = await res.text();
    if (!text) return [];
    const data = JSON.parse(text);
    return Array.isArray(data) ? data : [data];
  } finally {
    clearTimeout(timer);
  }
}

export async function executeMikrotikBatch(
  config: MikrotikConfig,
  commands: { cmd: string; params?: Record<string, string> }[]
): Promise<MikrotikRecord[][]> {
  if (config.protocol === 'api' || config.protocol === 'api-ssl') {
    return runBinaryApiCommands(config, commands);
  }

  const out: MikrotikRecord[][] = [];
  for (const item of commands) {
    out.push(await runRestApiCommand(config, item.cmd, item.params));
  }
  return out;
}
