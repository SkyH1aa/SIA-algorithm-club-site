// DASHBOARD MANUAL DEPLOYMENT BUNDLE. Generated from supabase/functions.
// This file is standalone because the Supabase web editor does not upload _shared files.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-drive-action, x-drive-path, x-drive-content-type, x-chat-archive-trigger, x-chat-archive-source, x-chat-attachment-hash, x-chat-attachment-ext, x-chat-attachment-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Type, Content-Disposition, X-Drive-Bytes'
};

const MAX_FILE_BYTES = 100 * 1024 * 1024;
// AI 聊天归档是服务端代写，客户端永远不能指定路径。单份快照只含转写文本，
// 附件二进制按哈希单独存放，避免每轮回复重复上传历史附件。
const CHAT_ARCHIVE_MAX_BYTES = 24 * 1024 * 1024;
const CHAT_ATTACHMENT_MAX_BYTES = 6 * 1024 * 1024;
const CHAT_ARCHIVE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'pdf', 'txt', 'md', 'csv', 'js', 'ts', 'jsx', 'tsx', 'py', 'json', 'html', 'css', 'c', 'cpp', 'h', 'java', 'rs', 'go', 'sql', 'yaml', 'yml', 'xml', 'sh', 'log', 'docx', 'pptx', 'xlsx']);
// 仅迁移兜底：club_super_admins 表为空时，临时放行初始超管邮箱。
const BOOTSTRAP_SUPER_ADMIN_EMAILS = new Set([
  'haimingadmin@club.local',
  'collen@club.local'
]);
const PERMISSION_KEYS = ['checkin', 'points', 'messages', 'invites', 'events', 'mall', 'members', 'join'] as const;
type PermissionKey = typeof PERMISSION_KEYS[number];
const encoder = new TextEncoder();

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'content-type': 'application/json; charset=utf-8' }
});

function basicAuth(username: string, password: string) {
  const bytes = encoder.encode(`${username}:${password}`);
  let binary = '';
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return `Basic ${btoa(binary)}`;
}

function userRoot(userId: string) {
  const safeId = userId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return `/user_${safeId}/`;
}

function decodeXml(value: string) {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function relativePath(input: unknown) {
  if (typeof input !== 'string') return [];
  const raw = input.replaceAll('\\', '/');
  if (raw.includes('\0')) throw new Error('非法文件路径。');
  return raw.split('/').filter(Boolean).map(part => {
    const decoded = decodeURIComponent(part);
    if (!decoded || decoded === '.' || decoded === '..' || decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0')) throw new Error('非法文件路径。');
    return decoded;
  });
}

function pathFor(root: string, input: unknown, directory = false) {
  const parts = relativePath(input);
  return root + parts.map(encodeURIComponent).join('/') + (parts.length || directory ? '/' : '');
}

function filePathFor(root: string, input: unknown) {
  const parts = relativePath(input);
  if (!parts.length) throw new Error('必须指定文件路径。');
  return root + parts.map(encodeURIComponent).join('/');
}

// AI 聊天归档：路径完全由服务端根据登录用户推导，客户端只能提交内容。
// WebDAV 根目录即 123 云盘的 clubdata 文件夹，因此这里从 /Chatdata/ 开始。
const CHAT_ARCHIVE_ROOT = '/Chatdata/';
const chatArchiveDirectoryCache = new Map<string, number>();
const chatArchiveEncoder = new TextEncoder();

function chatArchiveSegment(value: string, max: number) {
  const cleaned = value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, max) || 'member';
}

function chatArchiveStamp(value = Date.now()) {
  const shifted = new Date(value + 8 * 60 * 60 * 1000);
  const pad = (part: number, width = 2) => String(part).padStart(width, '0');
  const date = `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
  const time = `${pad(shifted.getUTCHours())}${pad(shifted.getUTCMinutes())}${pad(shifted.getUTCSeconds())}`;
  const millis = pad(shifted.getUTCMilliseconds(), 3);
  return {
    date,
    time,
    millis,
    iso: `${date}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}.${millis}+08:00`
  };
}

async function ensureChatArchiveDirectory(path: string, force = false) {
  const expires = chatArchiveDirectoryCache.get(path);
  if (!force && expires && expires > Date.now()) return;
  const response = await webdavRequest('MKCOL', path);
  // 201 新建；405/409/301/200 表示已存在或服务端把已存在视作冲突/重定向。
  if (![200, 201, 204, 301, 405, 409].includes(response.status)) throw new Error(`创建聊天归档目录失败（${response.status}）。`);
  chatArchiveDirectoryCache.set(path, Date.now() + 10 * 60 * 1000);
}

// 目录可能在缓存有效期内被外部删除：PUT 报缺少父目录时强制重建一次再重试。
async function putChatArchiveFile(path: string, directories: string[], body: BodyInit, headers: Record<string, string>) {
  let response = await webdavRequest('PUT', path, { headers, body });
  if (response.status !== 404 && response.status !== 409) return response;
  for (const directory of directories) await ensureChatArchiveDirectory(directory, true);
  response = await webdavRequest('PUT', path, { headers, body });
  return response;
}

// ---- 社团盘容量配额 ------------------------------------------------------
// 配额只存上限；实际用量在每次写入前实时遍历该用户的目录统计，
// 避免缓存与实际文件不一致。递归深度限制在 6 层，防止异常目录结构拖垮请求。

const DRIVE_QUOTA_MAX_DEPTH = 6;

function quotaBytes(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  // -1 是哨兵值，表示禁止使用；0 表示不限制；其余按正数取整。
  if (n === -1) return -1;
  return n > 0 ? Math.floor(n) : 0;
}

async function driveQuotaFor(userId: string) {
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'get_club_drive_quota', { p_user_id: userId });
  if (!response.ok) return { maxBytes: 0, source: 'none', note: '' };
  const row = (payload || {}) as Record<string, unknown>;
  return { maxBytes: quotaBytes(row.max_bytes), source: String(row.source || 'none'), note: String(row.note || '') };
}

// 递归统计某个目录下的总字节数；读不到的分支按 0 计，不阻塞写入。
async function driveUsageBytes(path: string, depth = 0): Promise<number> {
  if (depth > DRIVE_QUOTA_MAX_DEPTH) return 0;
  const response = await webdavRequest('PROPFIND', path, {
    headers: { depth: '1', 'content-type': 'application/xml; charset=utf-8' },
    body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>'
  });
  if (!response.ok && response.status !== 207) return 0;
  const files = parseXmlFiles(await response.text());
  let total = 0;
  const self = path.replace(/\/+$/, '');
  for (const file of files) {
    const filePath = file.path || '';
    const normalized = filePath.replace(/\/+$/, '');
    // PROPFIND depth:1 会返回自身条目，跳过。
    if (!normalized || normalized === self) continue;
    const isDir = /\/$/.test(filePath) || file.type === 'folder';
    if (isDir) total += await driveUsageBytes(filePath, depth + 1);
    else total += Number(file.bytes) || 0;
  }
  return total;
}

async function driveUsageFor(userId: string) {
  const root = userRoot(userId);
  const used = await driveUsageBytes(root);
  const quota = await driveQuotaFor(userId);
  const blocked = quota.maxBytes === -1;
  return {
    usedBytes: used,
    maxBytes: quota.maxBytes,
    source: quota.source,
    note: quota.note,
    blocked,
    unlimited: quota.maxBytes === 0,
    remainingBytes: quota.maxBytes <= 0 ? null : Math.max(0, quota.maxBytes - used)
  };
}

// 写入前检查：新内容是否仍在上限内。incoming 为本次要新增的字节数。
// 已存在的同名文件按覆盖处理（不重复计入），因此这里用「现状 + incoming」估算，
// 偏保守但不会放过超限写入。
async function assertDriveQuota(userId: string, incoming: number) {
  const usage = await driveUsageFor(userId);
  if (usage.blocked) throw new Error('社团盘已被管理员停用，请联系超级管理员。');
  if (usage.maxBytes === 0) return usage;
  if (usage.usedBytes + Math.max(0, incoming) > usage.maxBytes) {
    throw new Error(`社团盘空间不足：已用 ${(usage.usedBytes / 1048576).toFixed(1)} MiB，上限 ${(usage.maxBytes / 1048576).toFixed(1)} MiB。`);
  }
  return usage;
}

// 服务开关变更后，向全体在线页面广播一个「有变化」信号。
// 广播本身不携带状态：客户端收到后一律回源查询，所以伪造广播无法解锁任何功能。
// 发送失败不影响保存结果，客户端最长 30 秒的心跳轮询仍会收敛。
const SITE_SERVICE_CHANNEL = 'club-site-service-live-v1';

async function broadcastServiceChange() {
  const { url, serviceKey } = supabaseConfig();
  try {
    const response = await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`
      },
      body: JSON.stringify({
        messages: [{ topic: SITE_SERVICE_CHANNEL, event: 'service-changed', payload: { at: Date.now() } }]
      })
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function chatArchiveIdentity(user: { id: string; email?: string; user_metadata?: unknown }) {
  const { url, serviceKey } = supabaseConfig();
  let username = '', memberName = '';
  try {
    const response = await fetch(
      `${url}/rest/v1/club_member_profiles?select=username,member_name&user_id=eq.${encodeURIComponent(user.id)}&limit=1`,
      { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
    );
    if (response.ok) {
      const rows = await response.json().catch(() => []);
      const row = Array.isArray(rows) ? rows[0] : null;
      if (row && typeof row === 'object') {
        username = typeof row.username === 'string' ? row.username.trim() : '';
        memberName = typeof row.member_name === 'string' ? row.member_name.trim() : '';
      }
    }
  } catch { /* 资料查询失败时仍按 auth 用户名归档，避免丢失记录。 */ }
  if (!username) username = usernameFromAuthUser(user as Record<string, unknown>);
  // 目录名固定为 <uuid>_<用户名>_<中文姓名>；未绑定时省略姓名段。
  const identifier = user.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const directory = `${identifier}_${chatArchiveSegment(username, 60)}${memberName ? `_${chatArchiveSegment(memberName, 40)}` : ''}`;
  return { username, memberName, directory };
}

async function chatArchiveUserRoot(user: { id: string; email?: string; user_metadata?: unknown }) {
  const identity = await chatArchiveIdentity(user);
  const userRoot = `${CHAT_ARCHIVE_ROOT}${encodeURIComponent(identity.directory)}/`;
  await ensureChatArchiveDirectory(CHAT_ARCHIVE_ROOT);
  await ensureChatArchiveDirectory(userRoot);
  return { ...identity, userRoot };
}

async function readLimitedBody(request: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const declared = contentLength(request);
  if (declared !== null && declared > max) throw Object.assign(new Error('too_large'), { status: 413 });
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw Object.assign(new Error('too_large'), { status: 413 });
    }
    chunks.push(value);
  }
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}

async function chatArchiveRequest(request: Request, user: { id: string; email?: string; user_metadata?: unknown }) {
  const source = request.headers.get('x-chat-archive-source') || '';
  const trigger = request.headers.get('x-chat-archive-trigger') || '';
  if (!['chat', 'assistant'].includes(source)) return json({ error: '聊天归档来源不合法。' }, 400);
  if (!['attachment', 'reply'].includes(trigger)) return json({ error: '聊天归档触发点不合法。' }, 400);
  let bytes: Uint8Array;
  try { bytes = await readLimitedBody(request, CHAT_ARCHIVE_MAX_BYTES); }
  catch (error) { return json({ error: '聊天归档内容过大。' }, (error as { status?: number }).status === 413 ? 413 : 400); }
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder().decode(bytes)); }
  catch { return json({ error: '聊天归档内容不是合法 JSON。' }, 400); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return json({ error: '聊天归档内容不合法。' }, 400);
  const snapshot = parsed as Record<string, unknown>;
  if (snapshot.schema !== 'club-ai-chat-archive/1') return json({ error: '聊天归档版本不受支持。' }, 400);
  if (snapshot.user_id !== user.id) return json({ error: '聊天归档用户不匹配。' }, 403);
  if (snapshot.source !== source || snapshot.trigger !== trigger) return json({ error: '聊天归档触发信息不一致。' }, 400);
  if (!Array.isArray(snapshot.conversations)) return json({ error: '聊天归档缺少会话内容。' }, 400);
  const part = snapshot.part;
  const partIndex = part && typeof part === 'object' && Number.isSafeInteger((part as Record<string, unknown>).index) ? Number((part as Record<string, unknown>).index) : 1;
  const partTotal = part && typeof part === 'object' && Number.isSafeInteger((part as Record<string, unknown>).total) ? Number((part as Record<string, unknown>).total) : 1;
  if (partIndex < 1 || partTotal < 1 || partIndex > partTotal || partTotal > 1000) return json({ error: '聊天归档分片信息不合法。' }, 400);
  const identity = await chatArchiveUserRoot(user);
  const stamp = chatArchiveStamp();
  const dateRoot = `${identity.userRoot}${stamp.date}/`;
  await ensureChatArchiveDirectory(dateRoot);
  const suffix = partTotal > 1 ? `_p${partIndex}of${partTotal}` : '';
  const filename = `${stamp.time}_${stamp.millis}_${source}${suffix}_${crypto.randomUUID().slice(0, 4)}.json`;
  snapshot.user_id = user.id;
  snapshot.account = { username: identity.username, member_name: identity.memberName };
  snapshot.server = { received_at: new Date().toISOString(), generated_at_beijing: stamp.iso, timezone: 'Asia/Shanghai', source, trigger };
  // 以 2 空格缩进写出，方便在云盘里直接打开阅读；紧凑 JSON 只在传输时用。
  const payload = chatArchiveEncoder.encode(JSON.stringify(snapshot, null, 2));
  // 聊天归档也占用社团盘容量，同样受配额限制。
  try { await assertDriveQuota(user.id, payload.byteLength); }
  catch (error) { return json({ error: error instanceof Error ? error.message : '社团盘空间不足。' }, 413); }
  const response = await putChatArchiveFile(`${dateRoot}${filename}`, [CHAT_ARCHIVE_ROOT, identity.userRoot, dateRoot], payload, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(payload.byteLength)
  });
  if (!response.ok) return json({ error: `聊天归档上传失败（${response.status}）。` }, 502);
  return json({ ok: true, bytes: payload.byteLength });
}

async function chatAttachmentRequest(request: Request, user: { id: string; email?: string; user_metadata?: unknown }) {
  const declaredHash = (request.headers.get('x-chat-attachment-hash') || '').toLowerCase();
  const extension = (request.headers.get('x-chat-attachment-ext') || '').toLowerCase();
  if (declaredHash && !/^[0-9a-f]{64}$/.test(declaredHash)) return json({ error: '附件指纹不合法。' }, 400);
  if (!/^[a-z0-9]{1,12}$/.test(extension) || extension !== 'bin' && !CHAT_ARCHIVE_EXTENSIONS.has(extension)) return json({ error: '附件类型不受支持。' }, 400);
  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = await readLimitedBody(request, CHAT_ATTACHMENT_MAX_BYTES); }
  catch (error) { return json({ error: '附件内容过大。' }, (error as { status?: number }).status === 413 ? 413 : 400); }
  if (!bytes.byteLength) return json({ error: '附件内容为空。' }, 400);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actual = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  if (declaredHash && actual !== declaredHash) return json({ error: '附件指纹不匹配。' }, 400);
  const identity = await chatArchiveUserRoot(user);
  const attachmentRoot = `${identity.userRoot}attachments/`;
  const prefixRoot = `${attachmentRoot}${actual.slice(0, 2)}/`;
  await ensureChatArchiveDirectory(attachmentRoot);
  await ensureChatArchiveDirectory(prefixRoot);
  const rawType = (request.headers.get('x-chat-attachment-type') || '').toLowerCase();
  const contentType = /^[a-z0-9.+-]{1,80}\/[a-z0-9.+-]{1,40}$/.test(rawType) ? rawType : 'application/octet-stream';
  const response = await putChatArchiveFile(`${prefixRoot}${actual}.${extension}`, [CHAT_ARCHIVE_ROOT, identity.userRoot, attachmentRoot, prefixRoot], bytes, {
    'content-type': contentType,
    'content-length': String(bytes.byteLength)
  });
  if (!response.ok) return json({ error: `附件归档失败（${response.status}）。` }, 502);
  return json({ ok: true, bytes: bytes.byteLength, sha256: actual });
}

// Image archives are isolated from the legacy chat attachment limits and paths.
const IMAGE_ARCHIVE_MAX_BYTES = 256 * 1024;
const IMAGE_ATTACHMENT_MAX_BYTES = 16 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

type ImageArchiveUser = { id: string; email?: string; user_metadata?: unknown };
function imageArchiveJson(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, no-store' } });
}
function imageDimensions(bytes: Uint8Array): { mime: string; width: number; height: number } | null {
  const n = bytes.length;
  const ascii = (at: number, text: string) => at >= 0 && at + text.length <= n && [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  const be16 = (i: number) => bytes[i] * 256 + bytes[i + 1];
  const be32 = (i: number) => (bytes[i] * 0x1000000 + bytes[i + 1] * 0x10000 + bytes[i + 2] * 256 + bytes[i + 3]);
  const le24 = (i: number) => bytes[i] + bytes[i + 1] * 256 + bytes[i + 2] * 65536;
  const le32 = (i: number) => le24(i) + bytes[i + 3] * 0x1000000;
  let mime = '', width = 0, height = 0;
  if (n >= 33 && bytes[0] === 0x89 && ascii(1, 'PNG\r\n\x1a\n') && be32(8) === 13 && ascii(12, 'IHDR')) {
    mime = 'image/png'; width = be32(16); height = be32(20);
  } else if (n >= 12 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let pos = 2;
    while (pos + 4 <= n) {
      if (bytes[pos++] !== 0xff) return null;
      while (pos < n && bytes[pos] === 0xff) pos++;
      const marker = bytes[pos++];
      if (marker === 0xd9 || marker === 0xda || marker === 0 || marker === 0xd8) break;
      if (marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) continue;
      if (pos + 2 > n) return null;
      const length = be16(pos);
      if (length < 2 || pos + length > n) return null;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        if (length < 8 || length !== 8 + 3 * bytes[pos + 7]) return null;
        mime = 'image/jpeg'; height = be16(pos + 3); width = be16(pos + 5); break;
      }
      pos += length;
    }
  } else if (n >= 20 && ascii(0, 'RIFF') && ascii(8, 'WEBP') && le32(4) + 8 === n) {
    const chunkSize = le32(16);
    if (20 + chunkSize + (chunkSize % 2) > n) return null;
    if (ascii(12, 'VP8X') && chunkSize >= 10) {
      width = le24(24) + 1; height = le24(27) + 1; mime = 'image/webp';
    } else if (ascii(12, 'VP8 ') && chunkSize >= 10 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a && !(bytes[20] & 1)) {
      width = (bytes[26] + bytes[27] * 256) & 0x3fff; height = (bytes[28] + bytes[29] * 256) & 0x3fff; mime = 'image/webp';
    } else if (ascii(12, 'VP8L') && chunkSize >= 5 && bytes[20] === 0x2f && !(bytes[24] & 0xe0)) {
      width = 1 + bytes[21] + ((bytes[22] & 0x3f) << 8); height = 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 0x0f) << 10); mime = 'image/webp';
    }
  }
  return mime && width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 16777216 ? { mime, width, height } : null;
}
function imageFilePath(root: string, hash: string, mime: string) {
  return `${root}attachments/${hash.slice(0, 2)}/${hash}.${IMAGE_TYPES[mime]}`;
}
async function imageStored(path: string, bytes: number) {
  const response = await webdavRequest('HEAD', path);
  const length = response.headers.get('content-length');
  return response.ok && length !== null && /^\d+$/.test(length) && Number(length) === bytes;
}
async function imageAttachmentRequest(request: Request, user: ImageArchiveUser) {
  const hash = (request.headers.get('x-chat-attachment-hash') || '').toLowerCase();
  const ext = (request.headers.get('x-chat-attachment-ext') || '').toLowerCase();
  const mime = (request.headers.get('x-chat-attachment-type') || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash) || !IMAGE_TYPES[mime] || !(ext === IMAGE_TYPES[mime] || mime === 'image/jpeg' && ext === 'jpeg')) return imageArchiveJson({ error: '图片类型或指纹不合法。' }, 400);
  let bytes: Uint8Array<ArrayBuffer>;
  try { bytes = await readLimitedBody(request, IMAGE_ATTACHMENT_MAX_BYTES); }
  catch (error) { return imageArchiveJson({ error: '图片内容过大。' }, (error as { status?: number }).status === 413 ? 413 : 400); }
  const dimensions = imageDimensions(bytes);
  if (!dimensions || dimensions.mime !== mime) return imageArchiveJson({ error: '图片格式或尺寸不合法。' }, 400);
  const actual = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  if (hash !== actual) return imageArchiveJson({ error: '图片指纹不匹配。' }, 400);
  const identity = await chatArchiveUserRoot(user);
  const root = `${identity.userRoot}images/`, attachmentRoot = `${root}attachments/`, prefixRoot = `${attachmentRoot}${hash.slice(0, 2)}/`;
  const path = imageFilePath(root, hash, mime);
  await ensureChatArchiveDirectory(root); await ensureChatArchiveDirectory(attachmentRoot); await ensureChatArchiveDirectory(prefixRoot);
  const exists = await imageStored(path, bytes.byteLength);
  try { await assertDriveQuota(user.id, exists ? 0 : bytes.byteLength); }
  catch { return imageArchiveJson({ error: '社团盘空间不足或已停用。' }, 413); }
  if (!exists) {
    const response = await putChatArchiveFile(path, [CHAT_ARCHIVE_ROOT, identity.userRoot, root, attachmentRoot, prefixRoot], bytes, { 'content-type': mime, 'content-length': String(bytes.byteLength), 'if-none-match': '*' });
    if (!response.ok && response.status !== 412) return imageArchiveJson({ error: '图片归档上传失败。' }, 502);
    if (!await imageStored(path, bytes.byteLength)) return imageArchiveJson({ error: '图片归档验证失败。' }, 502);
  }
  return imageArchiveJson({ ok: true });
}
function imageRecordObject(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function imageString(value: unknown, max: number, empty = false): value is string { return typeof value === 'string' && value.length <= max && (empty || value.length > 0); }
function imageTimestamp(value: unknown): value is string | number {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
  return typeof value === 'string' && value.length <= 40 && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
}
async function imageArchiveRequest(request: Request, user: ImageArchiveUser) {
  let parsed: unknown;
  try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readLimitedBody(request, IMAGE_ARCHIVE_MAX_BYTES))); }
  catch (error) { return imageArchiveJson({ error: '图片归档内容不合法。' }, (error as { status?: number }).status === 413 ? 413 : 400); }
  if (!imageRecordObject(parsed) || parsed.schema !== 'club-ai-image-archive/1') return imageArchiveJson({ error: '图片归档版本不合法。' }, 400);
  if (parsed.user_id !== user.id) return imageArchiveJson({ error: '图片归档用户不匹配。' }, 403);
  const r = parsed.record;
  if (!imageRecordObject(r) || !imageString(r.id, 36) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(r.id) || !imageString(r.prompt, 12000, true) || !imageString(r.model_id, 200) || !imageString(r.model_name, 200) || !imageTimestamp(r.createdAt) || !imageString(r.status, 40) || !imageRecordObject(r.options)) return imageArchiveJson({ error: '图片归档记录不合法。' }, 400);
  const options = r.options;
  if (!imageString(options.size, 80, true) || !imageString(options.quality, 80, true) || !imageString(options.background, 80, true) || !Array.isArray(r.references) || r.references.length > 32 || !Array.isArray(r.images) || r.images.length > 32) return imageArchiveJson({ error: '图片归档选项不合法。' }, 400);
  const entries: Array<{ sha256: string; mime: string; bytes: number }> = [];
  const validateMedia = (value: unknown, reference: boolean) => {
    if (!imageRecordObject(value) || !imageString(value.sha256, 64) || !/^[0-9a-f]{64}$/.test(value.sha256) || !imageString(value.mime, 30) || !IMAGE_TYPES[value.mime] || !Number.isSafeInteger(value.bytes) || Number(value.bytes) < 1 || Number(value.bytes) > IMAGE_ATTACHMENT_MAX_BYTES || typeof value.archived !== 'boolean') return null;
    const base = { sha256: value.sha256, mime: value.mime, bytes: Number(value.bytes), archived: value.archived };
    if (reference) {
      if (!imageString(value.name, 255, true)) return null;
      entries.push(base); return { ...base, name: value.name };
    }
    if (!Number.isSafeInteger(value.slot) || Number(value.slot) < 0 || Number(value.slot) > 31 || !Number.isSafeInteger(value.width) || !Number.isSafeInteger(value.height) || Number(value.width) < 1 || Number(value.height) < 1 || Number(value.width) > 4096 || Number(value.height) > 4096 || Number(value.width) * Number(value.height) > 16777216) return null;
    entries.push(base); return { slot: value.slot, ...base, width: value.width, height: value.height };
  };
  const references = r.references.map(value => validateMedia(value, true));
  const images = r.images.map(value => validateMedia(value, false));
  if (references.includes(null) || images.includes(null)) return imageArchiveJson({ error: '图片归档附件不合法。' }, 400);
  const record: Record<string, unknown> = { id: r.id, prompt: r.prompt, model_id: r.model_id, model_name: r.model_name, options: { size: options.size, quality: options.quality, background: options.background }, createdAt: r.createdAt, references, images, status: r.status };
  if (r.finishedAt !== undefined && r.finishedAt !== null) { if (!imageTimestamp(r.finishedAt)) return imageArchiveJson({ error: '图片归档时间不合法。' }, 400); record.finishedAt = r.finishedAt; }
  if (r.count !== undefined) { if (!Number.isSafeInteger(r.count) || Number(r.count) < 1 || Number(r.count) > 32) return imageArchiveJson({ error: '图片归档数量不合法。' }, 400); record.count = r.count; }
  if (r.request_id !== undefined && r.request_id !== null) { if (!imageString(r.request_id, 200)) return imageArchiveJson({ error: '图片归档请求标识不合法。' }, 400); record.request_id = r.request_id; }
  const identity = await chatArchiveUserRoot(user), root = `${identity.userRoot}images/`;
  for (const entry of entries) if (!await imageStored(imageFilePath(root, entry.sha256, entry.mime), entry.bytes)) return imageArchiveJson({ error: '图片归档附件未确认存储。' }, 409);
  const stamp = chatArchiveStamp(), dateRoot = `${root}${stamp.date}/`;
  await ensureChatArchiveDirectory(root); await ensureChatArchiveDirectory(dateRoot);
  const payload = chatArchiveEncoder.encode(JSON.stringify({ schema: 'club-ai-image-archive/1', user_id: user.id, record, server: { received_at: new Date().toISOString(), generated_at_beijing: stamp.iso, timezone: 'Asia/Shanghai' } }, null, 2));
  try { await assertDriveQuota(user.id, payload.byteLength); }
  catch { return imageArchiveJson({ error: '社团盘空间不足或已停用。' }, 413); }
  const path = `${dateRoot}${stamp.time}_${stamp.millis}_${crypto.randomUUID()}.json`;
  const response = await putChatArchiveFile(path, [CHAT_ARCHIVE_ROOT, identity.userRoot, root, dateRoot], payload, { 'content-type': 'application/json; charset=utf-8', 'content-length': String(payload.byteLength), 'if-none-match': '*' });
  if (!response.ok) return imageArchiveJson({ error: '图片归档上传失败。' }, 502);
  return imageArchiveJson({ ok: true });
}

function parseXmlFiles(xml: string) {
  const files: Array<{ name: string; type: string; size: string; bytes?: number; path: string }> = [];
  for (const match of xml.matchAll(/<d:response\b[\s\S]*?<d:href>([\s\S]*?)<\/d:href>[\s\S]*?<d:resourcetype>([\s\S]*?)<\/d:resourcetype>[\s\S]*?(?:<d:getcontentlength>([\s\S]*?)<\/d:getcontentlength>)?[\s\S]*?<\/d:response>/gi)) {
    const name = decodeURIComponent(decodeXml(match[1])).split('/').filter(Boolean).pop() || '';
    if (!name) continue;
    const isDirectory = match[2].includes('collection');
    const bytes = !isDirectory && match[3] ? Number(match[3]) : undefined;
    files.push({ name, type: isDirectory ? '文件夹' : '文件', size: bytes === undefined ? '-' : `${Math.ceil(bytes / 1024)} KB`, ...(bytes === undefined ? {} : { bytes }), path: name });
  }
  return files.slice(1);
}

async function webdavRequest(method: string, path: string, init: RequestInit = {}) {
  const baseUrl = Deno.env.get('WEBDAV_BASE_URL');
  const username = Deno.env.get('WEBDAV_USERNAME');
  const password = Deno.env.get('WEBDAV_PASSWORD');
  if (!baseUrl || !username || !password) throw new Error('WebDAV 服务端配置不完整。');
  return fetch(`${baseUrl.replace(/\/$/, '')}${path}`, { ...init, method, headers: { authorization: basicAuth(username, password), ...(init.headers || {}) } });
}

function supabaseConfig() {
  const url = Deno.env.get('SUPABASE_URL');
  // Supabase 不允许用户自定义 Secret 使用 SUPABASE_ 前缀。
  // 因此服务端密钥使用自定义名称 CLUB_SERVICE_ROLE_KEY。
  const serviceKey = Deno.env.get('CLUB_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) throw new Error('Supabase 服务端密钥未配置。');
  return { url, serviceKey };
}

async function getUser(request: Request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  if (!token || !supabaseUrl) return null;
  const response = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: Deno.env.get('SUPABASE_ANON_KEY') || '', authorization: `Bearer ${token}` } });
  return response.ok ? await response.json() : null;
}

function headerPath(request: Request) {
  const value = request.headers.get('x-drive-path');
  if (!value) throw new Error('必须指定文件路径。');
  try { return decodeURIComponent(value); } catch { throw new Error('文件路径编码不合法。'); }
}

function contentLength(request: Request) {
  const raw = request.headers.get('content-length');
  if (!raw) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function emptyPermissions() {
  return {
    can_checkin: false,
    can_points: false,
    can_messages: false,
    can_invites: false,
    can_events: false,
    can_mall: false,
    can_members: false,
    can_join: false
  };
}

function permissionColumn(permission: PermissionKey) {
  return (`can_${permission}`) as 'can_checkin' | 'can_points' | 'can_messages' | 'can_invites' | 'can_events' | 'can_mall' | 'can_members' | 'can_join';
}

async function getStaffPermissionRow(userId: string) {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_staff_permissions?user_id=eq.${encodeURIComponent(userId)}&select=*&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) throw new Error('读取账号权限失败。');
  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function listSuperAdmins() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_super_admins?select=*&order=created_at.asc`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail.includes('Could not find the table') || detail.includes('relation')
      ? '超管表尚未创建，请先执行 club-super-admins-schema.sql。'
      : '读取超管名单失败。');
  }
  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

async function fetchSuperAdminByQuery(query: string) {
  const { url, serviceKey } = supabaseConfig();
  try {
    const response = await fetch(
      `${url}/rest/v1/club_super_admins?${query}&select=*&limit=1`,
      { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
    );
    // 表未创建或查询失败时返回 null，交给 isSuperAdmin 做迁移兜底，避免入口整体消失。
    if (!response.ok) return null;
    const rows = await response.json().catch(() => []);
    return Array.isArray(rows) ? rows[0] || null : null;
  } catch (_error) {
    return null;
  }
}

async function getSuperAdminRow(user: { id?: string; email?: string } | null) {
  if (!user?.id && !user?.email) return null;
  // 注意：PostgREST 的 or=() 内必须用 column.eq.value，不能写 column=eq.value。
  // 这里改成两次独立精确查询，避免 or 语法踩坑导致永远查不到超管。
  if (user.id) {
    const byId = await fetchSuperAdminByQuery(`user_id=eq.${encodeURIComponent(user.id)}`);
    if (byId) return byId;
  }
  if (typeof user.email === 'string' && user.email) {
    const byEmail = await fetchSuperAdminByQuery(`email=eq.${encodeURIComponent(user.email.toLowerCase())}`);
    if (byEmail) return byEmail;
  }
  return null;
}

function isBootstrapSuperAdminEmail(email: string) {
  return Boolean(email) && BOOTSTRAP_SUPER_ADMIN_EMAILS.has(email);
}

async function isSuperAdmin(user: { id?: string; email?: string } | null) {
  if (!user?.id && !user?.email) return false;
  const email = typeof user?.email === 'string' ? user.email.toLowerCase() : '';
  try {
    const row = await getSuperAdminRow(user);
    if (row) return true;
    // 迁移窗口兜底：
    // 1) 超管表为空时，临时放行初始超管邮箱
    // 2) 超管表尚未创建/读失败时，同样临时放行初始超管邮箱，避免管理员入口消失
    if (!isBootstrapSuperAdminEmail(email)) return false;
    try {
      const admins = await listSuperAdmins();
      if (admins.length === 0) return true;
      // 表已有数据但当前初始超管查不到时，再按邮箱兜底一次，兼容种子异常。
      return admins.some((item) => String(item?.email || '').toLowerCase() === email);
    } catch (_error) {
      return true;
    }
  } catch (_error) {
    return isBootstrapSuperAdminEmail(email);
  }
}

async function getUserAccess(user: { id?: string; email?: string } | null) {
  if (await isSuperAdmin(user)) {
    return {
      isSuperAdmin: true,
      permissions: {
        can_checkin: true,
        can_points: true,
        can_messages: true,
        can_invites: true,
        can_events: true,
        can_mall: true,
        can_members: true,
        can_join: true
      }
    };
  }
  if (!user?.id) return { isSuperAdmin: false, permissions: emptyPermissions() };
  const row = await getStaffPermissionRow(user.id);
  return {
    isSuperAdmin: false,
    permissions: {
      can_checkin: Boolean(row?.can_checkin),
      can_points: Boolean(row?.can_points),
      can_messages: Boolean(row?.can_messages),
      can_invites: Boolean(row?.can_invites),
      can_events: Boolean(row?.can_events),
      can_mall: Boolean(row?.can_mall),
      can_members: Boolean(row?.can_members),
      can_join: Boolean(row?.can_join)
    }
  };
}

async function requirePermission(user: { id?: string; email?: string } | null, permission: PermissionKey) {
  const access = await getUserAccess(user);
  if (access.isSuperAdmin || access.permissions[permissionColumn(permission)]) return access;
  throw new Error('无对应管理权限。');
}

async function requireSuperAdmin(user: { id?: string; email?: string } | null) {
  if (!(await isSuperAdmin(user))) throw new Error('仅超管可执行该操作。');
}

async function promoteSuperAdmin(
  adminUser: { id?: string; email?: string } | null,
  usernameInput: unknown,
  noteInput: unknown
) {
  await requireSuperAdmin(adminUser);
  const username = normalizeUsername(usernameInput);
  const target = await findAuthUserByUsername(username);
  const email = String(target.email || `${username}@club.local`).toLowerCase();
  if (await isSuperAdmin({ id: target.id, email })) {
    throw new Error('该账号已经是超管。');
  }
  const body = {
    user_id: target.id,
    username,
    email,
    note: asOptionalText(noteInput, 200) || '超管升级',
    granted_by: adminUser?.id || null,
    updated_at: new Date().toISOString()
  };
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_super_admins?on_conflict=user_id`,
    {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'resolution=merge-duplicates,return=representation'
      },
      body: JSON.stringify(body)
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload) || !payload[0]) {
    throw new Error((payload as { message?: string } | null)?.message || '升级超管失败。');
  }
  // 升为超管后，清理其 staff 权限行，避免状态混淆。
  await fetch(
    `${url}/rest/v1/club_staff_permissions?user_id=eq.${encodeURIComponent(target.id)}`,
    {
      method: 'DELETE',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        prefer: 'return=minimal'
      }
    }
  );
  return payload[0];
}

async function revokeSuperAdmin(
  adminUser: { id?: string; email?: string } | null,
  usernameInput: unknown
) {
  await requireSuperAdmin(adminUser);
  const username = normalizeUsername(usernameInput);
  const target = await findAuthUserByUsername(username);
  if (adminUser?.id && target.id === adminUser.id) {
    throw new Error('不能撤销自己的超管权限。');
  }
  if (!(await isSuperAdmin({ id: target.id, email: target.email || `${username}@club.local` }))) {
    throw new Error('该账号不是超管。');
  }
  const admins = await listSuperAdmins();
  if (admins.length <= 1) {
    throw new Error('至少需要保留 1 名超管。');
  }
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_super_admins?user_id=eq.${encodeURIComponent(target.id)}`,
    {
      method: 'DELETE',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        prefer: 'return=representation'
      }
    }
  );
  const payload = await response.json().catch(() => []);
  if (!response.ok || !Array.isArray(payload) || !payload.length) {
    throw new Error('撤销超管失败。');
  }
  return { ok: true, username };
}

function newInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  let code = '';
  for (let index = 0; index < bytes.length; index += 1) {
    code += alphabet[bytes[index] % alphabet.length];
    if (index === 3 || index === 7) code += '-';
  }
  return code;
}

function rpcText(value: unknown): string | null {
  if (typeof value === 'string') return value.toLowerCase();
  if (Array.isArray(value) && value.length === 1) return rpcText(value[0]);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['result', 'consume_club_invite', 'commit_club_invite', 'release_club_invite', 'status']) {
      if (key in record) return rpcText(record[key]);
    }
  }
  return null;
}

async function rpcRequest(url: string, serviceKey: string, name: string, body: Record<string, unknown>) {
  const response = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => null);
  return { response, payload };
}

// 专用下载契约：只接受 action / downloadUrl，禁止客户端指定审计身份或站点设置。
function validateMingshenDownloadPayload(payload: Record<string, unknown>, saving: boolean) {
  const allowed = saving ? ['action', 'downloadUrl'] : ['action'];
  if (Object.keys(payload).some(key => !allowed.includes(key))) throw new Error('下载配置包含不支持的字段。');
  if (!saving) return '';
  const raw = payload.downloadUrl;
  // 在 trim / URL 解析前拒绝控制字符，避免解析器悄悄吞掉换行或制表符。
  if (typeof raw !== 'string' || raw.length > 2048 || /[\u0000-\u001f\u007f-\u009f\\]/u.test(raw)) {
    throw new Error('下载链接必须是至多 2048 字符的字符串，且不能包含控制字符或反斜杠。');
  }
  const value = raw.trim();
  if (!value) return '';
  let parsed: URL;
  try { parsed = new URL(value); } catch { throw new Error('下载链接必须是 HTTPS 绝对地址。'); }
  // URL 构造器会容忍 https:host / https:///host；显式要求完整 authority。
  if (/\s/u.test(value) || !/^https:\/\/[^/\s?#]+(?:[/?#]|$)/i.test(value) || parsed.protocol !== 'https:' || !parsed.hostname ||
      parsed.username || parsed.password || value.slice(8).split(/[/?#]/, 1)[0].includes('@')) {
    throw new Error('下载链接必须是无凭据的 HTTPS 绝对地址。');
  }
  return value;
}

async function mingshenDownloadConfig(downloadUrl?: string, userId?: string) {
  const { url, serviceKey } = supabaseConfig();
  const saving = downloadUrl !== undefined;
  const { response, payload } = await rpcRequest(url, serviceKey,
    saving ? 'club_mingshen_harness_download_set' : 'club_mingshen_harness_download_get',
    saving ? { p_download_url: downloadUrl, p_updated_by: userId } : {});
  if (!response.ok || typeof payload !== 'string' || saving && payload !== downloadUrl) {
    throw new Error(saving ? '保存下载配置失败。' : '读取下载配置失败。');
  }
  return { downloadUrl: payload };
}

async function reserveInvite(url: string, serviceKey: string, inviteCode: string) {
  const { response, payload } = await rpcRequest(
    url,
    serviceKey,
    'reserve_club_invite',
    { invite_code: inviteCode.trim().toUpperCase() }
  );

  if (!response.ok) throw new Error('邀请码校验失败，请稍后重试。');

  const status = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? String((payload as Record<string, unknown>).status || '').toLowerCase()
    : rpcText(payload);

  if (status === 'invalid') throw new Error('无效邀请码。');
  if (status === 'used') throw new Error('邀请码已失效。');
  if (status === 'reserved') throw new Error('邀请码正在被其他注册请求使用，请稍后重试。');

  const token = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>).token
    : null;
  if (status !== 'reserved_ok' || typeof token !== 'string' || !token) {
    throw new Error('邀请码校验失败，请稍后重试。');
  }
  return token;
}

async function releaseInvite(url: string, serviceKey: string, token: string) {
  await rpcRequest(url, serviceKey, 'release_club_invite', {
    reservation_token_value: token
  });
}

async function assertUsernameAvailable(url: string, serviceKey: string, username: string) {
  const email = `${username.toLowerCase()}@club.local`;
  const response = await fetch(
    `${url}/auth/v1/admin/users?email=${encodeURIComponent(email)}`,
    {
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`
      }
    }
  );
  const payload = await response.json().catch(() => null);

  if (!response.ok) throw new Error('用户名校验失败，请稍后重试。');

  const users = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.users)
      ? payload.users
      : [];
  if (users.some((user: unknown) => {
    const emailValue = user && typeof user === 'object'
      ? (user as Record<string, unknown>).email
      : null;
    return typeof emailValue === 'string' && emailValue.toLowerCase() === email;
  })) {
    throw new Error('用户名已存在。');
  }
}

// 按 uuid 取 auth 用户（只用于管理页显示账号名）。
async function findAuthUserById(userId: string) {
  if (!validUuid(userId)) return null;
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
    headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` }
  });
  if (!response.ok) return null;
  const payload = await response.json().catch(() => null);
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  // GoTrue 可能直接返回用户，也可能包在 user 字段里。
  const user = record.user && typeof record.user === 'object' ? record.user as Record<string, unknown> : record;
  return typeof user.id === 'string' ? { id: user.id, email: typeof user.email === 'string' ? user.email : '' } : null;
}

async function deleteAuthUser(url: string, serviceKey: string, userId: string) {
  const response = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`
    }
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(
      payload.message ||
      payload.msg ||
      `临时账号清理失败（${response.status}）。`
    );
  }
}

async function createMember(username: unknown, password: unknown, inviteCode: unknown) {
  if (typeof username !== 'string' || !/^[A-Za-z0-9_]{3,64}$/.test(username.trim())) throw new Error('用户名只能使用 3 到 64 位字母、数字或下划线。');
  if (typeof password !== 'string' || password.length < 6) throw new Error('密码至少需要 6 位。');
  if (typeof inviteCode !== 'string' || !inviteCode.trim()) throw new Error('请输入邀请码。');

  const { url, serviceKey } = supabaseConfig();
  const normalizedUsername = username.trim().toLowerCase();
  // 重复用户名必须在预占邀请码之前停止，不能消耗邀请码。
  await assertUsernameAvailable(url, serviceKey, normalizedUsername);
  // 只有数据库原子预占成功后，才允许调用 Auth 创建用户。
  const reservationToken = await reserveInvite(url, serviceKey, inviteCode);
  let userId: string | null = null;

  try {
    const userResponse = await fetch(`${url}/auth/v1/admin/users`, {
      method: 'POST',
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ email: `${normalizedUsername}@club.local`, password, email_confirm: true, user_metadata: { username: normalizedUsername } })
    });
    const userPayload = await userResponse.json().catch(() => ({}));
    // GoTrue Admin API 直接返回 User；部分客户端封装才返回 { user: User }。
    const createdUser = userPayload?.user || userPayload;
    if (!userResponse.ok || typeof createdUser?.id !== 'string') {
      throw new Error(
        userPayload.message ||
        userPayload.msg ||
        userPayload.error_description ||
        userPayload.error ||
        '账号创建失败，用户名可能已存在。'
      );
    }

    userId = createdUser.id;
    const { response, payload } = await rpcRequest(
      url,
      serviceKey,
      'commit_club_invite',
      { reservation_token_value: reservationToken, member_id: userId }
    );
    if (!response.ok || rpcText(payload) !== 'ok') {
      throw new Error('邀请码确认失败，请稍后重试。');
    }

    return { ok: true };
  } catch (error) {
    if (userId) {
      try {
        await deleteAuthUser(url, serviceKey, userId);
      } catch (cleanupError) {
        throw new Error(
          `${cleanupError instanceof Error ? cleanupError.message : '临时账号清理失败。'} 请管理员在 Authentication → Users 中删除账号 ${userId}。`
        );
      }
    }
    await releaseInvite(url, serviceKey, reservationToken);
    throw error;
  }
}

async function createInvites(count: unknown) {
  const total = Number(count);
  if (!Number.isInteger(total) || total < 1 || total > 100) throw new Error('每次可生成 1 到 100 个邀请码。');
  const { url, serviceKey } = supabaseConfig();
  const codes: string[] = [];
  while (codes.length < total) {
    const code = newInviteCode();
    const response = await fetch(`${url}/rest/v1/club_invite_codes`, {
      method: 'POST',
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ code })
    });
    if (response.ok) codes.push(code);
    else if (response.status !== 409) throw new Error('生成邀请码失败。');
  }
  return codes;
}

async function listInvites() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_invite_codes?select=code,created_at,used_at,used_by&order=created_at.desc`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } });
  if (!response.ok) throw new Error('读取邀请码列表失败。');
  return await response.json();
}

function pointFields(memberName: unknown, memberClass: unknown, points: unknown) {
  if (typeof memberName !== 'string' || !memberName.trim() || memberName.trim().length > 40) throw new Error('社员名需要为 1 到 40 个字符。');
  if (typeof memberClass !== 'string' || !memberClass.trim() || memberClass.trim().length > 40) throw new Error('社员班级需要为 1 到 40 个字符。');
  const numericPoints = Number(points);
  if (!Number.isInteger(numericPoints) || numericPoints < 0 || numericPoints > 1000000) throw new Error('社员积分必须是 0 到 1000000 的整数。');
  return {
    member_name: memberName.trim(),
    member_class: memberClass.trim(),
    points: numericPoints
  };
}

async function listMemberPoints() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_member_points?select=id,member_name,member_class,points,updated_at&order=points.desc,member_name.asc`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) throw new Error('读取积分公示失败。');
  return await response.json();
}

// ---- 通知中心 -------------------------------------------------------------
// 通知只按 user_id 投递，读取一律经此函数投影，前端拿不到其他社员的数据。

const NOTIFICATION_KINDS = new Set(['announcement', 'event', 'signup', 'points', 'message', 'mall', 'account', 'system']);

function notificationRow(row: Record<string, unknown>) {
  return {
    id: String(row.id || ''),
    kind: NOTIFICATION_KINDS.has(String(row.kind)) ? String(row.kind) : 'system',
    title: typeof row.title === 'string' ? row.title : '',
    body: typeof row.body === 'string' ? row.body : '',
    link: typeof row.link === 'string' ? row.link : '',
    read: Boolean(row.read_at),
    created_at: row.created_at ?? null
  };
}

async function listNotifications(userId: string, limit = 50) {
  const { url, serviceKey } = supabaseConfig();
  const size = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const response = await fetch(
    `${url}/rest/v1/club_notifications?select=id,kind,title,body,link,read_at,created_at&user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=${size}`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail.includes('Could not find the table') || detail.includes('relation')
      ? '通知表尚未创建，请先执行 club-notifications-schema.sql。'
      : '读取通知失败。');
  }
  const rows = await response.json().catch(() => []);
  const notifications = Array.isArray(rows) ? rows.map(notificationRow) : [];
  // 未读数单独取一次，避免为了角标把全部历史都拉下来。
  const unreadResponse = await fetch(
    `${url}/rest/v1/club_notifications?select=id&user_id=eq.${encodeURIComponent(userId)}&read_at=is.null&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, prefer: 'count=exact' } }
  );
  const contentRange = unreadResponse.headers.get('content-range') || '';
  const total = Number(contentRange.split('/')[1]);
  return { notifications, unreadCount: Number.isFinite(total) ? total : notifications.filter(item => !item.read).length };
}

async function markNotificationsRead(userId: string, ids: unknown) {
  const { url, serviceKey } = supabaseConfig();
  const now = new Date().toISOString();
  const list = Array.isArray(ids) ? ids.filter(value => validUuid(value)) : [];
  const filter = list.length
    ? `user_id=eq.${encodeURIComponent(userId)}&id=in.(${list.map(value => encodeURIComponent(String(value))).join(',')})`
    : `user_id=eq.${encodeURIComponent(userId)}`;
  const response = await fetch(`${url}/rest/v1/club_notifications?${filter}&read_at=is.null`, {
    method: 'PATCH',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      prefer: 'return=minimal'
    },
    body: JSON.stringify({ read_at: now })
  });
  if (!response.ok) throw new Error('标记通知已读失败。');
  return { ok: true, markedAll: list.length === 0 };
}

// 事件通知的统一入口：dedupe_key 保证同一条公告对同一用户只写一次。
async function pushNotifications(
  rows: Array<{ userId: string; kind: string; title: string; body?: string; link?: string; dedupeKey?: string }>
) {
  const clean = rows.filter(row => validUuid(row.userId) && row.title.trim());
  if (!clean.length) return { inserted: 0 };
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_notifications`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      prefer: 'resolution=ignore-duplicates,return=minimal'
    },
    body: JSON.stringify(clean.map(row => ({
      user_id: row.userId,
      kind: NOTIFICATION_KINDS.has(row.kind) ? row.kind : 'system',
      title: row.title.slice(0, 160),
      body: (row.body || '').slice(0, 2000),
      link: (row.link || '').slice(0, 500),
      dedupe_key: (row.dedupeKey || '').slice(0, 200)
    })))
  });
  if (!response.ok) return { inserted: 0 };
  return { inserted: clean.length };
}

// ---- 模块启动器收藏 / 最近使用 -------------------------------------------
// 数据归属账号：所有函数都显式接收已鉴权的 user.id，前端无法指定别人的 user_id。
const LAUNCHER_MAX_FAVORITES = 24;
const LAUNCHER_MAX_RECENTS = 6;

function launcherKeyList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const key = entry.trim();
    if (!key || key.length > 200 || out.includes(key)) continue;
    out.push(key);
  }
  return out;
}

function launcherKey(value: unknown, label: string): string {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!key) throw new Error(`${label}不能为空。`);
  if (key.length > 200) throw new Error(`${label}过长。`);
  return key;
}

function launcherResult(payload: unknown): { favorites: string[]; recents: string[] } {
  const row = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : {};
  return {
    favorites: launcherKeyList(row.favorites).slice(0, LAUNCHER_MAX_FAVORITES),
    recents: launcherKeyList(row.recents).slice(0, LAUNCHER_MAX_RECENTS)
  };
}

async function getLauncherItems(userId: string) {
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'get_club_launcher_items', {
    p_user_id: userId
  });
  if (!response.ok) {
    const detail = JSON.stringify(payload || {});
    throw new Error(/Could not find the function|PGRST202|42883|does not exist|schema cache/i.test(detail)
      ? '收藏数据表尚未创建，请先执行 club-launcher-schema.sql。'
      : '读取收藏与最近使用失败。');
  }
  return launcherResult(payload);
}

// 写入后立即回读，让前端拿到权威顺序。回读失败时不假装失败：
// 数据已保存，返回 null 列表由前端保留本地结果。
async function launcherAfterWrite(userId: string) {
  try {
    return { ok: true, ...(await getLauncherItems(userId)) };
  } catch (_error) {
    return { ok: true, favorites: null, recents: null };
  }
}

async function setLauncherFavorite(userId: string, itemKey: unknown, favorite: unknown) {
  const key = launcherKey(itemKey, '收藏项');
  const { url, serviceKey } = supabaseConfig();
  const { response } = await rpcRequest(url, serviceKey, 'set_club_launcher_favorite', {
    p_user_id: userId,
    p_item_key: key,
    p_favorite: favorite !== false
  });
  if (!response.ok) throw new Error('保存收藏失败。');
  return launcherAfterWrite(userId);
}

async function pushLauncherRecent(userId: string, itemKey: unknown) {
  const key = launcherKey(itemKey, '最近使用项');
  const { url, serviceKey } = supabaseConfig();
  const { response } = await rpcRequest(url, serviceKey, 'push_club_launcher_recent', {
    p_user_id: userId,
    p_item_key: key
  });
  if (!response.ok) throw new Error('记录最近使用失败。');
  return launcherAfterWrite(userId);
}

async function clearLauncherRecents(userId: string) {
  const { url, serviceKey } = supabaseConfig();
  const { response } = await rpcRequest(url, serviceKey, 'clear_club_launcher_recents', {
    p_user_id: userId
  });
  if (!response.ok) throw new Error('清除最近使用失败。');
  return launcherAfterWrite(userId);
}

async function mergeLauncherItems(userId: string, favorites: unknown, recents: unknown) {
  const favoriteList = launcherKeyList(favorites).slice(0, LAUNCHER_MAX_FAVORITES);
  const recentList = launcherKeyList(recents).slice(0, LAUNCHER_MAX_RECENTS);
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'merge_club_launcher_items', {
    p_user_id: userId,
    p_favorites: favoriteList,
    p_recents: recentList
  });
  if (!response.ok) throw new Error('同步本机收藏失败。');
  const row = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : {};
  if (!Array.isArray(row.favorites) || !Array.isArray(row.recents)) {
    return launcherAfterWrite(userId);
  }
  return { ok: true, ...launcherResult(row) };
}

// 通知所有已绑定社团账号的社员。广播型事件（公告/活动）用它。
async function allMemberUserIds() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_member_profiles?select=user_id`, {
    headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` }
  });
  if (!response.ok) return [];
  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) ? rows.map(row => String(row.user_id || '')).filter(validUuid) : [];
}

// ---- 社员个人主页 ---------------------------------------------------------

const PROFILE_DEFAULT_SETTINGS = {
  show_points: true, show_donations: false, show_games: true, show_checkin: false, headline: ''
};

function profileSettingsRow(row: Record<string, unknown> | null) {
  if (!row) return { ...PROFILE_DEFAULT_SETTINGS };
  return {
    show_points: row.show_points !== false,
    show_donations: row.show_donations === true,
    show_games: row.show_games !== false,
    show_checkin: row.show_checkin === true,
    headline: typeof row.headline === 'string' ? row.headline : ''
  };
}

async function memberProfileSettings(userId: string) {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_member_profile_settings?select=show_points,show_donations,show_games,show_checkin,headline&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) return { exists: false, ...PROFILE_DEFAULT_SETTINGS };
  const rows = await response.json().catch(() => []);
  const row = Array.isArray(rows) && rows[0] ? rows[0] : null;
  return { exists: Boolean(row), ...profileSettingsRow(row) };
}

async function saveMemberProfileSettings(userId: string, payload: Record<string, unknown>) {
  const { url, serviceKey } = supabaseConfig();
  const headline = String(payload.headline ?? '').trim();
  if (headline.length > 80) throw new Error('个人简介最多 80 个字符。');
  const body = {
    user_id: userId,
    show_points: payload.show_points !== false,
    show_donations: payload.show_donations === true,
    show_games: payload.show_games !== false,
    show_checkin: payload.show_checkin === true,
    headline,
    updated_at: new Date().toISOString()
  };
  const response = await fetch(`${url}/rest/v1/club_member_profile_settings?on_conflict=user_id`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail.includes('Could not find the table') || detail.includes('relation')
      ? '个人主页设置表尚未创建，请先执行 club-notifications-schema.sql。'
      : '保存个人主页设置失败。');
  }
  return { exists: true, ...profileSettingsRow(body) };
}

// 只按中文姓名精确匹配（捐赠表没有成员外键），同姓名多条求和。
async function donationTotalFor(name: string) {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_donations?select=amount,donated_on&donor_name=eq.${encodeURIComponent(name)}`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) return { total: 0, count: 0, latest: null };
  const rows = await response.json().catch(() => []);
  if (!Array.isArray(rows)) return { total: 0, count: 0, latest: null };
  let total = 0;
  let latest: string | null = null;
  for (const row of rows) {
    total += Number(row.amount) || 0;
    const day = typeof row.donated_on === 'string' ? row.donated_on.slice(0, 10) : null;
    if (day && (!latest || day > latest)) latest = day;
  }
  return { total: Number(total.toFixed(2)), count: rows.length, latest };
}

// 站内三个游戏（五子棋 / 俄罗斯方块 / 贪吃蛇），不含行于无垠。
// 游戏表只存自由昵称，因此这里按昵称精确匹配，不做模糊猜测。
async function gameStatsFor(name: string) {
  const { url, serviceKey } = supabaseConfig();
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };
  const query = async (table: string, select: string) => {
    const response = await fetch(
      `${url}/rest/v1/${table}?select=${select}&nickname=eq.${encodeURIComponent(name)}&limit=1`,
      { headers }
    );
    if (!response.ok) return null;
    const rows = await response.json().catch(() => []);
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  };
  const [gomoku, tetris, tetrisVersus, snake, snakeVersus] = await Promise.all([
    query('gomoku_players', 'nickname,wins,losses,draws,total_score,total_moves'),
    query('tetris_players', 'nickname,games_played,high_score'),
    query('tetris_versus_players', 'nickname,games_played,high_score'),
    query('snake_players', 'nickname,games_played,high_score'),
    query('snake_versus_players', 'nickname,games_played,high_score')
  ]);
  return {
    gomoku: gomoku ? {
      wins: Number(gomoku.wins) || 0,
      losses: Number(gomoku.losses) || 0,
      draws: Number(gomoku.draws) || 0,
      score: Number(gomoku.total_score) || 0,
      moves: Number(gomoku.total_moves) || 0
    } : null,
    tetris: tetris ? { games: Number(tetris.games_played) || 0, high: Number(tetris.high_score) || 0 } : null,
    tetrisVersus: tetrisVersus ? { games: Number(tetrisVersus.games_played) || 0, high: Number(tetrisVersus.high_score) || 0 } : null,
    snake: snake ? { games: Number(snake.games_played) || 0, high: Number(snake.high_score) || 0 } : null,
    snakeVersus: snakeVersus ? { games: Number(snakeVersus.games_played) || 0, high: Number(snakeVersus.high_score) || 0 } : null
  };
}

async function checkinStatsFor(pointsMemberId: string, name: string) {
  const { url, serviceKey } = supabaseConfig();
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };
  const count = async (query: string) => {
    const response = await fetch(`${url}/rest/v1/${query}&limit=1`, { headers: { ...headers, prefer: 'count=exact' } });
    if (!response.ok) return 0;
    const range = response.headers.get('content-range') || '';
    const total = Number(range.split('/')[1]);
    return Number.isFinite(total) ? total : 0;
  };
  const [checkins, redemptions] = await Promise.all([
    count(`club_checkin_uses?select=id&member_name=eq.${encodeURIComponent(name)}`),
    count(`club_mall_redemptions?select=id&member_name=eq.${encodeURIComponent(name)}`)
  ]);
  return { checkins, redemptions, pointsMemberId };
}

async function publicMemberProfile(memberId: string, viewerId?: string) {
  if (!validUuid(memberId)) throw new Error('社员不存在。');
  const { url, serviceKey } = supabaseConfig();
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };

  const pointsResponse = await fetch(
    `${url}/rest/v1/club_member_points?select=id,member_name,member_class,points,updated_at&id=eq.${encodeURIComponent(memberId)}&limit=1`,
    { headers }
  );
  if (!pointsResponse.ok) throw new Error('读取社员资料失败。');
  const pointsRows = await pointsResponse.json().catch(() => []);
  const points = Array.isArray(pointsRows) && pointsRows[0] ? pointsRows[0] : null;
  if (!points) throw new Error('社员不存在。');

  const name = typeof points.member_name === 'string' ? points.member_name : '';
  const memberClass = typeof points.member_class === 'string' ? points.member_class : '';

  // 只有已绑定账号的社员才有展示开关；未绑定时只公开姓名、班级与积分。
  const profileResponse = await fetch(
    `${url}/rest/v1/club_member_profiles?select=user_id&points_member_id=eq.${encodeURIComponent(memberId)}&limit=1`,
    { headers }
  );
  const profileRows = profileResponse.ok ? await profileResponse.json().catch(() => []) : [];
  const boundUserId = Array.isArray(profileRows) && profileRows[0] ? String(profileRows[0].user_id || '') : '';
  const settings = boundUserId ? await memberProfileSettings(boundUserId) : { ...PROFILE_DEFAULT_SETTINGS, exists: false };

  const profile: Record<string, unknown> = {
    id: String(points.id),
    member_name: name,
    member_class: memberClass,
    points: Number(points.points) || 0,
    bound: Boolean(boundUserId),
    is_self: Boolean(viewerId && boundUserId && viewerId === boundUserId),
    headline: settings.headline || '',
    settings: {
      show_points: settings.show_points,
      show_donations: settings.show_donations,
      show_games: settings.show_games,
      show_checkin: settings.show_checkin
    }
  };

  if (settings.show_donations) profile.donations = await donationTotalFor(name);
  if (settings.show_games) profile.games = await gameStatsFor(name);
  if (settings.show_checkin) profile.checkin = await checkinStatsFor(memberId, name);
  return { profile };
}

// ---- 站内搜索 -------------------------------------------------------------

const SEARCH_LIMIT = 20;

function searchHit(type: string, id: string, title: string, subtitle: string, link: string) {
  return { type, id, title, subtitle, link };
}

async function searchAll(query: string) {
  const text = query.trim();
  if (!text) return { query: '', groups: [] };
  const { url, serviceKey } = supabaseConfig();
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };
  const like = `*${text.replace(/[*,()]/g, '')}*`;
  const get = async (path: string) => {
    const response = await fetch(`${url}/rest/v1/${path}`, { headers });
    if (!response.ok) return [];
    const rows = await response.json().catch(() => []);
    return Array.isArray(rows) ? rows : [];
  };

  const [announcements, events, members, products, resources] = await Promise.all([
    get(`club_announcements?select=id,title,content,category&is_published=eq.true&title=ilike.${encodeURIComponent(like)}&limit=${SEARCH_LIMIT}`),
    get(`club_events?select=id,title,summary,status,starts_at&is_published=eq.true&title=ilike.${encodeURIComponent(like)}&limit=${SEARCH_LIMIT}`),
    get(`club_member_points?select=id,member_name,member_class,points&member_name=ilike.${encodeURIComponent(like)}&limit=${SEARCH_LIMIT}`),
    get(`club_mall_products?select=id,name,description,price&name=ilike.${encodeURIComponent(like)}&limit=${SEARCH_LIMIT}`),
    Promise.resolve([])
  ]);

  const groups = [
    {
      type: 'member',
      items: members.map(row => searchHit('member', String(row.id || ''), String(row.member_name || ''),
        `${row.member_class || ''} · ${Number(row.points) || 0} 分`, `member-profile.html?id=${encodeURIComponent(String(row.id || ''))}`))
    },
    {
      type: 'announcement',
      items: announcements.map(row => searchHit('announcement', String(row.id || ''), String(row.title || ''),
        String(row.category || ''), 'events.html#announcements'))
    },
    {
      type: 'event',
      items: events.map(row => searchHit('event', String(row.id || ''), String(row.title || ''),
        `${row.status || ''}${row.starts_at ? ' · ' + String(row.starts_at).slice(0, 10) : ''}`, 'events.html#events'))
    },
    {
      type: 'product',
      items: products.map(row => searchHit('product', String(row.id || ''), String(row.name || ''),
        `${Number(row.price) || 0} 分`, 'points-mall.html'))
    },
    { type: 'resource', items: resources }
  ].filter(group => group.items.length);

  return { query: text, groups };
}

async function saveMemberPoints(id: unknown, memberName: unknown, memberClass: unknown, points: unknown) {
  const { url, serviceKey } = supabaseConfig();
  const fields = pointFields(memberName, memberClass, points);
  const isUpdate = typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
  const response = await fetch(
    isUpdate
      ? `${url}/rest/v1/club_member_points?id=eq.${encodeURIComponent(id)}`
      : `${url}/rest/v1/club_member_points`,
    {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify(fields)
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 409) throw new Error('该社员名与班级组合已存在。');
    throw new Error('保存社员积分失败。');
  }
  if (isUpdate && (!Array.isArray(payload) || payload.length !== 1)) throw new Error('未找到需要修改的社员。');
  const saved = Array.isArray(payload) ? payload[0] : payload;
  // 积分变动通知本人（未绑定账号的记录没有可投递对象，静默跳过）。
  if (saved && validUuid(saved.id)) await notifyPointsChange(saved, isUpdate ? 'update' : 'create');
  return saved;
}

async function notifyPointsChange(row: Record<string, unknown>, mode: 'create' | 'update') {
  const memberId = String(row.id || '');
  if (!validUuid(memberId)) return;
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_member_profiles?select=user_id&points_member_id=eq.${encodeURIComponent(memberId)}&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) return;
  const rows = await response.json().catch(() => []);
  const userId = Array.isArray(rows) && rows[0] ? String(rows[0].user_id || '') : '';
  if (!validUuid(userId)) return;
  const points = Number(row.points) || 0;
  await pushNotifications([{
    userId,
    kind: 'points',
    title: mode === 'create' ? '你的积分记录已建立' : '你的积分已更新',
    body: `当前积分：${points} 分`,
    link: 'member-points.html',
    // 同一积分值只提醒一次，避免重复保存造成刷屏。
    dedupeKey: `points:${memberId}:${points}:${mode}`
  }]);
}

async function deleteMemberPoints(id: unknown) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('社员记录标识不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_member_points?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=representation'
    }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('删除社员积分失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到需要删除的社员。');
}

function messageFields(memberName: unknown, memberClass: unknown, messageContent: unknown) {
  if (typeof memberName !== 'string' || !memberName.trim() || memberName.trim().length > 40) throw new Error('姓名需要为 1 到 40 个字符。');
  if (typeof memberClass !== 'string' || !memberClass.trim() || memberClass.trim().length > 40) throw new Error('班级需要为 1 到 40 个字符。');
  if (typeof messageContent !== 'string' || !messageContent.trim() || messageContent.trim().length > 1000) throw new Error('留言内容需要为 1 到 1000 个字符。');
  return {
    member_name: memberName.trim(),
    member_class: memberClass.trim(),
    message_content: messageContent.trim()
  };
}

async function listMemberMessages() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_member_messages?select=id,member_name,member_class,message_content,created_at,updated_at&order=created_at.desc`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) throw new Error('读取留言箱失败。');
  return await response.json();
}

async function createMemberMessage(memberName: unknown, memberClass: unknown, messageContent: unknown) {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_member_messages`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify(messageFields(memberName, memberClass, messageContent))
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('提交留言失败。');
  const message = Array.isArray(payload) ? payload[0] : payload;
  // 新留言提醒有留言管理权限的社员（超管 + can_messages）。
  if (message && validUuid(message.id)) await notifyMessageManagers(message);
  return message;
}

async function notifyMessageManagers(row: Record<string, unknown>) {
  const { url, serviceKey } = supabaseConfig();
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };
  const response = await fetch(
    `${url}/rest/v1/club_staff_permissions?select=user_id&can_messages=eq.true`,
    { headers }
  );
  if (!response.ok) return;
  const rows = await response.json().catch(() => []);
  const staff = Array.isArray(rows) ? rows.map(item => String(item.user_id || '')).filter(validUuid) : [];
  if (!staff.length) return;
  const name = String(row.member_name || '社员');
  const preview = String(row.message_content || '').slice(0, 60);
  await pushNotifications(staff.map(userId => ({
    userId,
    kind: 'message',
    title: `新留言：${name}`,
    body: preview,
    link: 'member-messages.html',
    dedupeKey: `message:${String(row.id || '')}`
  })));
}

async function updateMemberMessage(id: unknown, memberName: unknown, memberClass: unknown, messageContent: unknown) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('留言记录标识不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_member_messages?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify(messageFields(memberName, memberClass, messageContent))
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('修改留言失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到需要修改的留言。');
  return payload[0];
}

async function deleteMemberMessage(id: unknown) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('留言记录标识不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_member_messages?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=representation'
    }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('删除留言失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到需要删除的留言。');
}

function newCheckinCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map(byte => alphabet[byte % alphabet.length]).join('');
}

function checkinFields(points: unknown, usageMode: unknown, expiresAt: unknown) {
  const numericPoints = Number(points);
  if (!Number.isInteger(numericPoints) || numericPoints < 1 || numericPoints > 1000000) throw new Error('签到积分必须是 1 到 1000000 的整数。');
  if (usageMode !== 'global_once' && usageMode !== 'per_member_once') throw new Error('签到码用量模式不合法。');
  if (typeof expiresAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(expiresAt)) throw new Error('请选择有效的签到码有效期。');

  // datetime-local 不携带时区；所有签到时间固定按北京时间（UTC+8）解释。
  const expiry = new Date(`${expiresAt}:00+08:00`);
  if (Number.isNaN(expiry.getTime()) || expiry.getTime() <= Date.now()) throw new Error('有效期必须晚于当前时间。');
  return { points: numericPoints, usage_mode: usageMode, expires_at: expiry.toISOString() };
}

async function createCheckinCode(user: any, points: unknown, usageMode: unknown, expiresAt: unknown) {
  const { url, serviceKey } = supabaseConfig();
  const fields = checkinFields(points, usageMode, expiresAt);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = newCheckinCode();
    const response = await fetch(`${url}/rest/v1/club_checkin_codes`, {
      method: 'POST',
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ ...fields, code, created_by: user.email.toLowerCase() })
    });
    const payload = await response.json().catch(() => null);
    if (response.ok && Array.isArray(payload) && payload[0]) return payload[0];
    if (response.status !== 409) throw new Error('创建签到码失败。');
  }
  throw new Error('生成签到码失败，请重试。');
}

async function listCheckinCodes() {
  const { url, serviceKey } = supabaseConfig();
  const [codesResponse, usesResponse] = await Promise.all([
    fetch(`${url}/rest/v1/club_checkin_codes?select=id,code,points,usage_mode,expires_at,created_by,used_count,created_at&order=created_at.desc`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }),
    fetch(`${url}/rest/v1/club_checkin_uses?select=id,checkin_code_id,member_name,checked_in_email,points_awarded,used_at&order=used_at.desc`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } })
  ]);
  if (!codesResponse.ok || !usesResponse.ok) throw new Error('读取签到记录失败。');
  return { codes: await codesResponse.json(), uses: await usesResponse.json() };
}

async function listPendingCheckins() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_checkin_pending?select=id,member_name,submitted_email,created_at,club_checkin_codes(code,points)&order=created_at.desc`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } });
  if (!response.ok) throw new Error('读取待处理签到失败。');
  return await response.json();
}

async function resolvePendingCheckin(id: unknown) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('待处理记录标识不合法。');
  }

  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_checkin_pending?id=eq.${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        Prefer: 'return=representation'
      }
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('删除待处理签到失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到待处理签到。');
}

async function redeemCheckin(user: any, code: unknown, memberName: unknown) {
  if (typeof code !== 'string' || !/^[A-Za-z0-9]{6,20}$/.test(code.trim())) throw new Error('签到码格式不正确。');
  if (typeof memberName !== 'string' || !/^[一-龥]{2,20}$/.test(memberName.trim())) throw new Error('姓名必须为 2 到 20 个连续中文字符。');
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'redeem_club_checkin', {
    input_code: code.trim().toUpperCase(),
    input_name: memberName.trim(),
    input_user_id: user.id,
    input_email: user.email.toLowerCase()
  });
  if (!response.ok) throw new Error(payload?.message || payload?.hint || '签到失败，请稍后重试。');
  return payload;
}

function validUuid(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function courseMemberName(value: unknown) {
  if (typeof value !== 'string' || !/^[一-龥]{2,20}$/.test(value.trim())) throw new Error('姓名必须为 2 到 20 个连续中文字符。');
  return value.trim();
}

async function submitCourseCheckin(user: any, memberName: unknown) {
  const name = courseMemberName(memberName);
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_course_checkin_requests`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify({
      member_name: name,
      submitted_by: user.id,
      submitted_email: String(user.email || '').toLowerCase()
    })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || '课程签到提交失败。');
  return Array.isArray(payload) ? payload[0] : payload;
}

async function listCourseCheckins() {
  const { url, serviceKey } = supabaseConfig();
  const [requestsResponse, membersResponse] = await Promise.all([
    fetch(`${url}/rest/v1/club_course_checkin_requests?select=id,member_name,submitted_email,created_at&order=created_at.asc`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }),
    fetch(`${url}/rest/v1/club_member_points?select=member_name`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } })
  ]);
  if (!requestsResponse.ok || !membersResponse.ok) throw new Error('读取课程签到申请失败。');
  const requests = await requestsResponse.json();
  const members = await membersResponse.json();
  const counts = new Map<string, number>();
  for (const member of Array.isArray(members) ? members : []) counts.set(member.member_name, (counts.get(member.member_name) || 0) + 1);
  return (Array.isArray(requests) ? requests : []).map(item => ({ ...item, matching_count: counts.get(item.member_name) || 0 }));
}

async function listCourseAttendance(dateValue: unknown) {
  const date = typeof dateValue === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateValue) ? dateValue : new Date().toISOString().slice(0, 10);
  const start = `${date}T00:00:00+08:00`;
  const end = `${date}T00:00:00+08:00`;
  const { url, serviceKey } = supabaseConfig();
  const query = `?select=id,member_name,member_class,checked_in_at&checked_in_at=gte.${encodeURIComponent(start)}&checked_in_at=lt.${encodeURIComponent(new Date(new Date(end).getTime() + 86400000).toISOString())}&order=checked_in_at.asc`;
  const response = await fetch(`${url}/rest/v1/club_course_checkin_attendance${query}`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } });
  if (!response.ok) throw new Error('读取课程签到日记录失败。');
  const attendance = await response.json();
  return { date, count: Array.isArray(attendance) ? attendance.length : 0, attendance: Array.isArray(attendance) ? attendance : [] };
}

async function approveCourseCheckin(id: unknown) {
  if (!validUuid(id)) throw new Error('课程签到记录标识不合法。');
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'approve_club_course_checkin', { input_request_id: id });
  if (!response.ok) throw new Error(payload?.message || payload?.hint || '确认课程签到失败。');
  return payload;
}

async function rejectCourseCheckin(id: unknown) {
  if (!validUuid(id)) throw new Error('课程签到记录标识不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_course_checkin_requests?id=eq.${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, Prefer: 'return=representation' }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('拒绝课程签到失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到课程签到记录。');
}

async function addCourseCheckinMember(id: unknown, memberClass: unknown) {
  if (!validUuid(id)) throw new Error('课程签到记录标识不合法。');
  if (typeof memberClass !== 'string' || !memberClass.trim() || memberClass.trim().length > 40) throw new Error('班级需要为 1 到 40 个字符。');
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'add_club_course_checkin_member', { input_request_id: id, input_class: memberClass.trim() });
  if (!response.ok) throw new Error(payload?.message || payload?.hint || '添加积分榜成员失败。');
  return payload;
}

async function getMemberProfile(user: { id?: string }) {
  if (!user?.id) throw new Error('您还不是算法社社员！');
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'get_club_member_profile', {
    p_user_id: user.id
  });
  if (!response.ok) {
    throw new Error((payload as { message?: string; error?: string } | null)?.message
      || (payload as { message?: string; error?: string } | null)?.error
      || '读取社员资料失败。');
  }
  return payload;
}

async function bindMemberProfile(
  user: { id?: string; email?: string },
  memberName: unknown,
  memberClass: unknown
) {
  if (!user?.id) throw new Error('您还不是算法社社员！');
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'bind_club_member_profile', {
    p_user_id: user.id,
    p_email: user.email || '',
    p_member_name: memberName,
    p_member_class: memberClass
  });
  if (!response.ok) {
    throw new Error((payload as { message?: string; error?: string } | null)?.message
      || (payload as { message?: string; error?: string } | null)?.error
      || '绑定社员资料失败。');
  }
  return payload;
}

function normalizeThemeMode(value: unknown) {
  const mode = String(value ?? '').trim().toLowerCase();
  return mode === 'light' || mode === 'dark' || mode === 'auto' || mode === 'system' ? mode : 'auto';
}

function isMissingRpcError(payload: unknown, response?: Response) {
  const text = JSON.stringify(payload || {});
  const status = response?.status || 0;
  return status === 404
    || /Could not find the function|PGRST202|42883|does not exist|schema cache/i.test(text);
}

async function getMemberThemePreference(user: { id?: string }) {
  if (!user?.id) throw new Error('您还不是算法社社员！');
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'get_club_ui_preferences', {
    p_user_id: user.id
  });
  if (!response.ok) {
    if (isMissingRpcError(payload, response)) {
      return { theme_mode: 'auto', exists: false };
    }
    throw new Error((payload as { message?: string; error?: string } | null)?.message
      || (payload as { message?: string; error?: string } | null)?.error
      || '读取主题偏好失败。');
  }
  const row = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : {};
  return {
    theme_mode: normalizeThemeMode(row.theme_mode ?? row.themeMode),
    exists: Boolean(row.exists),
    updated_at: row.updated_at ?? null
  };
}

async function setMemberThemePreference(user: { id?: string }, themeMode: unknown) {
  if (!user?.id) throw new Error('您还不是算法社社员！');
  const mode = normalizeThemeMode(themeMode);
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'set_club_ui_theme_mode', {
    p_user_id: user.id,
    p_theme_mode: mode
  });
  if (!response.ok) {
    throw new Error((payload as { message?: string; error?: string } | null)?.message
      || (payload as { message?: string; error?: string } | null)?.error
      || '保存主题偏好失败。');
  }
  const row = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : {};
  return {
    theme_mode: normalizeThemeMode(row.theme_mode ?? mode),
    exists: true,
    updated_at: row.updated_at ?? null
  };
}


function asNonEmptyText(value: unknown, label: string, max = 200) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}不能为空。`);
  const textValue = value.trim();
  if (textValue.length > max) throw new Error(`${label}过长。`);
  return textValue;
}

function asOptionalText(value: unknown, max = 2000) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string') throw new Error('文本字段格式不正确。');
  const textValue = value.trim();
  if (textValue.length > max) throw new Error('文本字段过长。');
  return textValue;
}

function asOptionalTime(value: unknown) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw new Error('时间格式不正确。');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('时间格式不正确。');
  return date.toISOString();
}

function asBoolean(value: unknown, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

async function listStaffPermissions() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_staff_permissions?select=*&order=updated_at.desc`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) throw new Error('读取权限列表失败。');
  return await response.json();
}

async function listAppMonitorReleases() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/appmonitor_releases?select=*&order=release_date.desc,created_at.desc`, { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } });
  if (!response.ok) throw new Error('读取 APPMonitor 版本失败。');
  return await response.json();
}

async function saveAppMonitorRelease(user: { id?: string }, payload: Record<string, unknown>) {
  const version = asNonEmptyText(payload.version, '版本号', 40);
  const versionMatch = /^v(\d+)(?:\.(\d+))?$/i.exec(version);
  if (!versionMatch || Number(versionMatch[1]) < 7 || (Number(versionMatch[1]) === 7 && Number(versionMatch[2] || 0) < 5)) {
    throw new Error('这里只能管理 V7.5 及之后的版本。');
  }
  const releaseDate = asOptionalText(payload.release_date ?? payload.releaseDate, 20) || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) throw new Error('发布日期格式不正确。');
  const downloadUrl = asNonEmptyText(payload.download_url ?? payload.downloadUrl, '下载链接', 1000);
  if (!/^https?:\/\//i.test(downloadUrl)) throw new Error('下载链接必须是 http 或 https 地址。');
  const body = { version, release_date: releaseDate, intro_zh: asOptionalText(payload.intro_zh ?? payload.introZh, 5000), intro_en: asOptionalText(payload.intro_en ?? payload.introEn, 5000), download_url: downloadUrl, updated_by: user?.id || null, updated_at: new Date().toISOString() };
  const { url, serviceKey } = supabaseConfig();
  const id = typeof payload.id === 'string' && payload.id.trim() ? payload.id.trim() : '';
  const response = await fetch(id ? `${url}/rest/v1/appmonitor_releases?id=eq.${encodeURIComponent(id)}` : `${url}/rest/v1/appmonitor_releases`, { method: id ? 'PATCH' : 'POST', headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json', prefer: 'return=representation' }, body: JSON.stringify(id ? body : { ...body, created_at: new Date().toISOString() }) });
  const rows = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(rows) || !rows[0]) throw new Error('保存 APPMonitor 版本失败。');
  return rows[0];
}

async function deleteAppMonitorRelease(idInput: unknown) {
  if (typeof idInput !== 'string' || !idInput.trim()) throw new Error('缺少版本编号。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/appmonitor_releases?id=eq.${encodeURIComponent(idInput.trim())}`, { method: 'DELETE', headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, prefer: 'return=minimal' } });
  if (!response.ok) throw new Error('删除 APPMonitor 版本失败。');
  return { ok: true };
}

async function upsertStaffPermissions(
  adminUser: { id?: string },
  usernameInput: unknown,
  flags: Record<string, unknown>,
  noteInput: unknown
) {
  const username = normalizeUsername(usernameInput);
  const user = await findAuthUserByUsername(username);
  if (await isSuperAdmin({ id: user.id, email: user.email || `${username}@club.local` })) {
    throw new Error('不能修改超管账号权限。');
  }
  const body = {
    user_id: user.id,
    username,
    email: user.email || `${username}@club.local`,
    can_checkin: asBoolean(flags.can_checkin),
    can_points: asBoolean(flags.can_points),
    can_messages: asBoolean(flags.can_messages),
    can_invites: asBoolean(flags.can_invites),
    can_events: asBoolean(flags.can_events),
    can_mall: asBoolean(flags.can_mall),
    can_members: asBoolean(flags.can_members),
    can_join: asBoolean(flags.can_join),
    note: asOptionalText(noteInput, 200),
    updated_by: adminUser?.id || null,
    updated_at: new Date().toISOString()
  };
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_staff_permissions?on_conflict=user_id`,
    {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'resolution=merge-duplicates,return=representation'
      },
      body: JSON.stringify(body)
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload) || !payload[0]) {
    throw new Error((payload as { message?: string } | null)?.message || '保存权限失败。');
  }
  // 权限变更通知本人（只列出被授予的能力，不暴露其他人的权限）。
  const granted = [
    ['can_checkin', '签到管理'], ['can_points', '积分管理'], ['can_messages', '留言管理'],
    ['can_invites', '邀请码管理'], ['can_events', '活动管理'], ['can_mall', '商城管理'],
    ['can_members', '成员展示管理'], ['can_join', '报名管理']
  ].filter(([key]) => body[key as keyof typeof body] === true).map(([, label]) => label);
  await pushNotifications([{
    userId: user.id,
    kind: 'account',
    title: granted.length ? '你的管理权限已更新' : '你的管理权限已被收回',
    body: granted.length ? granted.join('、') : '如需恢复请联系社长。',
    link: 'member-center.html',
    dedupeKey: `permissions:${user.id}:${new Date().toISOString().slice(0, 10)}:${granted.join(',')}`
  }]);
  return payload[0];
}

async function deleteStaffPermissions(usernameInput: unknown) {
  const username = normalizeUsername(usernameInput);
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_staff_permissions?username=eq.${encodeURIComponent(username)}`,
    {
      method: 'DELETE',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        prefer: 'return=representation'
      }
    }
  );
  const payload = await response.json().catch(() => []);
  if (!response.ok) throw new Error('删除权限失败。');
  if (!Array.isArray(payload) || !payload.length) throw new Error('未找到该账号的权限记录。');
  return { ok: true };
}

async function listAnnouncements(adminView = false) {
  const { url, serviceKey } = supabaseConfig();
  const filter = adminView ? '' : '&is_published=eq.true';
  const response = await fetch(
    `${url}/rest/v1/club_announcements?select=*&order=is_pinned.desc,updated_at.desc${filter}`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) throw new Error('读取公告失败。');
  return await response.json();
}

async function saveAnnouncement(user: { id?: string }, payload: Record<string, unknown>) {
  const nowIso = new Date().toISOString();
  const isFeatured = asBoolean(payload.is_featured);
  const body: Record<string, unknown> = {
    title: asNonEmptyText(payload.title, '公告标题', 120),
    content: asNonEmptyText(payload.content, '公告内容', 5000),
    category: asNonEmptyText(payload.category || '社团通知', '公告分类', 40),
    is_pinned: asBoolean(payload.is_pinned),
    is_featured: isFeatured,
    is_published: asBoolean(payload.is_published, true),
    starts_at: asOptionalTime(payload.starts_at),
    ends_at: asOptionalTime(payload.ends_at),
    updated_by: user?.id || null,
    updated_at: nowIso
  };
  const { url, serviceKey } = supabaseConfig();
  if (typeof payload.id === 'string' && payload.id.trim()) {
    if (isFeatured) {
      const currentResponse = await fetch(
        `${url}/rest/v1/club_announcements?id=eq.${encodeURIComponent(payload.id.trim())}&select=is_featured,featured_push_at&limit=1`,
        { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
      );
      const currentRows = await currentResponse.json().catch(() => []);
      const current = Array.isArray(currentRows) ? currentRows[0] : null;
      if (!current?.is_featured || !current?.featured_push_at) {
        body.featured_push_at = nowIso;
      }
    }
    const response = await fetch(
      `${url}/rest/v1/club_announcements?id=eq.${encodeURIComponent(payload.id.trim())}`,
      {
        method: 'PATCH',
        headers: {
          apikey: serviceKey,
          authorization: `Bearer ${serviceKey}`,
          'content-type': 'application/json',
          prefer: 'return=representation'
        },
        body: JSON.stringify(body)
      }
    );
    const rows = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(rows) || !rows[0]) throw new Error('更新公告失败。');
    if (body.is_published) await broadcastAnnouncement(rows[0]);
    return rows[0];
  }
  if (isFeatured) body.featured_push_at = nowIso;
  const response = await fetch(`${url}/rest/v1/club_announcements`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      prefer: 'return=representation'
    },
    body: JSON.stringify({ ...body, created_by: user?.id || null })
  });
  const rows = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(rows) || !rows[0]) throw new Error('发布公告失败。');
  if (body.is_published) await broadcastAnnouncement(rows[0]);
  return rows[0];
}

// 新公告通知全体已绑定社员。dedupe_key 用公告 id + 推送时间，
// 同一公告的后续编辑不会重复打扰。
async function broadcastAnnouncement(row: Record<string, unknown>) {
  const id = String(row.id || '');
  if (!validUuid(id) || row.is_published === false) return;
  const userIds = await allMemberUserIds();
  if (!userIds.length) return;
  const stamp = String(row.featured_push_at || row.updated_at || row.created_at || '');
  await pushNotifications(userIds.map(userId => ({
    userId,
    kind: 'announcement',
    title: String(row.title || '新公告'),
    body: String(row.content || '').slice(0, 160),
    link: 'events.html#announcements',
    dedupeKey: `announcement:${id}:${stamp}`
  })));
}

async function deleteAnnouncement(idInput: unknown) {
  if (typeof idInput !== 'string' || !idInput.trim()) throw new Error('缺少公告编号。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_announcements?id=eq.${encodeURIComponent(idInput.trim())}`,
    {
      method: 'DELETE',
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, prefer: 'return=minimal' }
    }
  );
  if (!response.ok) throw new Error('删除公告失败。');
  return { ok: true };
}

async function listEvents(adminView = false) {
  const { url, serviceKey } = supabaseConfig();
  const filter = adminView ? '' : '&is_published=eq.true';
  const response = await fetch(
    `${url}/rest/v1/club_events?select=*&order=is_featured.desc,starts_at.nullslast,updated_at.desc${filter}`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) throw new Error('读取活动失败。');
  return await response.json();
}

async function saveEvent(user: { id?: string }, payload: Record<string, unknown>) {
  const limitRaw = payload.signup_limit;
  let signupLimit: number | null = null;
  if (limitRaw != null && limitRaw !== '') {
    const value = Number(limitRaw);
    if (!Number.isInteger(value) || value <= 0) throw new Error('报名人数上限必须是正整数。');
    signupLimit = value;
  }
  const nowIso = new Date().toISOString();
  const isFeatured = asBoolean(payload.is_featured);
  const body: Record<string, unknown> = {
    title: asNonEmptyText(payload.title, '活动标题', 120),
    summary: asOptionalText(payload.summary, 500),
    content: asOptionalText(payload.content, 8000),
    category: asNonEmptyText(payload.category || '活动报名', '活动分类', 40),
    status: asNonEmptyText(payload.status || '报名中', '活动状态', 20),
    location: asOptionalText(payload.location, 120),
    starts_at: asOptionalTime(payload.starts_at),
    ends_at: asOptionalTime(payload.ends_at),
    signup_deadline: asOptionalTime(payload.signup_deadline),
    allow_signup: asBoolean(payload.allow_signup, true),
    signup_limit: signupLimit,
    is_featured: isFeatured,
    is_published: asBoolean(payload.is_published, true),
    updated_by: user?.id || null,
    updated_at: nowIso
  };
  const { url, serviceKey } = supabaseConfig();
  if (typeof payload.id === 'string' && payload.id.trim()) {
    if (isFeatured) {
      const currentResponse = await fetch(
        `${url}/rest/v1/club_events?id=eq.${encodeURIComponent(payload.id.trim())}&select=is_featured,featured_push_at&limit=1`,
        { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
      );
      const currentRows = await currentResponse.json().catch(() => []);
      const current = Array.isArray(currentRows) ? currentRows[0] : null;
      if (!current?.is_featured || !current?.featured_push_at) {
        body.featured_push_at = nowIso;
      }
    }
    const response = await fetch(
      `${url}/rest/v1/club_events?id=eq.${encodeURIComponent(payload.id.trim())}`,
      {
        method: 'PATCH',
        headers: {
          apikey: serviceKey,
          authorization: `Bearer ${serviceKey}`,
          'content-type': 'application/json',
          prefer: 'return=representation'
        },
        body: JSON.stringify(body)
      }
    );
    const rows = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(rows) || !rows[0]) throw new Error('更新活动失败。');
    if (body.is_published) await broadcastEvent(rows[0]);
    return rows[0];
  }
  if (isFeatured) body.featured_push_at = nowIso;
  const response = await fetch(`${url}/rest/v1/club_events`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      prefer: 'return=representation'
    },
    body: JSON.stringify({ ...body, created_by: user?.id || null })
  });
  const rows = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(rows) || !rows[0]) throw new Error('创建活动失败。');
  if (body.is_published) await broadcastEvent(rows[0]);
  return rows[0];
}

// 新活动通知全体已绑定社员；已取消/草稿状态不打扰。
async function broadcastEvent(row: Record<string, unknown>) {
  const id = String(row.id || '');
  if (!validUuid(id) || row.is_published === false) return;
  if (row.status === '草稿' || row.status === '已取消') return;
  const userIds = await allMemberUserIds();
  if (!userIds.length) return;
  const stamp = String(row.featured_push_at || row.updated_at || row.created_at || '');
  const when = typeof row.starts_at === 'string' ? row.starts_at.slice(0, 16).replace('T', ' ') : '';
  await pushNotifications(userIds.map(userId => ({
    userId,
    kind: 'event',
    title: String(row.title || '新活动'),
    body: [String(row.summary || ''), when].filter(Boolean).join(' · ').slice(0, 160),
    link: 'events.html#events',
    dedupeKey: `event:${id}:${stamp}`
  })));
}

async function repushHomeFeatured(kindInput: unknown, idInput: unknown, user: { id?: string } | null) {
  const kind = typeof kindInput === 'string' ? kindInput.trim() : '';
  if (kind !== 'announcement' && kind !== 'event') throw new Error('推送类型无效。');
  if (typeof idInput !== 'string' || !idInput.trim()) throw new Error(kind === 'announcement' ? '缺少公告编号。' : '缺少活动编号。');
  const table = kind === 'announcement' ? 'club_announcements' : 'club_events';
  const label = kind === 'announcement' ? '公告' : '活动';
  const nowIso = new Date().toISOString();
  const { url, serviceKey } = supabaseConfig();
  const currentResponse = await fetch(
    `${url}/rest/v1/${table}?id=eq.${encodeURIComponent(idInput.trim())}&select=*&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  const currentRows = await currentResponse.json().catch(() => []);
  const current = Array.isArray(currentRows) ? currentRows[0] : null;
  if (!current) throw new Error(`未找到该${label}。`);
  if (!current.is_published) throw new Error(`仅已发布的${label}可再次推送主页。`);

  const response = await fetch(
    `${url}/rest/v1/${table}?id=eq.${encodeURIComponent(idInput.trim())}`,
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'return=representation'
      },
      body: JSON.stringify({
        is_featured: true,
        featured_push_at: nowIso,
        updated_by: user?.id || null,
        updated_at: nowIso
      })
    }
  );
  const rows = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(rows) || !rows[0]) {
    const detail = !Array.isArray(rows) && rows && typeof rows === 'object'
      ? String((rows as { message?: string; hint?: string; details?: string; error?: string }).message
        || (rows as { hint?: string }).hint
        || (rows as { details?: string }).details
        || (rows as { error?: string }).error
        || '').trim()
      : '';
    if (/featured_push_at/i.test(detail) || /column/i.test(detail)) {
      throw new Error(`再次推送${label}失败：数据库缺少 featured_push_at 字段，请先执行最新 schema SQL。`);
    }
    throw new Error(detail ? `再次推送${label}失败：${detail}` : `再次推送${label}失败。`);
  }
  return {
    item: rows[0],
    message: `已再次推送该${label}到主页。之前点过“不再提醒”的用户也会再看到一次。`
  };
}

async function deleteEvent(idInput: unknown) {
  if (typeof idInput !== 'string' || !idInput.trim()) throw new Error('缺少活动编号。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_events?id=eq.${encodeURIComponent(idInput.trim())}`,
    {
      method: 'DELETE',
      headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, prefer: 'return=minimal' }
    }
  );
  if (!response.ok) throw new Error('删除活动失败。');
  return { ok: true };
}

async function listEventSignups(eventIdInput: unknown) {
  if (typeof eventIdInput !== 'string' || !eventIdInput.trim()) throw new Error('缺少活动编号。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_event_signups?event_id=eq.${encodeURIComponent(eventIdInput.trim())}&select=*&order=created_at.desc`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) throw new Error('读取报名名单失败。');
  return await response.json();
}

async function signupEvent(
  user: { id?: string; email?: string } | null,
  eventIdInput: unknown,
  memberNameInput: unknown,
  memberClassInput: unknown,
  contactInput: unknown,
  noteInput: unknown
) {
  if (typeof eventIdInput !== 'string' || !eventIdInput.trim()) throw new Error('缺少活动编号。');
  const eventId = eventIdInput.trim();
  const memberName = asNonEmptyText(memberNameInput, '姓名', 40);
  const memberClass = asOptionalText(memberClassInput, 40);
  const contact = asOptionalText(contactInput, 80);
  const note = asOptionalText(noteInput, 300);
  const username = typeof user?.email === 'string' && user.email.includes('@')
    ? user.email.split('@')[0]
    : '';
  const { url, serviceKey } = supabaseConfig();

  const eventResponse = await fetch(
    `${url}/rest/v1/club_events?id=eq.${encodeURIComponent(eventId)}&select=*&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  const eventRows = await eventResponse.json().catch(() => []);
  const event = Array.isArray(eventRows) ? eventRows[0] : null;
  if (!event || !event.is_published) throw new Error('活动不存在或未发布。');
  if (!event.allow_signup) throw new Error('该活动未开放报名。');
  if (['已截止', '已结束', '已取消', '草稿'].includes(event.status)) {
    throw new Error(`当前活动状态为「${event.status}」，无法报名。`);
  }
  if (event.signup_deadline && new Date(event.signup_deadline).getTime() < Date.now()) {
    throw new Error('报名已截止。');
  }

  const countResponse = await fetch(
    `${url}/rest/v1/club_event_signups?event_id=eq.${encodeURIComponent(eventId)}&status=eq.${encodeURIComponent('已报名')}&select=id`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, prefer: 'count=exact' }, method: 'HEAD' }
  );
  const countHeader = countResponse.headers.get('content-range');
  const currentCount = countHeader && countHeader.includes('/')
    ? Number(countHeader.split('/')[1])
    : null;
  if (event.signup_limit && currentCount != null && currentCount >= event.signup_limit) {
    throw new Error('报名人数已满。');
  }

  const response = await fetch(`${url}/rest/v1/club_event_signups`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      prefer: 'return=representation'
    },
    body: JSON.stringify({
      event_id: eventId,
      user_id: user?.id || null,
      username,
      member_name: memberName,
      member_class: memberClass,
      contact,
      note,
      status: '已报名'
    })
  });
  const rows = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(rows) || !rows[0]) {
    const message = Array.isArray(rows) ? rows[0]?.message : rows?.message;
    if (typeof message === 'string' && message.toLowerCase().includes('duplicate')) {
      throw new Error('你已经报名过该活动。');
    }
    throw new Error(message || '报名失败。');
  }
  return rows[0];
}

async function updateEventSignupStatus(idInput: unknown, statusInput: unknown) {
  if (typeof idInput !== 'string' || !idInput.trim()) throw new Error('缺少报名编号。');
  const status = asNonEmptyText(statusInput, '报名状态', 20);
  if (!['已报名', '已取消', '已拒绝'].includes(status)) throw new Error('报名状态不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_event_signups?id=eq.${encodeURIComponent(idInput.trim())}`,
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'return=representation'
      },
      body: JSON.stringify({ status, updated_at: new Date().toISOString() })
    }
  );
  const rows = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(rows) || !rows[0]) throw new Error('更新报名状态失败。');
  const signup = rows[0];
  // 报名审核结果通知报名人（只有带 user_id 的报名才可投递）。
  const userId = String(signup.user_id || '');
  if (validUuid(userId) && (status === '已拒绝' || status === '已取消')) {
    const eventResponse = await fetch(
      `${url}/rest/v1/club_events?select=title&id=eq.${encodeURIComponent(String(signup.event_id || ''))}&limit=1`,
      { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
    );
    const eventRows = eventResponse.ok ? await eventResponse.json().catch(() => []) : [];
    const title = Array.isArray(eventRows) && eventRows[0] ? String(eventRows[0].title || '') : '';
    await pushNotifications([{
      userId,
      kind: 'signup',
      title: status === '已拒绝' ? '报名未通过' : '报名已取消',
      body: title ? `活动：${title}` : '',
      link: 'events.html#events',
      dedupeKey: `signup:${String(signup.id || '')}:${status}`
    }]);
  }
  return signup;
}

async function publicHomeFeed() {
  const [announcements, events] = await Promise.all([
    listAnnouncements(false),
    listEvents(false)
  ]);
  return {
    announcements: Array.isArray(announcements) ? announcements.slice(0, 6) : [],
    events: Array.isArray(events) ? events.slice(0, 8) : []
  };
}


async function listAuthUsersPage(url: string, serviceKey: string, page: number, perPage = 200) {
  const response = await fetch(
    `${url}/auth/v1/admin/users?page=${page}&per_page=${perPage}`,
    {
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`
      }
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      (payload && typeof payload === 'object'
        ? (payload as { message?: string; msg?: string; error?: string }).message
          || (payload as { message?: string; msg?: string; error?: string }).msg
          || (payload as { message?: string; msg?: string; error?: string }).error
        : null)
      || '读取已注册账号失败。'
    );
  }
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object' && Array.isArray((payload as { users?: unknown[] }).users)) {
    return (payload as { users: unknown[] }).users;
  }
  return [];
}

async function listAllAuthUsers() {
  const { url, serviceKey } = supabaseConfig();
  const users: Array<Record<string, unknown>> = [];
  const perPage = 200;
  for (let page = 1; page <= 50; page += 1) {
    const rows = await listAuthUsersPage(url, serviceKey, page, perPage);
    for (const item of rows) {
      if (item && typeof item === 'object') users.push(item as Record<string, unknown>);
    }
    if (rows.length < perPage) break;
  }
  return users;
}

function usernameFromAuthUser(user: Record<string, unknown>) {
  const meta = user.user_metadata && typeof user.user_metadata === 'object'
    ? user.user_metadata as Record<string, unknown>
    : null;
  const metaUsername = typeof meta?.username === 'string' ? meta.username.trim() : '';
  if (metaUsername) return metaUsername.toLowerCase();
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  if (email.endsWith('@club.local')) return email.slice(0, -'@club.local'.length);
  if (email.includes('@')) return email.split('@')[0] || email;
  return typeof user.id === 'string' ? user.id : '';
}

async function listMemberProfiles() {
  const { url, serviceKey } = supabaseConfig();
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };

  // 以 Auth 全量用户为准，再 left-join 绑定资料，避免 club_profiles 缺行导致账号漏列。
  const [authUsers, profilesResponse, accountsResponse] = await Promise.all([
    listAllAuthUsers(),
    fetch(
      `${url}/rest/v1/club_member_profiles?select=user_id,username,email,member_name,member_class,points_member_id,created_at,updated_at&order=updated_at.desc`,
      { headers }
    ),
    fetch(
      `${url}/rest/v1/club_profiles?select=id,username,created_at&order=created_at.desc`,
      { headers }
    )
  ]);

  if (!profilesResponse.ok) throw new Error('读取社员绑定资料失败。');
  const profileRowsRaw = await profilesResponse.json().catch(() => []);
  const profileRows = Array.isArray(profileRowsRaw) ? profileRowsRaw : [];
  const profileByUserId = new Map<string, Record<string, unknown>>();
  for (const item of profileRows) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (typeof row.user_id === 'string') profileByUserId.set(row.user_id, row);
  }

  const accountByUserId = new Map<string, Record<string, unknown>>();
  if (accountsResponse.ok) {
    const accountRowsRaw = await accountsResponse.json().catch(() => []);
    const accountRows = Array.isArray(accountRowsRaw) ? accountRowsRaw : [];
    for (const item of accountRows) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      if (typeof row.id === 'string') accountByUserId.set(row.id, row);
    }
  }

  const seen = new Set<string>();
  const merged: Array<Record<string, unknown>> = [];

  const pushMergedRow = (input: {
    userId: string;
    username: string;
    email: string;
    registeredAt: string | null;
    profile?: Record<string, unknown>;
  }) => {
    const profile = input.profile;
    const memberName = typeof profile?.member_name === 'string' ? profile.member_name.trim() : '';
    const memberClass = typeof profile?.member_class === 'string' ? profile.member_class.trim() : '';
    const bound = Boolean(memberName);
    merged.push({
      user_id: input.userId,
      username: input.username,
      email: input.email,
      bound,
      // 即使旧数据异常，也如实回传表内姓名/班级，避免前端误显示成全员未绑定。
      member_name: memberName || null,
      member_class: memberClass || null,
      points_member_id: bound ? (profile?.points_member_id ?? null) : null,
      created_at: profile?.created_at ?? null,
      updated_at: profile?.updated_at ?? null,
      registered_at: input.registeredAt
    });
  };

  for (const authUser of authUsers) {
    const userId = typeof authUser.id === 'string' ? authUser.id : '';
    if (!userId || seen.has(userId)) continue;
    seen.add(userId);

    const account = accountByUserId.get(userId);
    const profile = profileByUserId.get(userId);
    const username = (
      (typeof account?.username === 'string' && account.username.trim())
      || (typeof profile?.username === 'string' && profile.username.trim())
      || usernameFromAuthUser(authUser)
      || userId
    ).toLowerCase();
    const email = (
      (typeof profile?.email === 'string' && profile.email.trim())
      || (typeof authUser.email === 'string' && authUser.email.trim())
      || `${username}@club.local`
    );
    const registeredAt = (
      (typeof account?.created_at === 'string' && account.created_at)
      || (typeof authUser.created_at === 'string' && authUser.created_at)
      || null
    );

    pushMergedRow({ userId, username, email, registeredAt, profile });
  }

  // 兜底：Auth 列表漏掉时，仍并入 club_profiles 中的已注册账号。
  for (const [userId, account] of accountByUserId.entries()) {
    if (seen.has(userId)) continue;
    seen.add(userId);
    const profile = profileByUserId.get(userId);
    const username = (
      (typeof account.username === 'string' && account.username.trim())
      || (typeof profile?.username === 'string' && profile.username.trim())
      || userId
    ).toLowerCase();
    pushMergedRow({
      userId,
      username,
      email: (typeof profile?.email === 'string' && profile.email.trim()) || `${username}@club.local`,
      registeredAt: (typeof account.created_at === 'string' && account.created_at) || null,
      profile
    });
  }

  // 兜底：若前两处都漏掉某些已绑定用户，仍保证绑定资料可见。
  for (const [userId, profile] of profileByUserId.entries()) {
    if (seen.has(userId)) continue;
    seen.add(userId);
    const username = (
      (typeof profile.username === 'string' && profile.username.trim())
      || userId
    ).toLowerCase();
    pushMergedRow({
      userId,
      username,
      email: typeof profile.email === 'string' ? profile.email : `${username}@club.local`,
      registeredAt: (typeof profile.created_at === 'string' && profile.created_at) || null,
      profile
    });
  }

  merged.sort((a, b) => {
    const aBound = Boolean(a.bound);
    const bBound = Boolean(b.bound);
    if (aBound !== bBound) return aBound ? 1 : -1;
    if (!aBound && !bBound) {
      return String(b.registered_at || '').localeCompare(String(a.registered_at || ''));
    }
    return String(b.updated_at || '').localeCompare(String(a.updated_at || ''));
  });

  return merged;
}

async function adminBindMemberProfile(
  usernameInput: unknown,
  memberName: unknown,
  memberClass: unknown
) {
  const username = normalizeUsername(usernameInput);
  const target = await findAuthUserByUsername(username);
  const result = await bindMemberProfile(
    {
      id: target.id,
      email: target.email || `${username}@club.local`
    },
    memberName,
    memberClass
  );
  return {
    ...(result && typeof result === 'object' ? result as Record<string, unknown> : { bound: true }),
    message: `已更新账号 ${username} 的姓名与班级绑定。`
  };
}

function normalizeUsername(username: unknown) {
  if (typeof username !== 'string' || !/^[A-Za-z0-9_]{3,64}$/.test(username.trim())) {
    throw new Error('用户名只能使用 3 到 64 位字母、数字或下划线。');
  }
  return username.trim().toLowerCase();
}

function normalizePassword(password: unknown) {
  if (typeof password !== 'string' || password.length < 6) {
    throw new Error('密码至少需要 6 位。');
  }
  return password;
}

function bytesToHex(bytes: Uint8Array) {
  return Array.from(bytes).map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

function newResetSecret() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let secret = '';
  for (let index = 0; index < bytes.length; index += 1) {
    secret += alphabet[bytes[index] % alphabet.length];
    if (index === 3 || index === 7 || index === 11) secret += '-';
  }
  return secret;
}

async function findAuthUserByUsername(username: string) {
  const { url, serviceKey } = supabaseConfig();
  const email = `${username}@club.local`;
  const { response, payload } = await rpcRequest(url, serviceKey, 'find_club_auth_user', {
    p_email: email
  });
  if (!response.ok) throw new Error('查找账号失败，请稍后重试。');
  const rows = Array.isArray(payload) ? payload : [];
  const matched = rows[0];
  if (!matched || typeof matched !== 'object' || typeof (matched as Record<string, unknown>).id !== 'string') {
    throw new Error('账号不存在。');
  }
  return matched as { id: string; email?: string };
}

async function updateAuthPassword(userId: string, password: string) {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/auth/v1/admin/users/${userId}`, {
    method: 'PUT',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ password })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      payload.message ||
      payload.msg ||
      payload.error_description ||
      payload.error ||
      '重置密码失败。'
    );
  }
  return payload?.user || payload;
}

async function expirePasswordResets(url: string, serviceKey: string) {
  const now = new Date().toISOString();
  await fetch(
    `${url}/rest/v1/club_password_resets?status=eq.approved&expires_at=lt.${encodeURIComponent(now)}`,
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'return=minimal'
      },
      body: JSON.stringify({
        status: 'expired',
        secret_hash: null,
        updated_at: now
      })
    }
  );
}

async function requestPasswordReset(usernameInput: unknown) {
  const username = normalizeUsername(usernameInput);
  const user = await findAuthUserByUsername(username);
  const { url, serviceKey } = supabaseConfig();
  await expirePasswordResets(url, serviceKey);

  const existingPending = await fetch(
    `${url}/rest/v1/club_password_resets?user_id=eq.${encodeURIComponent(user.id)}&status=eq.pending&select=id&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  const pendingRows = await existingPending.json().catch(() => []);
  if (Array.isArray(pendingRows) && pendingRows.length) {
    return {
      ok: true,
      username,
      message: '该账号已有待处理的重置申请，请等待管理员生成秘钥。'
    };
  }

  const response = await fetch(`${url}/rest/v1/club_password_resets`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      prefer: 'return=representation'
    },
    body: JSON.stringify({
      user_id: user.id,
      username,
      email: user.email || `${username}@club.local`,
      status: 'pending',
      note: '用户提交重置申请'
    })
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      (Array.isArray(payload) ? payload[0]?.message : payload?.message) ||
      '提交重置申请失败。'
    );
  }
  return {
    ok: true,
    username,
    message: '重置申请已提交，请等待管理员生成 24 小时有效秘钥。'
  };
}

async function listPasswordResets() {
  const { url, serviceKey } = supabaseConfig();
  await expirePasswordResets(url, serviceKey);
  const response = await fetch(
    `${url}/rest/v1/club_password_resets?select=id,user_id,username,email,status,secret_hint,requested_at,approved_at,expires_at,used_at,note,updated_at&order=requested_at.desc&limit=100`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) throw new Error('读取密码重置申请失败。');
  return await response.json();
}

async function approvePasswordReset(adminUser: { id?: string }, requestId: unknown) {
  if (typeof requestId !== 'string' || !requestId.trim()) throw new Error('缺少申请编号。');
  const { url, serviceKey } = supabaseConfig();
  await expirePasswordResets(url, serviceKey);

  const currentResponse = await fetch(
    `${url}/rest/v1/club_password_resets?id=eq.${encodeURIComponent(requestId.trim())}&select=*&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  const currentRows = await currentResponse.json().catch(() => []);
  const current = Array.isArray(currentRows) ? currentRows[0] : null;
  if (!current) throw new Error('重置申请不存在。');
  if (current.status !== 'pending') throw new Error('该申请已处理，不能重复生成秘钥。');

  // 同一账号若已有未使用秘钥，先作废，保证一对一。
  await fetch(
    `${url}/rest/v1/club_password_resets?user_id=eq.${encodeURIComponent(current.user_id)}&status=eq.approved`,
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'return=minimal'
      },
      body: JSON.stringify({
        status: 'cancelled',
        secret_hash: null,
        updated_at: new Date().toISOString(),
        note: '被新的重置秘钥替换'
      })
    }
  );

  const secret = newResetSecret();
  const secretHash = await sha256Hex(secret);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const response = await fetch(
    `${url}/rest/v1/club_password_resets?id=eq.${encodeURIComponent(requestId.trim())}`,
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'return=representation'
      },
      body: JSON.stringify({
        status: 'approved',
        secret_hash: secretHash,
        secret_hint: `${secret.slice(0, 4)}****${secret.slice(-4)}`,
        approved_at: now.toISOString(),
        approved_by: adminUser?.id || null,
        expires_at: expiresAt,
        updated_at: now.toISOString(),
        note: '管理员已生成重置秘钥'
      })
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload) || !payload[0]) {
    throw new Error('生成重置秘钥失败。');
  }
  return {
    request: payload[0],
    secret,
    expiresAt,
    message: '已生成重置秘钥，请线下告知申请者。秘钥仅显示一次。'
  };
}

async function cancelPasswordReset(requestId: unknown) {
  if (typeof requestId !== 'string' || !requestId.trim()) throw new Error('缺少申请编号。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_password_resets?id=eq.${encodeURIComponent(requestId.trim())}&status=in.(pending,approved)`,
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'return=representation'
      },
      body: JSON.stringify({
        status: 'cancelled',
        secret_hash: null,
        updated_at: new Date().toISOString(),
        note: '管理员已取消'
      })
    }
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok || !Array.isArray(payload) || !payload[0]) {
    throw new Error('取消失败，申请可能已失效。');
  }
  return { ok: true, request: payload[0] };
}

async function resetPasswordWithSecret(usernameInput: unknown, secretInput: unknown, passwordInput: unknown) {
  const username = normalizeUsername(usernameInput);
  const password = normalizePassword(passwordInput);
  if (typeof secretInput !== 'string' || !secretInput.trim()) throw new Error('请输入重置秘钥。');
  const secret = secretInput.trim().toUpperCase();
  const secretHash = await sha256Hex(secret);
  const { url, serviceKey } = supabaseConfig();
  await expirePasswordResets(url, serviceKey);

  const response = await fetch(
    `${url}/rest/v1/club_password_resets?username=eq.${encodeURIComponent(username)}&status=eq.approved&select=*&order=approved_at.desc&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  const rows = await response.json().catch(() => []);
  const current = Array.isArray(rows) ? rows[0] : null;
  if (!current) throw new Error('没有可用的重置秘钥，请先申请并等待管理员生成。');
  if (!current.expires_at || new Date(current.expires_at).getTime() <= Date.now()) {
    throw new Error('重置秘钥已过期，请重新申请。');
  }
  if (current.secret_hash !== secretHash) throw new Error('重置秘钥不正确。');

  await updateAuthPassword(current.user_id, password);

  await fetch(
    `${url}/rest/v1/club_password_resets?id=eq.${encodeURIComponent(current.id)}`,
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'return=minimal'
      },
      body: JSON.stringify({
        status: 'used',
        secret_hash: null,
        used_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        note: '用户已使用秘钥重置密码'
      })
    }
  );

  return {
    ok: true,
    username,
    message: '密码已重置成功，请使用新密码登录。'
  };
}

async function adminSetPassword(usernameInput: unknown, passwordInput: unknown) {
  const username = normalizeUsername(usernameInput);
  const password = normalizePassword(passwordInput);
  const user = await findAuthUserByUsername(username);
  await updateAuthPassword(user.id, password);

  const { url, serviceKey } = supabaseConfig();
  await fetch(
    `${url}/rest/v1/club_password_resets?user_id=eq.${encodeURIComponent(user.id)}&status=in.(pending,approved)`,
    {
      method: 'PATCH',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        prefer: 'return=minimal'
      },
      body: JSON.stringify({
        status: 'cancelled',
        secret_hash: null,
        updated_at: new Date().toISOString(),
        note: '管理员已直接改密，旧申请作废'
      })
    }
  );

  return {
    ok: true,
    username,
    message: `已直接重置账号 ${username} 的密码。`
  };
}

function asNonNegativeInt(value: unknown, label: string, max = 1000000) {
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > max) {
    throw new Error(`${label}必须是 0 到 ${max} 的整数。`);
  }
  return numeric;
}

function asPositiveInt(value: unknown, label: string, max = 1000000) {
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > max) {
    throw new Error(`${label}必须是 1 到 ${max} 的整数。`);
  }
  return numeric;
}

function asOptionalImageUrl(value: unknown) {
  const text = asOptionalText(value, 500);
  if (!text) return '';
  if (!/^https?:\/\//i.test(text)) {
    throw new Error('配图请填写以 http:// 或 https:// 开头的完整图片 URL；留空表示无配图。');
  }
  return text;
}

function mallProductFields(payload: Record<string, unknown>, user: { id?: string } | null, isUpdate = false) {
  const name = asNonEmptyText(payload.name ?? payload.productName, '商品名称', 80);
  const description = asOptionalText(payload.description, 500);
  const imageUrl = asOptionalImageUrl(payload.imageUrl ?? payload.image_url);
  const price = asPositiveInt(payload.price, '兑换积分');
  const stock = asNonNegativeInt(payload.stock, '库存');
  const isListed = asBoolean(payload.isListed ?? payload.is_listed, false);
  const sortOrder = asNonNegativeInt(payload.sortOrder ?? payload.sort_order ?? 0, '排序', 100000);
  const now = new Date().toISOString();
  return {
    name,
    description,
    image_url: imageUrl,
    price,
    stock,
    is_listed: isListed,
    sort_order: sortOrder,
    updated_by: user?.id || null,
    updated_at: now,
    ...(isUpdate ? {} : { created_by: user?.id || null })
  };
}

async function listMallProducts(adminView = false) {
  const { url, serviceKey } = supabaseConfig();
  const filter = adminView ? '' : '&is_listed=eq.true&stock=gt.0';
  const response = await fetch(
    `${url}/rest/v1/club_mall_products?select=id,name,description,image_url,price,stock,is_listed,sort_order,created_at,updated_at${filter}&order=sort_order.asc,updated_at.desc`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail.includes('Could not find the table') || detail.includes('relation')
      ? '积分商城表尚未创建，请先执行 club-mall-schema.sql。'
      : '读取商品列表失败。');
  }
  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

async function saveMallProduct(user: { id?: string } | null, payload: Record<string, unknown>) {
  const { url, serviceKey } = supabaseConfig();
  const id = payload.id;
  const isUpdate = validUuid(id);
  const fields = mallProductFields(payload, user, isUpdate);
  const response = await fetch(
    isUpdate
      ? `${url}/rest/v1/club_mall_products?id=eq.${encodeURIComponent(String(id))}`
      : `${url}/rest/v1/club_mall_products`,
    {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify(fields)
    }
  );
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof result === 'object' && result && 'message' in result
      ? String((result as { message?: string }).message || '')
      : '';
    throw new Error(detail || (isUpdate ? '保存商品失败。' : '添加商品失败。'));
  }
  if (isUpdate && (!Array.isArray(result) || result.length !== 1)) throw new Error('未找到需要修改的商品。');
  return Array.isArray(result) ? result[0] : result;
}

async function deleteMallProduct(id: unknown) {
  if (!validUuid(id)) throw new Error('商品编号不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_mall_products?id=eq.${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=representation'
    }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('删除商品失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到需要删除的商品。');
  return { ok: true };
}

const DONATION_AMOUNT_LIMIT = 9999999999.99;

// 捐赠名单：金额以“分”为最小单位，避免浮点误差；日期只接受 YYYY-MM-DD。
function donationFields(payload: Record<string, unknown>, user: { id?: string } | null, isUpdate = false) {
  const donorName = asNonEmptyText(payload.donorName ?? payload.donor_name, '捐赠人姓名', 60);
  const donatedOn = asDonationDate(payload.donatedOn ?? payload.donated_on ?? payload.date);
  const amount = asDonationAmount(payload.amount ?? payload.donationAmount);
  const now = new Date().toISOString();
  return {
    donor_name: donorName,
    donated_on: donatedOn,
    amount,
    updated_by: user?.id || null,
    updated_at: now,
    ...(isUpdate ? {} : { created_by: user?.id || null })
  };
}

function asDonationDate(value: unknown) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new Error('捐赠日期必须是 YYYY-MM-DD 格式。');
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) throw new Error('捐赠日期不合法。');
  const year = Number(raw.slice(0, 4));
  if (year < 1900 || year > 2999) throw new Error('捐赠日期超出允许范围。');
  return raw;
}

function asDonationAmount(value: unknown) {
  const numeric = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  if (!Number.isFinite(numeric) || numeric <= 0) throw new Error('捐赠金额必须大于 0。');
  if (numeric > DONATION_AMOUNT_LIMIT) throw new Error('捐赠金额超出允许范围。');
  // 只保留两位小数；多余精度直接拒绝，避免静默改用户填写的金额。
  const cents = Math.round(numeric * 100);
  if (Math.abs(numeric * 100 - cents) > 1e-6) throw new Error('捐赠金额最多保留两位小数。');
  return (cents / 100).toFixed(2);
}

// 收款码：单行配置，只存图床 URL。缺行或空串都表示“暂无收款码”。
async function donationSettings() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_donation_settings?select=payment_qr_url,updated_at&id=eq.true&limit=1`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail.includes('Could not find the table') || detail.includes('relation')
      ? '捐赠收款码设置表尚未创建，请先执行 club-donations-schema.sql。'
      : '读取收款码设置失败。');
  }
  const rows = await response.json().catch(() => []);
  const row = Array.isArray(rows) ? rows[0] : null;
  return {
    payment_qr_url: row && typeof row.payment_qr_url === 'string' ? row.payment_qr_url : '',
    updated_at: row?.updated_at ?? null
  };
}

function asPaymentQrUrl(value: unknown) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  if (raw.length > 800) throw new Error('收款码 URL 过长。');
  let parsed: URL;
  try { parsed = new URL(raw); } catch { throw new Error('收款码请填写完整的 http(s) 图片 URL。'); }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('收款码请填写完整的 http(s) 图片 URL。');
  if (parsed.username || parsed.password) throw new Error('收款码 URL 不能包含账号或密码。');
  return parsed.href;
}

async function saveDonationSettings(user: { id?: string } | null, payload: Record<string, unknown>) {
  const { url, serviceKey } = supabaseConfig();
  const paymentQrUrl = asPaymentQrUrl(payload.paymentQrUrl ?? payload.payment_qr_url);
  const response = await fetch(`${url}/rest/v1/club_donation_settings?id=eq.true`, {
    method: 'PATCH',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify({ payment_qr_url: paymentQrUrl, updated_by: user?.id || null, updated_at: new Date().toISOString() })
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof result === 'object' && result && 'message' in result
      ? String((result as { message?: string }).message || '')
      : '';
    throw new Error(detail || '保存收款码失败。');
  }
  // 先执行过旧脚本时可能没有这一行；此时按键 upsert 一次。
  if (Array.isArray(result) && result.length === 0) {
    const inserted = await fetch(`${url}/rest/v1/club_donation_settings`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        Prefer: 'return=representation,resolution=merge-duplicates'
      },
      body: JSON.stringify([{ id: true, payment_qr_url: paymentQrUrl, updated_by: user?.id || null }])
    });
    const created = await inserted.json().catch(() => null);
    if (!inserted.ok) throw new Error('保存收款码失败。');
    return created && Array.isArray(created) && created[0] ? created[0] : { payment_qr_url: paymentQrUrl };
  }
  return Array.isArray(result) ? result[0] : result;
}

async function listDonations() {
  const { url, serviceKey } = supabaseConfig();
  // 默认金额从大到小；同额时较新的日期在前，再以创建时间稳定排序。
  const order = 'amount.desc,donated_on.desc,created_at.desc';
  const response = await fetch(
    `${url}/rest/v1/club_donations?select=id,donor_name,donated_on,amount,created_at,updated_at&order=${order}`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail.includes('Could not find the table') || detail.includes('relation')
      ? '捐赠名单表尚未创建，请先执行 club-donations-schema.sql。'
      : '读取捐赠名单失败。');
  }
  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) ? rows.map(donationPublicRow) : [];
}

function donationPublicRow(row: Record<string, unknown>) {
  return {
    id: String(row.id || ''),
    donor_name: typeof row.donor_name === 'string' ? row.donor_name : '',
    donated_on: typeof row.donated_on === 'string' ? row.donated_on.slice(0, 10) : '',
    // numeric 在 PostgREST 中可能以字符串返回，统一格式化成两位小数。
    amount: typeof row.amount === 'number' ? row.amount.toFixed(2) : String(row.amount ?? '0.00'),
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null
  };
}

async function saveDonation(user: { id?: string } | null, payload: Record<string, unknown>) {
  const { url, serviceKey } = supabaseConfig();
  const id = payload.id;
  const isUpdate = validUuid(id);
  const fields = donationFields(payload, user, isUpdate);
  const response = await fetch(
    isUpdate
      ? `${url}/rest/v1/club_donations?id=eq.${encodeURIComponent(String(id))}`
      : `${url}/rest/v1/club_donations`,
    {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify(fields)
    }
  );
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof result === 'object' && result && 'message' in result
      ? String((result as { message?: string }).message || '')
      : '';
    throw new Error(detail || (isUpdate ? '保存捐赠记录失败。' : '新增捐赠记录失败。'));
  }
  if (isUpdate && (!Array.isArray(result) || result.length !== 1)) throw new Error('未找到需要修改的捐赠记录。');
  return donationPublicRow(Array.isArray(result) ? result[0] : result);
}

async function deleteDonation(id: unknown) {
  if (!validUuid(id)) throw new Error('捐赠记录编号不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_donations?id=eq.${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=representation'
    }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('删除捐赠记录失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到需要删除的捐赠记录。');
  return { ok: true };
}

function showcaseMemberFields(payload: Record<string, unknown>, user: { id?: string } | null, isUpdate = false) {
  const name = asNonEmptyText(payload.name ?? payload.memberName, '姓名', 40);
  const memberClass = asOptionalText(payload.memberClass ?? payload.member_class ?? payload.grade, 80);
  const intro = asOptionalText(payload.intro ?? payload.description, 500);
  const imageUrl = asOptionalImageUrl(payload.imageUrl ?? payload.image_url ?? payload.avatarImage);
  const isVisible = asBoolean(payload.isVisible ?? payload.is_visible, true);
  const sortOrder = asNonNegativeInt(payload.sortOrder ?? payload.sort_order ?? 0, '排序', 100000);
  const now = new Date().toISOString();
  return {
    name,
    member_class: memberClass,
    intro,
    image_url: imageUrl,
    is_visible: isVisible,
    sort_order: sortOrder,
    updated_by: user?.id || null,
    updated_at: now,
    ...(isUpdate ? {} : { created_by: user?.id || null })
  };
}

async function listShowcaseMembers(adminView = false) {
  const { url, serviceKey } = supabaseConfig();
  const filter = adminView ? '' : '&is_visible=eq.true';
  const response = await fetch(
    `${url}/rest/v1/club_showcase_members?select=id,name,member_class,intro,image_url,is_visible,sort_order,created_at,updated_at${filter}&order=sort_order.asc,updated_at.desc`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail.includes('Could not find the table') || detail.includes('relation')
      ? '成员展示表尚未创建，请先执行 club-showcase-members-schema.sql。'
      : '读取成员展示列表失败。');
  }
  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

async function saveShowcaseMember(user: { id?: string } | null, payload: Record<string, unknown>) {
  const { url, serviceKey } = supabaseConfig();
  const id = payload.id;
  const isUpdate = validUuid(id);
  const fields = showcaseMemberFields(payload, user, isUpdate);
  const response = await fetch(
    isUpdate
      ? `${url}/rest/v1/club_showcase_members?id=eq.${encodeURIComponent(String(id))}`
      : `${url}/rest/v1/club_showcase_members`,
    {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify(fields)
    }
  );
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof result === 'object' && result && 'message' in result
      ? String((result as { message?: string }).message || '')
      : '';
    throw new Error(detail || (isUpdate ? '保存成员展示失败。' : '添加成员展示失败。'));
  }
  if (isUpdate && (!Array.isArray(result) || result.length !== 1)) throw new Error('未找到需要修改的成员展示。');
  return Array.isArray(result) ? result[0] : result;
}

async function deleteShowcaseMember(id: unknown) {
  if (!validUuid(id)) throw new Error('成员展示编号不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_showcase_members?id=eq.${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=representation'
    }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('删除成员展示失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到需要删除的成员展示。');
  return { ok: true };
}

const JOIN_CONTACT_TYPES = new Set(['wechat', 'phone', 'qq', 'email']);

function joinContactValue(contactType: string, value: unknown) {
  const text = asNonEmptyText(value, '联系方式', 120);
  if (contactType === 'phone' && !/^\d{6,20}$/.test(text)) {
    throw new Error('手机号格式不正确，请填写 6 到 20 位数字。');
  }
  if (contactType === 'qq' && !/^\d{5,15}$/.test(text)) {
    throw new Error('QQ 号格式不正确，请填写 5 到 15 位数字。');
  }
  if (contactType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
    throw new Error('邮箱格式不正确。');
  }
  if (contactType === 'wechat' && !/^[A-Za-z][-_A-Za-z0-9]{5,19}$/.test(text) && !/^[\u4e00-\u9fa5A-Za-z0-9_-]{2,40}$/.test(text)) {
    throw new Error('微信号格式不正确。');
  }
  return text;
}

function joinApplicationFields(payload: Record<string, unknown>) {
  const chineseName = courseMemberName(payload.chineseName ?? payload.chinese_name ?? payload.memberName ?? payload.name);
  const memberClass = asNonEmptyText(payload.memberClass ?? payload.member_class ?? payload.className, '班级', 80);
  const contactTypeRaw = asNonEmptyText(payload.contactType ?? payload.contact_type, '联系方式类型', 20).toLowerCase();
  if (!JOIN_CONTACT_TYPES.has(contactTypeRaw)) throw new Error('联系方式类型不合法。');
  const contactValue = joinContactValue(contactTypeRaw, payload.contactValue ?? payload.contact_value ?? payload.contact);
  return {
    chinese_name: chineseName,
    member_class: memberClass,
    contact_type: contactTypeRaw,
    contact_value: contactValue,
    self_intro: asOptionalText(payload.selfIntro ?? payload.self_intro, 500),
    attraction: asOptionalText(payload.attraction, 500),
    expectation: asOptionalText(payload.expectation, 500)
  };
}

async function createJoinApplication(payload: Record<string, unknown>) {
  const fields = joinApplicationFields(payload);
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_join_applications`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      'content-type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify(fields)
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof result === 'object' && result && 'message' in result
      ? String((result as { message?: string }).message || '')
      : '';
    throw new Error(
      detail.includes('Could not find the table') || detail.includes('relation')
        ? '报名表尚未创建，请先执行 club-join-applications-schema.sql。'
        : (detail || '提交报名失败。')
    );
  }
  return Array.isArray(result) ? result[0] : result;
}

async function listJoinApplications() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_join_applications?select=id,chinese_name,member_class,contact_type,contact_value,self_intro,attraction,expectation,created_at&order=created_at.desc`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail.includes('Could not find the table') || detail.includes('relation')
      ? '报名表尚未创建，请先执行 club-join-applications-schema.sql。'
      : '读取报名列表失败。');
  }
  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

async function deleteJoinApplication(id: unknown) {
  if (!validUuid(id)) throw new Error('报名记录编号不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_join_applications?id=eq.${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=representation'
    }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('删除报名记录失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到需要删除的报名记录。');
  return { ok: true };
}

async function redeemMallProduct(user: { id?: string; email?: string } | null, productId: unknown) {
  if (!user?.id) throw new Error('您还不是算法社社员！');
  if (!validUuid(productId)) throw new Error('商品编号不合法。');
  const username = typeof user.email === 'string' && user.email.includes('@')
    ? user.email.split('@')[0]
    : (typeof user.email === 'string' ? user.email : '');
  const { url, serviceKey } = supabaseConfig();
  const { response, payload } = await rpcRequest(url, serviceKey, 'redeem_club_mall_product', {
    p_user_id: user.id,
    p_username: username,
    p_product_id: productId
  });
  if (!response.ok) {
    const message = (payload as { message?: string; error?: string; hint?: string } | null)?.message
      || (payload as { message?: string; error?: string; hint?: string } | null)?.error
      || (payload as { message?: string; error?: string; hint?: string } | null)?.hint
      || '兑换失败。';
    throw new Error(message);
  }
  return payload;
}

async function listMallRedemptions() {
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(
    `${url}/rest/v1/club_mall_redemptions?select=id,product_id,product_name,product_price,user_id,username,member_name,member_class,points_spent,created_at&order=created_at.desc`,
    { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
  );
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail.includes('Could not find the table') || detail.includes('relation')
      ? '积分商城表尚未创建，请先执行 club-mall-schema.sql。'
      : '读取兑换记录失败。');
  }
  const rows = await response.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

async function deleteMallRedemption(id: unknown) {
  if (!validUuid(id)) throw new Error('兑换记录编号不合法。');
  const { url, serviceKey } = supabaseConfig();
  const response = await fetch(`${url}/rest/v1/club_mall_redemptions?id=eq.${encodeURIComponent(String(id))}`, {
    method: 'DELETE',
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      Prefer: 'return=representation'
    }
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error('标记已处理失败。');
  if (!Array.isArray(payload) || payload.length !== 1) throw new Error('未找到该兑换记录。');
  return { ok: true };
}

// Assistant semantic reads: additive, self-contained for full-source Dashboard paste.
type artcRecord = Record<string, unknown>;
type artcQuery = artcRecord & { dataset: string; order_by: string; direction: 'asc' | 'desc'; page: number; page_size: number };


const artcBoards = ['gomoku', 'tetris', 'tetris_versus', 'snake', 'snake_versus', 'platformer'];
const artcDecoder = new TextDecoder('utf-8', { fatal: true });
const artcDates = ['created_at', 'updated_at', 'starts_at', 'ends_at'];
const artcStatuses = ['草稿', '报名中', '进行中', '已截止', '已结束', '已取消'];
const artcCategories = ['社团通知', '课程安排', '比赛信息', '活动报名', '其他'];
const artcFields: Record<string, string[]> = {
  gomoku: ['nickname', 'total_score', 'wins', 'losses', 'draws', 'total_moves'],
  tetris: ['nickname', 'games_played', 'high_score'], tetris_versus: ['nickname', 'games_played', 'high_score'],
  snake: ['nickname', 'games_played', 'high_score'], snake_versus: ['nickname', 'games_played', 'high_score'],
  platformer: ['username', 'total_score'], member_points: ['member_name', 'points'],
  announcements: ['id', 'title', 'content', 'category', 'is_pinned', 'is_featured', 'is_published', ...artcDates],
  events: ['id', 'title', 'summary', 'content', 'category', 'status', 'location', 'signup_deadline', 'allow_signup', 'signup_limit', 'is_featured', 'is_published', ...artcDates]
};


// Independent club validation/projection helpers; no shared-module imports.
function artcIsRecord(value: unknown): value is artcRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}
function artcInvalid(): never { throw Object.assign(new Error('Invalid assistant read tool arguments'), { code: 'tool_arguments' }); }
function artcText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}
function artcIso(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 35 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return false;
  if (Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59) return false;
  const day = value.slice(0, 10), parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(Date.parse(value)) && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}
function artcInteger(value: unknown, signed = false): number | string | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && !Object.is(value, -0) && (signed || value >= 0) ? value : null;
  if (typeof value !== 'string' || value.length > 20 || !(signed ? /^(?:0|[1-9][0-9]*|-[1-9][0-9]*)$/ : /^(?:0|[1-9][0-9]*)$/).test(value)) return null;
  const number = BigInt(value);
  return number >= (signed ? -9223372036854775808n : 0n) && number <= 9223372036854775807n ? value : null;
}
function artcValidateQuery(input: unknown, clubOnly = false): artcQuery {
  if (!artcIsRecord(input)) artcInvalid();
  const dataset = input.dataset;
  if (typeof dataset !== 'string' || !Object.hasOwn(artcFields, dataset) || clubOnly && !['member_points', 'announcements', 'events'].includes(dataset)) artcInvalid();
  const member = dataset === 'member_points', board = artcBoards.includes(dataset);
  const extras = member ? ['member_name', 'min_points', 'max_points'] : board ? ['name', 'min_score', 'max_score'] : ['title_contains', 'category', 'status', 'date_field', 'after', 'before', 'id'];
  const allowed = ['dataset', 'order_by', 'direction', 'page', 'page_size', ...extras];
  if (Reflect.ownKeys(input).some(key => typeof key !== 'string' || !allowed.includes(key)) || ['dataset', 'order_by', 'direction', 'page', 'page_size'].some(key => !Object.hasOwn(input, key))) artcInvalid();
  if (typeof input.direction !== 'string' || !['asc', 'desc'].includes(input.direction) || !Number.isInteger(input.page) || Number(input.page) < 1 || Number(input.page) > 100 || !Number.isInteger(input.page_size) || Number(input.page_size) < 1 || Number(input.page_size) > 50) artcInvalid();
  const order = member || board ? artcFields[dataset] : ['default', ...artcDates];
  if (typeof input.order_by !== 'string' || !order.includes(input.order_by)) artcInvalid();
  for (const [key, max] of [['member_name', 40], ['name', 80], ['title_contains', 120], ['category', 40]] as const) if (Object.hasOwn(input, key) && !artcText(input[key], max)) artcInvalid();
  for (const key of ['min_points', 'max_points']) if (Object.hasOwn(input, key) && (!Number.isInteger(input[key]) || Number(input[key]) < 0 || Number(input[key]) > 1000000)) artcInvalid();
  for (const key of ['min_score', 'max_score']) if (Object.hasOwn(input, key) && (typeof input[key] !== 'string' || artcInteger(input[key], dataset.endsWith('_versus')) === null)) artcInvalid();
  for (const [min, max] of [['min_points', 'max_points'], ['min_score', 'max_score']]) if (input[min] !== undefined && input[max] !== undefined && BigInt(String(input[min])) > BigInt(String(input[max]))) artcInvalid();
  if (Object.hasOwn(input, 'category') && (typeof input.category !== 'string' || !artcCategories.includes(input.category))) artcInvalid();
  if (Object.hasOwn(input, 'status') && (dataset !== 'events' || typeof input.status !== 'string' || !artcStatuses.includes(input.status))) artcInvalid();
  if (Object.hasOwn(input, 'date_field') && (typeof input.date_field !== 'string' || !artcDates.includes(input.date_field) || !Object.hasOwn(input, 'after') && !Object.hasOwn(input, 'before'))) artcInvalid();
  for (const key of ['after', 'before']) if (Object.hasOwn(input, key) && (!artcIso(input[key]) || !Object.hasOwn(input, 'date_field'))) artcInvalid();
  if (input.after !== undefined && input.before !== undefined && Date.parse(String(input.after)) > Date.parse(String(input.before))) artcInvalid();
  if (Object.hasOwn(input, 'id') && (typeof input.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id))) artcInvalid();
  return { ...input } as artcQuery;
}
function artcLiteral(value: string) { return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`; }
// These values are closed server-side enums. Sending them unquoted avoids treating
// the quote characters as part of a literal on PostgREST deployments that do not
// enable quoted scalar parsing, while URLSearchParams still performs URL encoding.
function artcEnumLiteral(value: string) { return value; }
// Standalone eq filters receive a scalar value. URLSearchParams performs the
// required URL encoding; adding PostgREST quote characters would compare them.
function artcEqLiteral(value: string) { return value; }
function artcOrder(query: artcQuery) {
  if (query.order_by === 'default') return query.dataset === 'announcements'
    ? `is_pinned.${query.direction},updated_at.desc,id.asc`
    : `is_featured.${query.direction},starts_at.asc.nullslast,updated_at.desc,id.asc`;
  const ties = query.dataset === 'member_points' ? ['member_name', 'id'] : artcBoards.includes(query.dataset) ? query.dataset === 'platformer' ? ['username'] : ['updated_at', 'nickname'] : ['id'];
  return [`${query.order_by}.${query.direction}.nullslast`, ...ties.filter(key => key !== query.order_by).map(key => `${key}.asc`)].join(',');
}
function artcParams(query: artcQuery, duplicateProbe = false) {
  const params = new URLSearchParams({ select: artcFields[query.dataset].join(','), order: artcOrder(query), limit: String(duplicateProbe ? 2 : query.page_size + 1), offset: String(duplicateProbe ? 0 : (query.page - 1) * query.page_size) });
  if (query.dataset === 'member_points') {
    if (query.member_name !== undefined) params.set('member_name', `eq.${artcEqLiteral(String(query.member_name))}`);
    if (!duplicateProbe) {
      if (query.min_points !== undefined) params.append('points', `gte.${query.min_points}`);
      if (query.max_points !== undefined) params.append('points', `lte.${query.max_points}`);
    }
  } else if (artcBoards.includes(query.dataset)) {
    if (query.name !== undefined) params.set(query.dataset === 'platformer' ? 'username' : 'nickname', `eq.${artcEqLiteral(String(query.name))}`);
    const score = ['gomoku', 'platformer'].includes(query.dataset) ? 'total_score' : 'high_score';
    if (query.min_score !== undefined) params.append(score, `gte.${query.min_score}`);
    if (query.max_score !== undefined) params.append(score, `lte.${query.max_score}`);
  } else {
    params.set('is_published', 'eq.true');
    if (query.id !== undefined) params.set('id', `eq.${query.id}`);
    if (query.category !== undefined) params.set('category', `eq.${artcEnumLiteral(String(query.category))}`);
    if (query.status !== undefined) params.set('status', `eq.${artcEnumLiteral(String(query.status))}`);
    // A quoted, escaped POSIX regex is a literal substring. LIKE cannot represent a
    // literal * reliably because PostgREST aliases it to %, even inside quotes.
    if (query.title_contains !== undefined) {
      const literal = String(query.title_contains).replace(/[\\^$.*+?()[\]{}|]/g, char => `\\${char}`);
      params.set('title', `match.${artcLiteral(literal)}`);
    }
    if (query.after !== undefined) params.append(String(query.date_field), `gte.${query.after}`);
    if (query.before !== undefined) params.append(String(query.date_field), `lte.${query.before}`);
  }
  return params;
}
function artcPublicRow(dataset: string, raw: unknown): artcRecord {
  if (!artcIsRecord(raw)) throw new Error('row_schema');
  const output: artcRecord = {};
  for (const key of artcFields[dataset]) {
    const value = raw[key];
    if (artcBoards.includes(dataset) || dataset === 'member_points') {
      if (['member_name', 'nickname', 'username'].includes(key)) { if (!artcText(value, key === 'member_name' ? 40 : 80)) throw new Error('row_schema'); output[key] = value; }
      else { const integer = artcInteger(value, key === 'high_score' && dataset.endsWith('_versus')); if (integer === null || key === 'points' && BigInt(String(integer)) > 1000000n) throw new Error('row_schema'); output[key] = integer; }
    } else if (['is_published', 'is_pinned', 'is_featured', 'allow_signup'].includes(key)) {
      if (typeof value !== 'boolean' || key === 'is_published' && value !== true) throw new Error('row_schema'); output[key] = value;
    } else if (artcDates.includes(key) || key === 'signup_deadline') {
      if (value !== null && !artcIso(value) || ['created_at', 'updated_at'].includes(key) && value === null) throw new Error('row_schema'); output[key] = value;
    } else if (key === 'signup_limit') {
      if (value !== null && (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)) throw new Error('row_schema'); output[key] = value;
    } else {
      const max = key === 'content' ? (dataset === 'events' ? 16000 : 12000) : key === 'summary' ? 500 : key === 'category' ? 40 : key === 'status' ? 20 : key === 'id' ? 36 : 120;
      if (typeof value !== 'string' || value.length > max || ['title', 'category', 'id', 'status'].includes(key) && !value.trim()) throw new Error('row_schema');
      if (key === 'id' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) || key === 'status' && !artcStatuses.includes(value)) throw new Error('row_schema');
      output[key] = key === 'content' ? value.slice(0, 5000) : value;
    }
  }
  return output;
}


function artcAbort() { return new DOMException('The operation was aborted', 'AbortError'); }
function artcRace<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) { void pending.catch(() => undefined); return Promise.reject(artcAbort()); }
  return new Promise<T>((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(artcAbort()); };
    signal.addEventListener('abort', abort, { once: true });
    pending.then(value => { signal.removeEventListener('abort', abort); resolve(value); }, error => { signal.removeEventListener('abort', abort); reject(error); });
  });
}
function artcParse(text: string): unknown {
  // Preserve bare JSON bigint integers before JSON.parse loses precision. Strings stay untouched.
  return JSON.parse(text.replace(/"(?:[^"\\]|\\.)*"|(-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/g, (token, numeric) => {
    if (!numeric || /[.eE]/.test(token)) return token;
    const number = BigInt(token); return number > BigInt(Number.MAX_SAFE_INTEGER) || number < BigInt(Number.MIN_SAFE_INTEGER) ? JSON.stringify(token) : token;
  }));
}
async function artcRead(fetcher: typeof fetch, url: string, init: RequestInit, signal: AbortSignal): Promise<unknown> {
  const response = await artcRace(Promise.resolve().then(() => {
    if (signal.aborted) throw artcAbort();
    return fetcher(url, { ...init, redirect: 'error', signal });
  }).then(response => {
    if (signal.aborted) { void response.body?.cancel().catch(() => undefined); throw artcAbort(); } return response;
  }), signal);
  if (!response.ok) { void response.body?.cancel().catch(() => undefined); throw new Error('http'); }
  const length = response.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > 65536)) { void response.body?.cancel().catch(() => undefined); throw new Error('response_limit'); }
  if (!response.body) return artcParse('');
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const part = await artcRace(reader.read(), signal); if (part.done) break;
      size += part.value.byteLength; if (size > 65536) throw new Error('response_limit'); chunks.push(part.value);
    }
  } finally { void reader.cancel().catch(() => undefined); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return artcParse(artcDecoder.decode(bytes));
}


async function artcAssistantReadQuery(input: unknown, requestSignal: AbortSignal) {
  const query = artcValidateQuery(input, true);
  const { url, serviceKey } = supabaseConfig();
  if (url !== 'https://jgezpvmlnhycxslqbwcx.supabase.co' && url !== 'https://jgezpvmlnhycxslqbwcx.supabase.co/') throw new Error('assistant_read_unavailable');
  const base = 'https://jgezpvmlnhycxslqbwcx.supabase.co';
  const headers = { apikey: serviceKey, authorization: `Bearer ${serviceKey}` };
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 5000);
  const abort = () => controller.abort();
  requestSignal.addEventListener('abort', abort, { once: true });
  if (requestSignal.aborted) controller.abort();
  try {
    const read = (path: string, init: RequestInit = {}) => artcRead(fetch, `${base}${path}`, { ...init, headers: { ...headers, ...init.headers } }, controller.signal);
    const checkGate = async () => {
      const payload = await read('/rest/v1/rpc/club_site_service_status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const gate = Array.isArray(payload) && payload.length === 1 ? payload[0] : payload;
      if (!artcIsRecord(gate) || typeof gate.enabled !== 'boolean' || !artcIsRecord(gate.feature_settings)) throw new Error('assistant_read_unavailable');
      const feature = gate.feature_settings[query.dataset === 'member_points' ? 'points' : 'events'];
      if (feature !== undefined && (!artcIsRecord(feature) || typeof feature.enabled !== 'boolean')) throw new Error('assistant_read_unavailable');
      if (!gate.enabled || artcIsRecord(feature) && !feature.enabled) throw new Error('assistant_read_paused');
    };
    const readRows = async (probe = false) => {
      await checkGate();
      const table = query.dataset === 'member_points' ? 'club_member_points' : query.dataset === 'announcements' ? 'club_announcements' : 'club_events';
      const payload = await read(`/rest/v1/${table}?${artcParams(query, probe)}`);
      const max = probe ? 2 : query.page_size + 1;
      if (!Array.isArray(payload) || payload.length > max) throw new Error('assistant_read_unavailable');
      // Validate the lookahead too, and project again before releasing service-role rows.
      payload.forEach(row => artcPublicRow(query.dataset, row));
      return payload;
    };
    if (query.dataset === 'member_points' && query.member_name !== undefined) {
      const matches = await readRows(true);
      if (matches.length > 1) return { rows: [], has_more: false, query, ambiguous: true };
    }
    const raw = await readRows();
    const rows = raw.slice(0, query.page_size).map(row => artcPublicRow(query.dataset, row));
    // A shortened content field must not silently claim completeness at the caller.
    const contentTruncated = raw.slice(0, query.page_size).some(row => artcIsRecord(row) && typeof row.content === 'string' && row.content.length > 5000);
    return { rows, has_more: raw.length > query.page_size, query, content_truncated: contentTruncated };
  } finally { clearTimeout(timer); requestSignal.removeEventListener('abort', abort); }
}

Deno.serve(async request => {
  const isImageAction = ['image-archive', 'image-attachment'].includes(request.headers.get('x-drive-action') || '');
  if (request.method === 'OPTIONS') return new Response('ok', { headers: isImageAction ? { ...corsHeaders, 'cache-control': 'private, no-store' } : corsHeaders });
  if (!['GET', 'POST'].includes(request.method)) return isImageAction ? imageArchiveJson({ error: '只支持 POST 请求。' }, 405) : json({ error: '只支持 GET、POST 请求。' }, 405);

  try {
    const streamAction = request.headers.get('x-drive-action');
    if (streamAction === 'image-archive' || streamAction === 'image-attachment') {
      try {
        if (request.method !== 'POST') return imageArchiveJson({ error: '只支持 POST 请求。' }, 405);
        const user = await getUser(request);
        if (!user?.id) return imageArchiveJson({ error: '请先登录。' }, 401);
        return streamAction === 'image-archive' ? await imageArchiveRequest(request, user) : await imageAttachmentRequest(request, user);
      } catch {
        return imageArchiveJson({ error: '图片归档服务不可用。' }, 502);
      }
    }
    if (request.method === 'POST' && streamAction === 'upload') {
      const user = await getUser(request);
      if (!user?.id) return json({ error: '请先登录社团盘。' }, 401);
      const length = contentLength(request);
      if (length !== null && length > MAX_FILE_BYTES) return json({ error: '单个文件不能超过 100 MiB。' }, 413);
      if (!request.body) return json({ error: '上传内容不完整。' }, 400);
      try { await assertDriveQuota(user.id, length || 0); }
      catch (error) { return json({ error: error instanceof Error ? error.message : '社团盘空间不足。' }, 413); }
      const response = await webdavRequest('PUT', filePathFor(userRoot(user.id), headerPath(request)), { headers: { 'content-type': request.headers.get('x-drive-content-type') || 'application/octet-stream', ...(length === null ? {} : { 'content-length': String(length) }) }, body: request.body });
      if (!response.ok) return json({ error: `上传失败（${response.status}）。` }, 502);
      return json({ ok: true, bytes: length });
    }

    const user = request.method === 'GET' || request.method === 'POST' ? await getUser(request) : null;
    if (request.method === 'POST' && streamAction === 'chat-archive') {
      if (!user?.id) return json({ error: '请先登录。' }, 401);
      return await chatArchiveRequest(request, user);
    }
    if (request.method === 'POST' && streamAction === 'chat-attachment') {
      if (!user?.id) return json({ error: '请先登录。' }, 401);
      return await chatAttachmentRequest(request, user);
    }
    if (request.method === 'GET' && streamAction === 'download') {
      if (!user?.id) return json({ error: '请先登录社团盘。' }, 401);
      const response = await webdavRequest('GET', filePathFor(userRoot(user.id), headerPath(request)));
      if (!response.ok) return json({ error: `下载失败（${response.status}）。` }, 502);
      const length = Number(response.headers.get('content-length'));
      if (Number.isSafeInteger(length) && length > MAX_FILE_BYTES) return json({ error: '单个文件不能超过 100 MiB。' }, 413);
      if (!response.body) return json({ error: '下载内容为空。' }, 502);
      const headers = new Headers(corsHeaders);
      headers.set('content-type', response.headers.get('content-type') || 'application/octet-stream');
      if (response.headers.has('content-length')) headers.set('content-length', response.headers.get('content-length')!);
      headers.set('content-disposition', `attachment; filename="${encodeURIComponent(relativePath(headerPath(request)).pop() || 'download')}"`);
      if (Number.isSafeInteger(length)) headers.set('x-drive-bytes', String(length));
      return new Response(response.body, { status: 200, headers });
    }

    if (request.method !== 'POST') return json({ error: '请求参数不完整。' }, 400);
    const payload = await request.json().catch(() => ({}));

    if (payload.action === 'assistant_read_query') {
      if (!user?.id) return json({ error: 'Authentication required.' }, 401);
      try {
        if (!artcIsRecord(payload) || Reflect.ownKeys(payload).some(key => key !== 'action' && key !== 'query')) artcInvalid();
        return json(await artcAssistantReadQuery(payload.query, request.signal));
      } catch (artcError) {
        const artcCode = artcError instanceof Error && 'code' in artcError ? artcError.code : '';
        if (artcCode === 'tool_arguments') return json({ error: 'Invalid assistant read query.', code: 'tool_arguments' }, 400);
        return json({ error: 'Assistant read unavailable.', code: artcError instanceof Error && artcError.message === 'assistant_read_paused' ? 'paused' : 'unavailable' }, 503);
      }
    }

    if (payload.action === 'signup') return json(await createMember(payload.username, payload.password, payload.inviteCode));
    if (payload.action === 'join_application_create') {
      return json({
        application: await createJoinApplication(payload),
        message: '报名已提交，我们会尽快联系你。'
      });
    }
    if (payload.action === 'password_reset_request') {
      return json(await requestPasswordReset(payload.username));
    }
    if (payload.action === 'password_reset_with_secret') {
      return json(await resetPasswordWithSecret(payload.username, payload.secret, payload.password));
    }
    if (payload.action === 'member_points_list') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json({ members: await listMemberPoints() });
    }

    if (payload.action === 'member_profile_get') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json(await getMemberProfile(user));
    }

    if (payload.action === 'member_profile_public_get') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await publicMemberProfile(String(payload.memberId || payload.member_id || ''), user.id));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '读取社员资料失败。' }, 404);
      }
    }

    if (payload.action === 'member_profile_settings_get') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json(await memberProfileSettings(user.id));
    }

    if (payload.action === 'member_profile_settings_set') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await saveMemberProfileSettings(user.id, payload));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '保存个人主页设置失败。' }, 400);
      }
    }

    if (payload.action === 'notifications_list') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await listNotifications(user.id, payload.limit));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '读取通知失败。' }, 400);
      }
    }

    if (payload.action === 'notifications_mark_read') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await markNotificationsRead(user.id, payload.ids));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '标记通知已读失败。' }, 400);
      }
    }

    // ---- 模块启动器收藏 / 最近使用：全部要求登录，用户身份只取 token ----
    if (payload.action === 'launcher_items_get') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await getLauncherItems(user.id));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '读取收藏与最近使用失败。' }, 400);
      }
    }

    if (payload.action === 'launcher_favorite_set') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await setLauncherFavorite(user.id, payload.itemKey, payload.favorite));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '保存收藏失败。' }, 400);
      }
    }

    if (payload.action === 'launcher_recent_push') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await pushLauncherRecent(user.id, payload.itemKey));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '记录最近使用失败。' }, 400);
      }
    }

    if (payload.action === 'launcher_recents_clear') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await clearLauncherRecents(user.id));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '清除最近使用失败。' }, 400);
      }
    }

    if (payload.action === 'launcher_items_merge') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await mergeLauncherItems(user.id, payload.favorites, payload.recents));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '同步本机收藏失败。' }, 400);
      }
    }

    if (payload.action === 'search_all') {
      // 站内搜索只覆盖已发布内容，未登录也能用。
      try {
        return json(await searchAll(String(payload.query || payload.q || '')));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '搜索失败。' }, 400);
      }
    }

    if (payload.action === 'member_profile_bind') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json(await bindMemberProfile(user, payload.memberName, payload.memberClass));
    }

    if (payload.action === 'member_theme_get') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await getMemberThemePreference(user));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '读取主题偏好失败。' }, 400);
      }
    }
    if (payload.action === 'member_theme_set') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      try {
        return json(await setMemberThemePreference(user, payload.themeMode ?? payload.theme_mode));
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '保存主题偏好失败。' }, 400);
      }
    }

    if (payload.action === 'admin_member_profiles_list') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      const profiles = await listMemberProfiles();
      const boundCount = profiles.filter((item) => Boolean(item.bound)).length;
      return json({
        profiles,
        total: profiles.length,
        boundCount
      });
    }
    if (payload.action === 'admin_member_profile_bind') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await adminBindMemberProfile(payload.username, payload.memberName, payload.memberClass));
    }
    if (payload.action === 'admin_password_resets_list') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ resets: await listPasswordResets() });
    }
    if (payload.action === 'admin_password_reset_approve') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await approvePasswordReset(user, payload.requestId));
    }
    if (payload.action === 'admin_password_reset_cancel') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await cancelPasswordReset(payload.requestId));
    }
    if (payload.action === 'admin_password_set') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await adminSetPassword(payload.username, payload.password));
    }

    if (payload.action === 'staff_access_get') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json(await getUserAccess(user));
    }
    if (payload.action === 'mingshen_harness_download_get') {
      validateMingshenDownloadPayload(payload, false);
      return json(await mingshenDownloadConfig());
    }
    if (payload.action === 'admin_mingshen_harness_download_set') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      if (!user?.id) return json({ error: '请先登录。' }, 403);
      const downloadUrl = validateMingshenDownloadPayload(payload, true);
      return json(await mingshenDownloadConfig(downloadUrl, user.id));
    }
    if (payload.action === 'site_service_status') {
      const { url, serviceKey } = supabaseConfig();
      const { response, payload: result } = await rpcRequest(url, serviceKey, 'club_site_service_status', {});
      if (!response.ok) throw new Error('读取网站服务状态失败。');
      const row = Array.isArray(result) ? result[0] : result;
      return json(row || { enabled: true });
    }
    if (payload.action === 'appmonitor_releases_list') {
      return json({ releases: await listAppMonitorReleases() });
    }
    if (payload.action === 'admin_appmonitor_releases_list') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ releases: await listAppMonitorReleases() });
    }
    if (payload.action === 'admin_appmonitor_releases_save') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ release: await saveAppMonitorRelease(user, payload) });
    }
    if (payload.action === 'admin_appmonitor_releases_delete') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await deleteAppMonitorRelease(payload.id));
    }
    if (payload.action === 'admin_site_service_get' || payload.action === 'admin_site_service_set') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      const { url, serviceKey } = supabaseConfig();
      if (payload.action === 'admin_site_service_get') {
        const { response, payload: result } = await rpcRequest(url, serviceKey, 'club_site_service_status', {});
        if (!response.ok) throw new Error('读取网站服务状态失败。');
        return json(Array.isArray(result) ? (result[0] || {}) : (result || {}));
      }
      const { response, payload: result } = await rpcRequest(url, serviceKey, 'club_site_service_set', {
        p_enabled: Boolean(payload.enabled), p_random_enabled: Boolean(payload.randomEnabled), p_title_zh: payload.titleZh, p_subtitle_zh: payload.subtitleZh,
        p_title_en: payload.titleEn, p_subtitle_en: payload.subtitleEn, p_report_zh: payload.reportZh, p_report_en: payload.reportEn, p_feature_settings: payload.featureSettings || null, p_updated_by: user?.id || null,
        p_display_mode: payload.displayMode || null
      });
      if (!response.ok) throw new Error('保存网站服务状态失败。');
      // 先把结果返回给管理页，再尽力广播给其它在线页面；广播失败不算保存失败。
      const broadcast = await broadcastServiceChange();
      return json({ ok: Array.isArray(result) ? result[0] : result, broadcast });
    }
    if (payload.action === 'admin_error_pages_get') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      const { url, serviceKey } = supabaseConfig();
      const response = await fetch(`${url}/rest/v1/rpc/club_error_pages_get`, {
        method: 'POST',
        headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' },
        body: '{}'
      });
      if (!response.ok) return json({ error: '读取故障页内容失败。' }, 400);
      return json({ pages: await response.json().catch(() => []) });
    }
    if (payload.action === 'admin_error_pages_set') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      const code = Number(payload.code);
      if (![502, 503, 404].includes(code)) return json({ error: '只支持 502 / 503 / 404。' }, 400);
      const { url, serviceKey } = supabaseConfig();
      const { response } = await rpcRequest(url, serviceKey, 'club_error_pages_set', {
        p_code: code,
        p_title_zh: payload.titleZh || '', p_title_en: payload.titleEn || '',
        p_subtitle_zh: payload.subtitleZh || '', p_subtitle_en: payload.subtitleEn || '',
        p_body_zh: payload.bodyZh || '', p_body_en: payload.bodyEn || '',
        p_action_label_zh: payload.actionLabelZh || '', p_action_label_en: payload.actionLabelEn || '',
        p_action_href: payload.actionHref || '',
        p_updated_by: user?.id || null
      });
      if (!response.ok) return json({ error: '保存故障页内容失败。' }, 400);
      return json({ ok: true });
    }
    if (payload.action === 'admin_error_pages_reset') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      const code = Number(payload.code);
      if (![502, 503, 404].includes(code)) return json({ error: '只支持 502 / 503 / 404。' }, 400);
      const { url, serviceKey } = supabaseConfig();
      const { response } = await rpcRequest(url, serviceKey, 'club_error_pages_reset', { p_code: code });
      if (!response.ok) return json({ error: '恢复默认失败。' }, 400);
      return json({ ok: true });
    }

    if (payload.action === 'admin_staff_permissions_list') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ permissions: await listStaffPermissions() });
    }
    if (payload.action === 'admin_staff_permissions_save') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({
        permission: await upsertStaffPermissions(user, payload.username, {
          can_checkin: payload.can_checkin,
          can_points: payload.can_points,
          can_messages: payload.can_messages,
          can_invites: payload.can_invites,
          can_events: payload.can_events,
          can_mall: payload.can_mall,
          can_members: payload.can_members,
          can_join: payload.can_join
        }, payload.note)
      });
    }
    if (payload.action === 'admin_staff_permissions_delete') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await deleteStaffPermissions(payload.username));
    }
    if (payload.action === 'admin_super_admins_list') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ superAdmins: await listSuperAdmins() });
    }
    if (payload.action === 'admin_super_admins_promote') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({
        superAdmin: await promoteSuperAdmin(user, payload.username, payload.note),
        message: '已升级为超管。'
      });
    }
    if (payload.action === 'admin_super_admins_revoke') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({
        ...(await revokeSuperAdmin(user, payload.username)),
        message: '已撤销超管权限。'
      });
    }
    if (payload.action === 'public_home_feed') {
      return json(await publicHomeFeed());
    }
    if (payload.action === 'announcements_list') {
      return json({ announcements: await listAnnouncements(false) });
    }
    if (payload.action === 'events_list') {
      return json({ events: await listEvents(false) });
    }
    if (payload.action === 'event_signup') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json({
        signup: await signupEvent(
          user,
          payload.eventId,
          payload.memberName,
          payload.memberClass,
          payload.contact,
          payload.note
        )
      });
    }
    if (payload.action === 'admin_announcements_list') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ announcements: await listAnnouncements(true) });
    }
    if (payload.action === 'admin_announcements_save') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ announcement: await saveAnnouncement(user, payload) });
    }
    if (payload.action === 'admin_announcements_delete') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await deleteAnnouncement(payload.id));
    }
    if (payload.action === 'admin_announcements_repush_home') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await repushHomeFeatured('announcement', payload.id, user));
    }
    if (payload.action === 'admin_events_list') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ events: await listEvents(true) });
    }
    if (payload.action === 'admin_events_save') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ event: await saveEvent(user, payload) });
    }
    if (payload.action === 'admin_events_delete') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await deleteEvent(payload.id));
    }
    if (payload.action === 'admin_events_repush_home') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await repushHomeFeatured('event', payload.id, user));
    }
    if (payload.action === 'admin_event_signups_list') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ signups: await listEventSignups(payload.eventId) });
    }
    if (payload.action === 'admin_event_signup_update') {
      try { await requirePermission(user, 'events'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ signup: await updateEventSignupStatus(payload.id, payload.status) });
    }

    if (payload.action === 'mall_products_list') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json({ products: await listMallProducts(false) });
    }
    if (payload.action === 'mall_redeem') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json(await redeemMallProduct(user, payload.productId ?? payload.id));
    }
    if (payload.action === 'admin_mall_products_list') {
      try { await requirePermission(user, 'mall'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ products: await listMallProducts(true) });
    }
    if (payload.action === 'admin_mall_products_save') {
      try { await requirePermission(user, 'mall'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ product: await saveMallProduct(user, payload) });
    }
    if (payload.action === 'admin_mall_products_delete') {
      try { await requirePermission(user, 'mall'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await deleteMallProduct(payload.id));
    }
    if (payload.action === 'admin_mall_redemptions_list') {
      try { await requirePermission(user, 'mall'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ redemptions: await listMallRedemptions() });
    }
    if (payload.action === 'admin_mall_redemption_delete') {
      try { await requirePermission(user, 'mall'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await deleteMallRedemption(payload.id));
    }

    if (payload.action === 'showcase_members_list') {
      try {
        return json({ members: await listShowcaseMembers(false) });
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '读取成员展示失败。' }, 500);
      }
    }
    if (payload.action === 'admin_showcase_members_list') {
      try { await requirePermission(user, 'members'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ members: await listShowcaseMembers(true) });
    }
    if (payload.action === 'admin_showcase_members_save') {
      try { await requirePermission(user, 'members'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ member: await saveShowcaseMember(user, payload) });
    }
    if (payload.action === 'admin_showcase_members_delete') {
      try { await requirePermission(user, 'members'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await deleteShowcaseMember(payload.id));
    }

    if (payload.action === 'donations_list') {
      // 已登录社员只读；金额与收款码都不对外公开给未登录访客。
      if (!user?.id) return json({ error: '请先登录。' }, 401);
      const [donations, settings] = await Promise.all([listDonations(), donationSettings()]);
      return json({ donations, settings });
    }
    if (payload.action === 'admin_donations_list') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      const [donations, settings] = await Promise.all([listDonations(), donationSettings()]);
      return json({ donations, settings });
    }
    if (payload.action === 'admin_donations_save') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ donation: await saveDonation(user, payload) });
    }
    if (payload.action === 'admin_donation_settings_save') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ settings: await saveDonationSettings(user, payload) });
    }
    if (payload.action === 'drive_quota_get') {
      // 普通社员只能看自己的用量；超管可传 userId 查别人。
      if (!user?.id) return json({ error: '请先登录社团盘。' }, 401);
      let target = user.id;
      if (payload.username) {
        try {
          const found = await findAuthUserByUsername(String(payload.username).trim().toLowerCase());
          target = found.id;
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : '账号不存在。' }, 400);
        }
      } else if (payload.userId && String(payload.userId) !== user.id) {
        try { await requireSuperAdmin(user); } catch { return json({ error: '无权限查看其他用户的社团盘用量。' }, 403); }
        target = String(payload.userId);
      }
      try {
        return json({ quota: await driveUsageFor(target), userId: target });
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : '读取社团盘用量失败。' }, 400);
      }
    }

    if (payload.action === 'admin_drive_members') {
      // 配额管理页的成员下拉：只返回账号名 + 中文姓名，不含邮箱等隐私字段。
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      const { url, serviceKey } = supabaseConfig();
      const response = await fetch(
        `${url}/rest/v1/club_member_profiles?select=user_id,username,member_name&order=username.asc&limit=1000`,
        { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
      );
      if (!response.ok) return json({ error: '读取社员列表失败。' }, 400);
      const rows = await response.json().catch(() => []);
      const list = (Array.isArray(rows) ? rows : []).map((row: Record<string, unknown>) => ({
        userId: typeof row.user_id === 'string' ? row.user_id : '',
        username: typeof row.username === 'string' ? row.username : '',
        memberName: typeof row.member_name === 'string' ? row.member_name : ''
      })).filter(row => row.userId && row.username);
      return json({ members: list });
    }

    if (payload.action === 'admin_drive_quota_list') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      const { url, serviceKey } = supabaseConfig();
      const response = await fetch(
        `${url}/rest/v1/club_drive_quotas?select=user_id,max_bytes,note,updated_at&order=user_id.nullsfirst`,
        { headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
      );
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        return json({ error: detail.includes('Could not find the table') || detail.includes('relation')
          ? '社团盘配额表尚未创建，请先执行 club-drive-quota-schema.sql。'
          : '读取配额列表失败。' }, 400);
      }
      const rows = await response.json().catch(() => []);
      const quotas = Array.isArray(rows) ? rows : [];
      // 补上账号名，便于管理页显示与按名查找；查不到就留空。
      const resolved = await Promise.all(quotas.map(async row => {
        const record = row as Record<string, unknown>;
        let username = '';
        if (record.user_id) {
          try {
            const found = await findAuthUserById(String(record.user_id));
            username = found?.email ? String(found.email).split('@')[0] : '';
          } catch { username = ''; }
        }
        return { ...record, username };
      }));
      return json({ quotas: resolved });
    }

    if (payload.action === 'admin_drive_quota_set') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      let targetId = payload.userId ? String(payload.userId) : null;
      // 管理页允许直接填账号名；这里统一解析成 uuid。
      if (!targetId && payload.username) {
        try { targetId = (await findAuthUserByUsername(String(payload.username).trim().toLowerCase())).id; }
        catch (error) { return json({ error: error instanceof Error ? error.message : '账号不存在。' }, 400); }
      }
      if (targetId && !validUuid(targetId)) return json({ error: '用户标识不合法。' }, 400);
      const maxBytes = Number(payload.maxBytes);
      // -1 是「禁止使用」哨兵值；其余必须是非负整数。
      if (!Number.isSafeInteger(maxBytes) || maxBytes < -1) return json({ error: '容量上限必须 ≥ -1（-1 表示禁止使用）。' }, 400);
      const { url, serviceKey } = supabaseConfig();
      const { response, payload: result } = await rpcRequest(url, serviceKey, 'set_club_drive_quota', {
        p_user_id: targetId,
        p_max_bytes: maxBytes,
        p_note: String(payload.note || ''),
        p_updated_by: user?.id || null
      });
      if (!response.ok) {
        const row = (result || {}) as Record<string, unknown>;
        return json({ error: String(row.message || row.error || '保存配额失败。') }, 400);
      }
      return json({ quota: result });
    }

    if (payload.action === 'admin_drive_quota_clear') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      let targetId = payload.userId ? String(payload.userId) : null;
      if (!targetId && payload.username) {
        try { targetId = (await findAuthUserByUsername(String(payload.username).trim().toLowerCase())).id; }
        catch (error) { return json({ error: error instanceof Error ? error.message : '账号不存在。' }, 400); }
      }
      if (!validUuid(targetId)) return json({ error: '用户标识不合法。' }, 400);
      const { url, serviceKey } = supabaseConfig();
      const { response, payload: result } = await rpcRequest(url, serviceKey, 'clear_club_drive_quota', { p_user_id: targetId });
      if (!response.ok) return json({ error: '清除配额失败。' }, 400);
      return json({ quota: result });
    }

    if (payload.action === 'admin_donations_delete') {
      try { await requireSuperAdmin(user); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await deleteDonation(payload.id));
    }

    if (payload.action === 'admin_join_applications_list') {
      try { await requirePermission(user, 'join'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ applications: await listJoinApplications() });
    }
    if (payload.action === 'admin_join_applications_delete') {
      try { await requirePermission(user, 'join'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await deleteJoinApplication(payload.id));
    }

    if (payload.action === 'member_messages_list') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json({ messages: await listMemberMessages() });
    }
    if (payload.action === 'member_messages_create') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json({ message: await createMemberMessage(payload.memberName, payload.memberClass, payload.messageContent) });
    }
    if (payload.action === 'member_checkin') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json({ result: await redeemCheckin(user, payload.code, payload.memberName) });
    }
    if (payload.action === 'member_course_checkin') {
      if (!user?.id) return json({ error: '您还不是算法社社员！' }, 401);
      return json({ request: await submitCourseCheckin(user, payload.memberName) });
    }
    if (!user?.id) return json({ error: '请先登录社团盘。' }, 401);

    if (payload.action === 'admin_generate_invites') {
      try { await requirePermission(user, 'invites'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ codes: await createInvites(payload.count) });
    }
    if (payload.action === 'admin_list_invites') {
      try { await requirePermission(user, 'invites'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ invites: await listInvites() });
    }
    if (payload.action === 'admin_member_points_save') {
      try { await requirePermission(user, 'points'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ member: await saveMemberPoints(payload.id, payload.memberName, payload.memberClass, payload.points) });
    }
    if (payload.action === 'admin_member_points_delete') {
      try { await requirePermission(user, 'points'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      await deleteMemberPoints(payload.id);
      return json({ ok: true });
    }
    if (payload.action === 'admin_member_messages_update') {
      try { await requirePermission(user, 'messages'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ message: await updateMemberMessage(payload.id, payload.memberName, payload.memberClass, payload.messageContent) });
    }
    if (payload.action === 'admin_member_messages_delete') {
      try { await requirePermission(user, 'messages'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      await deleteMemberMessage(payload.id);
      return json({ ok: true });
    }
    if (payload.action === 'admin_checkin_create') {
      try { await requirePermission(user, 'checkin'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ checkinCode: await createCheckinCode(user, payload.points, payload.usageMode, payload.expiresAt) });
    }
    if (payload.action === 'admin_checkin_list') {
      try { await requirePermission(user, 'checkin'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await listCheckinCodes());
    }
    if (payload.action === 'admin_checkin_pending_list') {
      try { await requirePermission(user, 'checkin'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ pending: await listPendingCheckins() });
    }
    if (payload.action === 'admin_checkin_pending_resolve') {
      try { await requirePermission(user, 'checkin'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      await resolvePendingCheckin(payload.id);
      return json({ ok: true });
    }
    if (payload.action === 'admin_course_checkin_list') {
      try { await requirePermission(user, 'checkin'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ requests: await listCourseCheckins() });
    }
    if (payload.action === 'admin_course_attendance_list') {
      try { await requirePermission(user, 'checkin'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json(await listCourseAttendance(payload.date));
    }
    if (payload.action === 'admin_course_checkin_approve') {
      try { await requirePermission(user, 'checkin'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ result: await approveCourseCheckin(payload.id) });
    }
    if (payload.action === 'admin_course_checkin_reject') {
      try { await requirePermission(user, 'checkin'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      await rejectCourseCheckin(payload.id);
      return json({ ok: true });
    }
    if (payload.action === 'admin_course_checkin_add_member') {
      try { await requirePermission(user, 'checkin'); } catch (error) { return json({ error: error instanceof Error ? error.message : '无权限。' }, 403); }
      return json({ result: await addCourseCheckinMember(payload.id, payload.memberClass) });
    }

    const root = userRoot(user.id);
    const currentPath = pathFor(root, payload.path, true);
    if (payload.action === 'list') {
      let response = await webdavRequest('PROPFIND', currentPath, { headers: { depth: '1', 'content-type': 'application/xml; charset=utf-8' }, body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>' });
      if (response.status === 404 && !payload.path) {
        const createResponse = await webdavRequest('MKCOL', root);
        if (!createResponse.ok && createResponse.status !== 405) return json({ error: `创建用户目录失败（${createResponse.status}）。` }, 502);
        response = await webdavRequest('PROPFIND', currentPath, { headers: { depth: '1', 'content-type': 'application/xml; charset=utf-8' }, body: '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>' });
      }
      if (!response.ok && response.status !== 207) return json({ error: `WebDAV 读取失败（${response.status}）。` }, 502);
      return json({ path: relativePath(payload.path).join('/'), files: parseXmlFiles(await response.text()) });
    }
    if (payload.action === 'mkdir') {
      if (typeof payload.name !== 'string' || !/^[^/\\.\0]{1,80}$/.test(payload.name) || payload.name === '..') return json({ error: '文件夹名称不合法。' }, 400);
      const response = await webdavRequest('MKCOL', pathFor(root, `${typeof payload.path === 'string' ? payload.path : ''}/${payload.name}`, true));
      if (!response.ok && response.status !== 405) return json({ error: `创建文件夹失败（${response.status}）。` }, 502);
      return json({ ok: true });
    }
    if (payload.action === 'delete') {
      const response = await webdavRequest('DELETE', filePathFor(root, payload.path));
      if (!response.ok && response.status !== 204) return json({ error: `删除失败（${response.status}）。` }, 502);
      return json({ ok: true });
    }
    return json({ error: '暂不支持的社团盘操作。' }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : '社团盘服务异常。' }, 400);
  }
});
