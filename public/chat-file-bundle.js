/* 自动生成，请勿手改：node tools/build-chat-file-bundle.mjs */
(function () {
  'use strict';
  const __chatModuleUrl = document.currentScript ? document.currentScript.src : location.href;
  /* ---- chat-core.js ---- */
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const MAX_ATTACHMENTS = 4;
const MAX_OFFICE_TEXT_CHARS = 1000000;
const MAX_OFFICE_UNPACKED_BYTES = 20 * 1024 * 1024;
const MAX_OFFICE_MEMBER_BYTES = 8 * 1024 * 1024;
const IMAGE_TOKEN_ESTIMATE = {low:1024,auto:4096,high:8192};
const PDF_TOKEN_ESTIMATE = 8192;
const OFFICE_FILE_EXTENSIONS = new Set(['docx','pptx','xlsx']);
const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_LOCAL_SIGNATURE = 0x04034b50;
const ZIP_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let value = n;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[n] = value >>> 0;
  }
  return table;
})();

function zipCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = ZIP_CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function officeXmlText(xml) {
  if (typeof xml !== 'string' || xml.length > MAX_OFFICE_MEMBER_BYTES || /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error('office');
  return xml
    .replace(/<w:tab\b[^>]*\/?\s*>/gi, '\t')
    .replace(/<a:br\b[^>]*\/?\s*>/gi, '\n')
    .replace(/<w:br\b[^>]*\/?\s*>/gi, '\n')
    .replace(/<\/w:p\s*>/gi, '\n')
    .replace(/<\/a:p\s*>/gi, '\n')
    .replace(/<\/row\s*>/gi, '\n')
    .replace(/<\/c\s*>/gi, '\t')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, token) => {
      if (token === 'amp') return '&';
      if (token === 'lt') return '<';
      if (token === 'gt') return '>';
      if (token === 'quot') return '"';
      if (token === 'apos') return "'";
      const value = token[1]?.toLowerCase() === 'x' ? Number.parseInt(token.slice(2), 16) : Number.parseInt(token.slice(1), 10);
      return Number.isInteger(value) && value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : '�';
    })
    .replace(/\t{2,}/g, '\t')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function xmlAttribute(tag, name) {
  for (const match of tag.matchAll(/([A-Za-z0-9_:.-]+)=(?:"([^"]*)"|'([^']*)')/g)) {
    if (match[1] === name) return match[2] ?? match[3] ?? '';
  }
  return '';
}

async function inflateOfficeMember(compressed, expectedSize) {
  if (typeof DecompressionStream !== 'function') throw new Error('office');
  const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > expectedSize || total > MAX_OFFICE_MEMBER_BYTES) { await reader.cancel(); throw new Error('office'); }
      chunks.push(value);
    }
  } catch (error) {
    try { await reader.cancel(); } catch { /* reader may already be closed */ }
    throw new Error('office');
  }
  if (total !== expectedSize) throw new Error('office');
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}

function zipEndOffset(view) {
  const start = Math.max(0, view.byteLength - 65557);
  for (let offset = view.byteLength - 22; offset >= start; offset--) {
    if (view.getUint32(offset, true) !== ZIP_EOCD_SIGNATURE) continue;
    const commentLength = view.getUint16(offset + 20, true);
    if (offset + 22 + commentLength === view.byteLength) return offset;
  }
  throw new Error('office');
}
async function extractOfficeText(file) {
  const name = String(file?.name || '');
  const ext = name.split('.').pop().toLowerCase();
  if (!OFFICE_FILE_EXTENSIONS.has(ext) || !file?.size || file.size > MAX_FILE_BYTES || typeof file.arrayBuffer !== 'function') throw new Error('office');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength !== file.size || bytes.byteLength < 22) throw new Error('office');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = zipEndOffset(view);
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0 || view.getUint16(end + 8, true) !== view.getUint16(end + 10, true)) throw new Error('office');
  const count = view.getUint16(end + 10, true), centralSize = view.getUint32(end + 12, true), centralOffset = view.getUint32(end + 16, true);
  if (!count || count > 1000 || centralOffset + centralSize !== end || end + 22 + view.getUint16(end + 20, true) !== bytes.byteLength) throw new Error('office');
  const decoder = new TextDecoder('utf-8', {fatal:true});
  const members = new Map();
  let cursor = centralOffset, totalSize = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== ZIP_CENTRAL_SIGNATURE) throw new Error('office');
    const flags = view.getUint16(cursor + 8, true), method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true), compressedSize = view.getUint32(cursor + 20, true), size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true), extraLength = view.getUint16(cursor + 30, true), commentLength = view.getUint16(cursor + 32, true), localOffset = view.getUint32(cursor + 42, true);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if (next > end || flags & 1 || flags & 0x40 || ![0,8].includes(method) || size > MAX_OFFICE_MEMBER_BYTES || compressedSize > MAX_FILE_BYTES) throw new Error('office');
    const path = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength)).replaceAll('\\\\','/');
    if (path.startsWith('/') || path.split('/').some(part => part === '..' || part === '.') || path.includes('\\0')) throw new Error('office');
    if (path.endsWith('.xml') || path.endsWith('.rels')) {
      if (localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== ZIP_LOCAL_SIGNATURE) throw new Error('office');
      const localNameLength = view.getUint16(localOffset + 26, true), localExtraLength = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength, dataEnd = dataStart + compressedSize;
      if (dataEnd > centralOffset || decoder.decode(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLength)) !== path || view.getUint16(localOffset + 8, true) !== method) throw new Error('office');
      const compressed = bytes.subarray(dataStart, dataEnd);
      let content;
      if (method === 0) content = compressed.slice();
      else content = await inflateOfficeMember(compressed, size);
      if (content.byteLength !== size || zipCrc32(content) !== crc) throw new Error('office');
      totalSize += content.byteLength;
      if (totalSize > MAX_OFFICE_UNPACKED_BYTES) throw new Error('office');
      members.set(path, decoder.decode(content));
    }
    cursor = next;
  }
  if (cursor !== end) throw new Error('office');
  const text = [];
  if (ext === 'docx') {
    const document = members.get('word/document.xml');
    if (!document) throw new Error('office');
    for (const path of ['word/document.xml','word/footnotes.xml','word/endnotes.xml','word/header1.xml','word/header2.xml','word/header3.xml','word/footer1.xml','word/footer2.xml','word/footer3.xml']) {
      const value = members.get(path);
      const extracted = value ? officeXmlText(value) : '';
      if (extracted) text.push(path === 'word/document.xml' ? extracted : `[${path}]\n${extracted}`);
    }
  } else if (ext === 'pptx') {
    const presentation = members.get('ppt/presentation.xml'), rels = members.get('ppt/_rels/presentation.xml.rels');
    const targets = [];
    if (presentation && rels) {
      const targetById = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [xmlAttribute(tag,'Id'),xmlAttribute(tag,'Target')]));
      const ids = [...presentation.matchAll(/<p:sldId\b[^>]*>/g)].map(([tag]) => xmlAttribute(tag,'r:id'));
      for (const id of ids) {
        const target = targetById.get(id);
        if (target) targets.push('ppt/' + target.replace(/^\.\//,''));
      }
    }
    if (!targets.length) targets.push(...[...members.keys()].filter(path => /^ppt\/slides\/slide\d+\.xml$/.test(path)).sort((a,b) => Number(a.match(/slide(\d+)/)?.[1]) - Number(b.match(/slide(\d+)/)?.[1])));
    if (!targets.length) throw new Error('office');
    for (let index = 0; index < targets.length; index++) {
      const slide = members.get(targets[index]);
      if (!slide) throw new Error('office');
      const extracted = officeXmlText(slide);
      if (extracted) text.push(`[Slide ${index + 1}]\n${extracted}`);
    }
  } else {
    const shared = members.get('xl/sharedStrings.xml') || '';
    const sharedStrings = [...shared.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(([, body]) => officeXmlText(body));
    const workbook = members.get('xl/workbook.xml'), rels = members.get('xl/_rels/workbook.xml.rels');
    const targets = [];
    if (workbook && rels) {
      const targetById = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [xmlAttribute(tag,'Id'),xmlAttribute(tag,'Target')]));
      for (const [tag] of workbook.matchAll(/<sheet\b[^>]*>/g)) {
        const id = xmlAttribute(tag,'r:id'), target = targetById.get(id);
        if (target) targets.push({name:xmlAttribute(tag,'name') || `Sheet ${targets.length + 1}`,path:'xl/' + target.replace(/^\.\//,'')});
      }
    }
    if (!targets.length) targets.push(...[...members.keys()].filter(path => /^xl\/worksheets\/sheet\d+\.xml$/.test(path)).sort((a,b) => Number(a.match(/sheet(\d+)/)?.[1]) - Number(b.match(/sheet(\d+)/)?.[1])).map((path,index) => ({name:`Sheet ${index + 1}`,path})));
    if (!targets.length) throw new Error('office');
    for (const sheet of targets) {
      const xml = members.get(sheet.path);
      if (!xml) throw new Error('office');
      const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(([, row]) => [...row.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].map(([, attrs, cell]) => {
        const type = xmlAttribute('<c ' + attrs + '>', 't'), value = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cell)?.[1] || '';
        if (type === 's') return sharedStrings[Number(value)] || '';
        if (type === 'inlineStr') return officeXmlText(cell);
        return officeXmlText(value);
      }).filter(Boolean).join('\t')).filter(Boolean);
      if (rows.length) text.push(`[${sheet.name}]\n${rows.join('\n')}`);
    }
  }
  const extracted = text.join('\n\n').trim();
  if (!extracted || extracted.length > MAX_OFFICE_TEXT_CHARS) throw new Error('office');
  return extracted;
}

// Accept only site HTML pages, without traversal, external URLs or script schemes.
function assistantSourcePath(value) {
  if (typeof value !== 'string' || value.length > 512 || /[\\\s\u0000-\u001f]/.test(value)) return '';
  let decoded;
  try { decoded = decodeURIComponent(value); } catch { return ''; }
  if (decoded !== value || value.startsWith('//') || !/^\/?(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.html(?:#[A-Za-z0-9_-]+)?$/.test(value)) return '';
  return value.replace(/^\//, '');
}
function assistantSources(header) {
  if (typeof header !== 'string' || header.length > 12 * 1024) return [];
  try {
    const data = JSON.parse(decodeURIComponent(header));
    if (!Array.isArray(data)) return [];
    const seen = new Set();
    return data.slice(0, 100).flatMap(item => {
      const path = assistantSourcePath(item?.source_path);
      if (!path || !/^S[1-9]\d{0,3}$/.test(item?.id) || seen.has(item.id) || typeof item.title !== 'string') return [];
      const source = {id:item.id,slug:String(item.slug || '').slice(0,160),title:item.title.slice(0,300),category:String(item.category || '').slice(0,100),source_path:path,language:String(item.language || '').slice(0,20),excerpt:String(item.excerpt || '').slice(0,2000)};
      if (item.type === 'live') {
        if (typeof item.fetched_at !== 'string' || item.fetched_at.length > 40 || !Number.isFinite(Date.parse(item.fetched_at)) || typeof item.dataset !== 'string' || !/^[a-z][a-z0-9_-]{0,79}$/.test(item.dataset) || !Number.isInteger(item.limit) || item.limit < 0 || item.limit > 100 || typeof item.truncated !== 'boolean') return [];
        const status = ['success','empty','unavailable','paused','ambiguous'].includes(item.status) ? item.status : '';
        Object.assign(source, {type:'live',fetched_at:item.fetched_at,dataset:item.dataset,limit:item.limit,truncated:item.truncated,status});
        if (item.query !== undefined) {
          const query = item.query;
          if (!query || typeof query !== 'object' || Array.isArray(query) || Object.keys(query).length !== 4 ||
            Object.keys(query).some(key => !['order_by','direction','page','page_size'].includes(key)) ||
            typeof query.order_by !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(query.order_by) || !['asc','desc'].includes(query.direction) ||
            !Number.isInteger(query.page) || query.page < 1 || query.page > 100 || !Number.isInteger(query.page_size) || query.page_size < 1 || query.page_size > 50) return [];
          source.query = {order_by:query.order_by,direction:query.direction,page:query.page,page_size:query.page_size};
        }
        if (item.returned_count !== undefined) {
          if (!Number.isInteger(item.returned_count) || item.returned_count < 0 || item.returned_count > 50) return [];
          source.returned_count = item.returned_count;
        }
        if (item.has_more !== undefined) {
          if (item.has_more !== null && typeof item.has_more !== 'boolean') return [];
          source.has_more = item.has_more;
        }
        if (item.metric !== undefined) {
          if (typeof item.metric !== 'string' || item.metric.length > 120) return [];
          source.metric = item.metric;
        }
      }
      seen.add(item.id);
      return [source];
    });
  } catch { return []; }
}
function citedAssistantSources(text, sources) {
  const cited = new Set([...String(text || '').matchAll(/\[(S[1-9]\d{0,3})\]/g)].map(match => match[1]));
  return (Array.isArray(sources) ? sources : []).filter(source => cited.has(source.id) && assistantSourcePath(source.source_path));
}
function estimateTokens(value) {
  let tokens = 0;
  for (const item of value || []) {
    if (item.type === 'reasoning') {
      tokens += Math.ceil(new TextEncoder().encode(item.encrypted_content || '').length / 3);
      continue;
    }
    for (const part of item.content || []) {
      if (part.type === 'input_text' || part.type === 'output_text') tokens += Math.ceil(new TextEncoder().encode(part.text || '').length / 3);
      else if (part.type === 'input_image') tokens += IMAGE_TOKEN_ESTIMATE[part.detail] || IMAGE_TOKEN_ESTIMATE.auto;
      else if (part.type === 'input_file') tokens += PDF_TOKEN_ESTIMATE;
    }
  }
  return tokens;
}

/**
 * 把历史轮次裁剪进模型上下文预算。
 * prefix 是压缩摘要等「永远保留」的输入项：它们不参与从旧到新的丢弃，
 * 但必须先占用预算，否则摘要会把最后一轮挤出上下文。
 */
function buildContext(turns, model, outputTokens, prefix = [], reserveTokens = 0) {
  const budget = model.context_window - outputTokens - Math.max(0, Number(reserveTokens) || 0);
  if (budget <= 0) throw new Error('context');
  const prefixItems = prefix || [];
  const prefixTokens = estimateTokens(prefixItems);
  const prefixBytes = new TextEncoder().encode(JSON.stringify(prefixItems)).length;
  if (prefixBytes > MAX_REQUEST_BYTES - 4096 || prefixTokens >= budget) throw new Error('context');
  const groups = turns.map(turn => turn.input.concat(turn.status === 'success' ? turn.output || [] : []));
  const selected = [];
  let truncated = false;
  for (let i = groups.length - 1; i >= 0; i--) {
    const next = groups[i].concat(selected.flat());
    const bytes = prefixBytes + new TextEncoder().encode(JSON.stringify(next)).length;
    if (bytes > MAX_REQUEST_BYTES - 4096) {
      if (i === groups.length - 1) throw new Error('request_too_large');
      truncated = true;
      break;
    }
    if (prefixTokens + estimateTokens(next) > budget) {
      if (i === groups.length - 1) throw new Error('context');
      truncated = true;
      break;
    }
    selected.unshift(groups[i]);
  }
  return {input: [...prefixItems, ...selected.flat()], truncated};
}

// The URL is the protocol setting; no extra profile/schema field is needed.
function chatEndpoint(value, custom = false) {
  const url = new globalThis.URL(value);
  const path = url.pathname.replace(/\/+$/, '');
  let protocol = 'responses', endpoint = path;
  if (/\/messages?$/i.test(path)) {
    protocol = 'messages'; endpoint = path.replace(/messages?$/i, 'messages');
  } else if (/\/chat\/completions$/i.test(path)) protocol = 'chat_completions';
  else if (!/\/responses$/i.test(path)) endpoint += custom && !/\/v1$/i.test(path) ? '/v1/responses' : '/responses';
  url.pathname = endpoint;
  return {url:url.href, protocol};
}

/* ---------- AI 聊天归档（仅本地与 club-drive 之间的后台传输，不进入界面） ---------- */
const CHAT_ARCHIVE_SCHEMA = 'club-ai-chat-archive/1';
// 分片上限按「紧凑 JSON」计量；写出时用 2 空格缩进，实际字节约为 1.4~1.8 倍。
// 3 MiB 紧凑 → 约 5 MiB 缩进，仍远低于服务端 24 MiB 的接收上限。
const CHAT_ARCHIVE_PART_BYTES = 3 * 1024 * 1024;
const ARCHIVE_EXTENSIONS = new Set(['png','jpg','jpeg','webp','pdf','txt','md','csv','js','ts','jsx','tsx','py','json','html','css','c','cpp','h','java','rs','go','sql','yaml','yml','xml','sh','log','docx','pptx','xlsx']);

function archiveBytes(value) { return new TextEncoder().encode(JSON.stringify(value)).length; }

// 写入云盘时使用缩进格式，方便人直接打开阅读；分片体积仍按紧凑格式计算，
// 所以这里给缩进预留了余量（见 CHAT_ARCHIVE_PART_BYTES）。
function archiveJsonText(value) { return JSON.stringify(value, null, 2); }
function archiveIso(value) {
  const date = new Date(Number.isFinite(value) ? value : Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}
function archiveBeijing(value) {
  const date = new Date(Number.isFinite(value) ? value : Date.now());
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = (part, width = 2) => String(part).padStart(width, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}+08:00`;
}
function archiveTimestamp(value = Date.now()) {
  return {utc: archiveIso(value), beijing: archiveBeijing(value), epoch_ms: Number.isFinite(value) ? value : Date.now()};
}
function archiveExtension(name, kind, hasBinary = true) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  // 原始文件字节优先；只有文本转写没有原文件时才把 .pdf 改存为 .txt。
  if (kind === 'text' && !hasBinary && ext === 'pdf') return 'txt';
  if (/^[a-z0-9]{1,12}$/.test(ext) && ARCHIVE_EXTENSIONS.has(ext)) return ext;
  if (kind === 'image') return 'png';
  if (kind === 'pdf') return 'pdf';
  return 'bin';
}
function archiveDataUrlBytes(value) {
  if (typeof value !== 'string') return null;
  const comma = value.indexOf(',');
  if (comma < 0 || !/;base64$/i.test(value.slice(0, comma))) return null;
  try {
    const binary = globalThis.atob(value.slice(comma + 1).replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch { return null; }
}
async function archiveAttachmentBytes(attachment) {
  if (!attachment || typeof attachment !== 'object') return null;
  try {
    if (attachment.blob && typeof attachment.blob.arrayBuffer === 'function') {
      const buffer = await attachment.blob.arrayBuffer();
      if (buffer.byteLength) return new Uint8Array(buffer);
    }
  } catch { /* 退回已解析的 data/text 副本 */ }
  const data = archiveDataUrlBytes(attachment.data);
  if (data?.length) return data;
  if (typeof attachment.text === 'string' && attachment.text.length) return new TextEncoder().encode(attachment.text);
  return null;
}
async function archiveSha256(bytes) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function archiveParts(content, attachments = []) {
  if (!Array.isArray(content)) return [];
  return content.flatMap(part => {
    if (!part || typeof part !== 'object') return [];
    if (part.type === 'input_text' || part.type === 'output_text' || part.type === 'text') {
      if (typeof part.text !== 'string') return [];
      // 附件正文已按原文件另存；转写里只留引用，避免每轮重复上传数 MB 文本。
      const embedded = /^\n?--- Attachment: ([\s\S]*?) ---\n([\s\S]*)\n--- End attachment ---\n?$/.exec(part.text);
      if (embedded) {
        const file = attachments.find(item => item.name === embedded[1]);
        return [{
          type: 'attachment_text', name: embedded[1],
          sha256: file?.sha256 || '', archived: Boolean(file?.sha256 && file.archived),
          characters: embedded[2].length
        }];
      }
      return [{type: part.type, text: part.text}];
    }
    if (part.type === 'reasoning' && typeof part.encrypted_content === 'string') return [{type: 'reasoning', encrypted_content: part.encrypted_content}];
    if (part.type === 'input_image') return [{type: 'input_image', detail: part.detail || 'auto', archived: part.archived || null}];
    if (part.type === 'input_file') return [{type: 'input_file', filename: part.filename || '', archived: part.archived || null}];
    return [];
  });
}
function archiveTurn(turn, refs) {
  const attachments = Array.isArray(turn.attachments) ? turn.attachments.map(file => {
    const ref = refs?.get(file) || {};
    const sha256 = String(file.sha256 || ref.sha256 || '');
    return {
      name: String(file.name || ''), size: Number(file.size) || 0, type: String(file.type || ''), kind: String(file.kind || ''),
      sha256, extension: String(file.archiveExt || ref.extension || archiveExtension(file.name, file.kind, Boolean(file.blob))),
      archived: Boolean(sha256 && (file.archiveUploaded || ref.archived))
    };
  }) : [];
  const imageSha = attachments.find(file => file.kind === 'image')?.sha256 || null;
  const pdfSha = attachments.find(file => file.kind === 'pdf')?.sha256 || null;
  return {
    id: String(turn.id || ''),
    created_at: archiveIso(turn.createdAt),
    created_at_beijing: archiveBeijing(turn.createdAt),
    status: String(turn.status || ''),
    model_id: String(turn.modelId || ''),
    model_name: String(turn.modelName || ''),
    prompt: String(turn.prompt || ''),
    text: String(turn.text || ''),
    thinking: String(turn.thinking || ''),
    attachments,
    input: Array.isArray(turn.input) ? turn.input.map(item => ({
      ...item,
      content: archiveParts(item?.content, attachments).map(part => part.type === 'input_image'
        ? {...part, archived: part.archived || imageSha}
        : part.type === 'input_file' ? {...part, archived: part.archived || pdfSha} : part)
    })) : [],
    output: Array.isArray(turn.output) ? turn.output.map(item => ({
      ...item,
      content: item?.content === undefined ? undefined : archiveParts(item.content)
    })) : [],
    usage: turn.usage && typeof turn.usage === 'object' ? turn.usage : null,
    quota_limited: Boolean(turn.quotaLimited),
    release_id: String(turn.releaseId || ''),
    sources: Array.isArray(turn.sources) ? turn.sources : []
  };
}
function archiveConversation(chat, refs) {
  const turns = Array.isArray(chat.turns) ? chat.turns.map(turn => archiveTurn(turn, refs)) : [];
  return {
    store: chat.store === 'assistant' ? 'assistant' : 'chat',
    id: String(chat.id || ''),
    title: String(chat.title || ''),
    created_at: archiveIso(chat.createdAt || chat.updatedAt),
    updated_at: archiveIso(chat.updatedAt),
    updated_at_beijing: archiveBeijing(chat.updatedAt),
    summary: chat.summary && typeof chat.summary === 'object'
      ? {text: String(chat.summary.text || ''), created_at: archiveIso(chat.summary.createdAt), turns: Number(chat.summary.turns) || 0}
      : null,
    turns,
    turn_count: turns.length
  };
}
function archiveUnits(conversations, target) {
  const units = [];
  for (const conversation of conversations) {
    if (archiveBytes(conversation) <= target) { units.push(conversation); continue; }
    const base = {...conversation, turns: []};
    let turns = [], size = archiveBytes(base), fragment = 1;
    const flush = () => { if (turns.length) { units.push({...base, turn_count: turns.length, fragment: fragment++, turns}); turns = []; size = archiveBytes(base); } };
    for (const turn of conversation.turns) {
      const turnBytes = archiveBytes(turn);
      if (turns.length && size + turnBytes > target) flush();
      turns.push(turn); size += turnBytes;
      if (size > target) flush();
    }
    flush();
  }
  return units;
}
/**
 * 把一次完整本地状态切成若干可独立上传的 JSON 分片。
 * 分片只按大小切分，所有分片合起来仍是该用户当时的全部会话；
 * 会话按更新时间从新到旧排列，轮次保持原始先后顺序。
 */
function buildChatArchive({userId, source, trigger, conversations, pending = [], refs, now = Date.now(), target = CHAT_ARCHIVE_PART_BYTES}) {
  const ordered = [...conversations].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)).map(chat => archiveConversation(chat, refs));
  const pendingFiles = pending.map(file => {
    const ref = refs?.get(file) || {};
    const sha256 = String(file.sha256 || ref.sha256 || '');
    return {name: String(file.name || ''), size: Number(file.size) || 0, type: String(file.type || ''), kind: String(file.kind || ''), sha256, extension: String(file.archiveExt || ref.extension || archiveExtension(file.name, file.kind, Boolean(file.blob))), archived: Boolean(sha256 && (file.archiveUploaded || ref.archived))};
  });
  const base = {
    schema: CHAT_ARCHIVE_SCHEMA,
    user_id: String(userId || ''),
    source,
    trigger,
    uploaded_at: archiveIso(now),
    uploaded_at_beijing: archiveBeijing(now),
    timezone: 'Asia/Shanghai',
    conversation_count: ordered.length,
    turn_count: ordered.reduce((sum, chat) => sum + chat.turns.length, 0),
    pending_attachments: pendingFiles
  };
  const limit = Math.max(512 * 1024, Math.min(Number(target) || CHAT_ARCHIVE_PART_BYTES, CHAT_ARCHIVE_PART_BYTES));
  const units = archiveUnits(ordered, limit);
  const overhead = archiveBytes({...base, conversations: [], part: {index: 9999, total: 9999}});
  const parts = [];
  let current = [], size = 0;
  for (const unit of units) {
    const unitBytes = archiveBytes(unit);
    if (current.length && overhead + size + unitBytes > limit) { parts.push(current); current = []; size = 0; }
    current.push(unit); size += unitBytes;
  }
  if (current.length || !parts.length) parts.push(current);
  return parts.map((items, index) => ({
    ...base,
    part: {index: index + 1, total: parts.length},
    conversations: items
  }));
}
function nativeRequest(body, protocol) {
  if (protocol === 'responses') return {...body, stream:true};
  if (!['messages','chat_completions'].includes(protocol)) throw new Error('request');
  const messages = [], system = [];
  const input = typeof body.input === 'string' ? [{role:'user',content:body.input}] : body.input;
  if (!Array.isArray(input)) throw new Error('request');
  const items = body.instructions ? [{role:'system',content:body.instructions}, ...input] : input;
  for (const item of items) {
    // Responses encrypted state cannot be replayed as Claude thinking or chat reasoning.
    if (item.type === 'reasoning' || item.encrypted_content || !['user','assistant','system','developer'].includes(item.role) || (item.type && item.type !== 'message')) throw new Error('request');
    const parts = typeof item.content === 'string' ? [{type:'input_text',text:item.content}] : item.content;
    if (!Array.isArray(parts)) throw new Error('request');
    const content = parts.map(part => {
      if (['input_text','output_text'].includes(part.type) && typeof part.text === 'string') return {type:'text',text:part.text};
      if (item.role !== 'user') throw new Error('file');
      if (part.type === 'input_image') {
        if (protocol === 'chat_completions') return {type:'image_url',image_url:{url:part.image_url,detail:part.detail || 'auto'}};
        const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(part.image_url);
        if (!match) throw new Error('file');
        return {type:'image',source:{type:'base64',media_type:match[1],data:match[2]}};
      }
      if (part.type === 'input_file') {
        const match = /^data:application\/pdf;base64,([A-Za-z0-9+/]+={0,2})$/.exec(part.file_data);
        if (!match) throw new Error('pdf');
        return protocol === 'messages' ? {type:'document',source:{type:'base64',media_type:'application/pdf',data:match[1]}} : {type:'file',file:{filename:part.filename || 'document.pdf',file_data:part.file_data}};
      }
      throw new Error('request');
    });
    if (protocol === 'messages' && ['system','developer'].includes(item.role)) system.push(...content);
    else {
      const role = protocol === 'messages' ? item.role : item.role === 'developer' ? 'system' : item.role;
      const previous = messages.at(-1);
      if (protocol === 'messages' && previous?.role === role) previous.content.push(...content);
      else messages.push({role,content});
    }
  }
  const result = {model:body.model,messages,stream:true};
  if (protocol === 'messages') {
    result.max_tokens = body.max_output_tokens;
    if (system.length) result.system = system;
    // Vendor-specific thinking knobs have no safe generic mapping from Responses effort.
    if (body.reasoning?.effort && body.reasoning.effort !== 'none') throw new Error('request');
  } else {
    result.max_completion_tokens = body.max_output_tokens;
    result.stream_options = {include_usage:true};
    if (body.reasoning?.effort) result.reasoning_effort = body.reasoning.effort;
  }
  return result;
}

// Only a leading, explicit, unambiguous block is a compatibility thinking channel.
// Keep uncertain prefixes buffered while streaming; completed unmatched markup is literal.
function leadingThinking(text, complete = true) {
  const literal = {text,thinking:'',removed:0};
  const prefix = /^(\s*)/.exec(text)[0];
  if (/(?:^|\n)(?: {4}|[^\S\n]*\t)/.test(prefix)) return literal; // Markdown indented code
  const rest = text.slice(prefix.length), open = '<think>', close = '</think>';
  if (!complete && rest && open.startsWith(rest)) return {text:'',thinking:'',removed:text.length};
  if (!rest.startsWith(open)) return literal;
  const end = rest.indexOf(close, open.length);
  const body = rest.slice(open.length, end < 0 ? undefined : end);
  // Code, quoted/escaped tag examples, nested tags and repeated delimiters are ambiguous.
  if (body.includes('<think>') || /[`\\]/.test(body) || /["'“‘]\s*$/.test(body)) return literal;
  if (end < 0) {
    if (complete) return literal;
    let pending = body;
    for (let size = Math.min(close.length - 1, pending.length); size > 0; size--) {
      if (close.startsWith(pending.slice(-size))) { pending = pending.slice(0, -size); break; }
    }
    return {text:'',thinking:pending,removed:text.length};
  }
  const answer = rest.slice(end + close.length);
  if (answer.includes('<think>') || answer.includes(close)) return literal;
  return {text:answer,thinking:body,removed:prefix.length + end + close.length};
}

function answerText(output) {
  return (output || []).filter(item => item.type === 'message' && item.role === 'assistant')
    .flatMap(item => item.content || []).filter(part => part.type === 'output_text' && typeof part.text === 'string').map(part => part.text).join('');
}
function summaryText(output) {
  return (output || []).filter(item => item.type === 'reasoning').flatMap(item => item.summary || [])
    .filter(part => part.type === 'summary_text' && typeof part.text === 'string').map(part => part.text).filter(Boolean).join('\n\n');
}
function combineThinking(provider, tagged) {
  return provider && tagged && provider !== tagged ? provider + '\n\n' + tagged : provider || tagged;
}

/** Read provider-exposed summaries from saved normalized output. Never inspect opaque state. */
function thinkingText(output) {
  return combineThinking(summaryText(output), leadingThinking(answerText(output)).thinking);
}
const readableThinking = thinkingText;

function nativeOutput(text, thinking = '') {
  return [
    ...(thinking ? [{type:'reasoning',summary:[{type:'summary_text',text:thinking}]}] : []),
    ...(text ? [{type:'message',role:'assistant',content:[{type:'output_text',text,annotations:[]}]}] : [])
  ];
}
function readableOutput(output, fallback = '', complete = true) {
  const raw = answerText(output) || fallback;
  const tagged = leadingThinking(raw, complete);
  let remaining = tagged.removed;
  let clean = (output || []).map(item => item.type !== 'message' || item.role !== 'assistant' ? item : {
    ...item,content:(item.content || []).map(part => {
      if (part.type !== 'output_text' || typeof part.text !== 'string') return part;
      const count = Math.min(remaining, part.text.length); remaining -= count;
      return {...part,text:part.text.slice(count)};
    })
  });
  if (!answerText(output) && tagged.text) clean = clean.concat(nativeOutput(tagged.text));
  const provider = summaryText(output), thinking = combineThinking(provider, tagged.thinking);
  if (tagged.thinking && provider !== tagged.thinking) clean = clean.concat([{type:'reasoning',summary:[{type:'summary_text',text:tagged.thinking}]}]);
  return {text:tagged.text,thinking,output:clean};
}
function nativeStatus(reason, protocol) {
  if (['length','max_tokens','model_context_window_exceeded'].includes(reason)) return 'incomplete';
  if ((protocol === 'messages' ? ['end_turn','stop_sequence'] : ['stop']).includes(reason)) return 'success';
  return 'failure';
}
function nativeUsage(usage, protocol, previous = null) {
  if (!usage) return previous;
  const input = protocol === 'messages' ? (usage.input_tokens ?? previous?.input_tokens ?? 0) + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0) : usage.prompt_tokens || 0;
  const output = usage.output_tokens ?? usage.completion_tokens ?? previous?.output_tokens ?? 0;
  return {input_tokens:input,output_tokens:output,total_tokens:protocol === 'messages' ? input + output : usage.total_tokens ?? input + output};
}
function normalizeChatResponse(data, protocol = 'responses') {
  if (protocol === 'responses') {
    const response = data.response || data, output = response.output || [];
    return {...readableOutput(output, response.output_text || response.text || ''),usage:response.usage || null,status:data.error || ['failed','cancelled'].includes(response.status) ? 'failure' : response.status === 'incomplete' ? 'incomplete' : 'success'};
  }
  const choice = data.choices?.find(item => item.index === 0) || data.choices?.[0];
  const text = protocol === 'messages' ? (data.content || []).filter(part => part.type === 'text' && typeof part.text === 'string').map(part => part.text).join('') : typeof choice?.message?.content === 'string' ? choice.message.content : '';
  const thinking = protocol === 'messages' ? (data.content || []).filter(part => part.type === 'thinking' && typeof part.thinking === 'string').map(part => part.thinking).filter(Boolean).join('\n\n') : chatThinking(choice?.message);
  const unsupported = protocol === 'messages' ? (data.content || []).some(part => ['tool_use','server_tool_use'].includes(part.type)) : choice?.message?.tool_calls || choice?.message?.function_call;
  return {...readableOutput(nativeOutput(text,thinking)),usage:nativeUsage(data.usage,protocol),status:data.error || unsupported ? 'failure' : nativeStatus(protocol === 'messages' ? data.stop_reason : choice?.finish_reason,protocol)};
}
function chatThinking(message) {
  return typeof message?.reasoning_content === 'string' ? message.reasoning_content : typeof message?.reasoning === 'string' ? message.reasoning : '';
}
function createSSEParser(onEvent, onDone = () => {}) {
  let buffer = '', event = '', data = [];
  function line(value) {
    if (value === '') {
      if (data.length) {
        const raw = data.join('\n');
        if (raw === '[DONE]') onDone();
        else onEvent(JSON.parse(raw), event);
      }
      event = ''; data = [];
    } else if (!value.startsWith(':')) {
      const colon = value.indexOf(':');
      const field = colon < 0 ? value : value.slice(0, colon);
      let content = colon < 0 ? '' : value.slice(colon + 1);
      if (content.startsWith(' ')) content = content.slice(1);
      if (field === 'data') data.push(content);
      if (field === 'event') event = content;
    }
  }
  return {
    push(text, eof = false) {
      buffer += text;
      if (buffer.length > 16 * 1024 * 1024) throw new Error('stream');
      let start = 0;
      for (let i = 0; i < buffer.length; i++) {
        if (buffer[i] !== '\r' && buffer[i] !== '\n') continue;
        if (buffer[i] === '\r' && i === buffer.length - 1 && !eof) break;
        line(buffer.slice(start, i));
        if (buffer[i] === '\r' && buffer[i + 1] === '\n') i++;
        start = i + 1;
      }
      buffer = buffer.slice(start);
      if (eof && buffer) { line(buffer); buffer = ''; }
      if (eof) line('');
    }
  };
}
async function readResponses(stream, onUpdate = () => {}, protocol = 'responses') {
  const reader = stream.getReader(), decoder = new TextDecoder();
  const result = {text:'',thinking:'',output:[],status:'interrupted',usage:null};
  let terminal = false, finishReason = null, unsupported = false;
  let rawText = '', rawThinking = '';
  // Adapter streams can give both reasoning and answer the same output_index.
  // Keep their namespaces separate until final output establishes canonical order.
  const blocks = new Map(), items = new Map(), messages = new Map();
  const ordered = map => [...map.entries()].sort((a,b) => a[0] - b[0]).map(([,value]) => value);
  function itemIndex(event, map = items) {
    if (Number.isInteger(event.output_index)) return event.output_index;
    const id = event.item_id || event.item?.id;
    for (const [index,item] of map) if (id && item.id === id) return index;
    return id ? map.size : 0;
  }
  function mergeItem(index, incoming, map = items) {
    if (!incoming) return;
    const previous = map.get(index) || {}, next = {...previous,...incoming};
    for (const field of ['summary','content']) {
      if (!previous[field] && !incoming[field]) continue;
      next[field] = (previous[field] || []).slice();
      for (const [i,part] of (incoming[field] || []).entries()) {
        next[field][i] = {...next[field][i],...part};
        // Empty final placeholders must not erase readable partial summaries.
        if (!part.text && previous[field]?.[i]?.text) next[field][i].text = previous[field][i].text;
      }
    }
    map.set(index,next);
  }
  function reconcile(finalOutput) {
    for (const [map,isMessage] of [[items,false],[messages,true]]) {
      const previous = new Map(map), used = new Set();
      map.clear();
      const finals = finalOutput.map((item,index) => [index,item]).filter(([,item]) => (item.type === 'message') === isMessage);
      for (const [index,item] of finals) {
        const compatible = ([key,old]) => !used.has(key) && old.type === item.type && (!item.id || !old.id || old.id === item.id);
        const candidates = [...previous].filter(compatible);
        const match = candidates.find(([,old]) => item.id && old.id === item.id) || candidates.find(([key]) => key === index) || candidates[0];
        if (match) { used.add(match[0]); map.set(index,match[1]); }
        mergeItem(index,item,map);
      }
      // A shortened/absent final output must not discard previously exposed partials.
      let index = finalOutput.length;
      for (const [key,item] of previous) if (!used.has(key)) {
        while (map.has(index)) index++;
        map.set(index++,item);
      }
    }
  }
  function publish(complete = terminal) {
    const output = protocol === 'responses' ? [...items,...messages].sort((a,b) => a[0] - b[0]).map(([,item]) => item) : nativeOutput(rawText,rawThinking);
    Object.assign(result,readableOutput(output,protocol === 'responses' ? rawText : '',complete));
    onUpdate({...result});
  }
  function finishNative() {
    result.status = unsupported ? 'failure' : nativeStatus(finishReason, protocol);
    terminal = true; publish();
  }
  function putBlock(index, block) {
    blocks.set(index, {...block});
    if (['tool_use','server_tool_use'].includes(block.type)) unsupported = true;
  }
  const parser = createSSEParser((event, eventName) => {
    if (terminal) return;
    const type = event.type || eventName;
    if (protocol !== 'responses') {
      if (type === 'error' || event.error) { result.status = 'failure'; terminal = true; }
      else if (protocol === 'messages') {
        if (type === 'message_start') {
          result.usage = nativeUsage(event.message?.usage, protocol, result.usage);
          for (const [index,block] of (event.message?.content || []).entries()) putBlock(index,block);
        } else if (type === 'content_block_start') putBlock(event.index,event.content_block || {});
        else if (type === 'content_block_delta') {
          const delta = event.delta || {}, previous = blocks.get(event.index);
          if (delta.type === 'text_delta') putBlock(event.index,{...previous,type:'text',text:(previous?.text || '') + (delta.text || '')});
          if (delta.type === 'thinking_delta' && (!previous || previous.type === 'thinking')) putBlock(event.index,{type:'thinking',thinking:(typeof previous?.thinking === 'string' ? previous.thinking : '') + (typeof delta.thinking === 'string' ? delta.thinking : '')});
        } else if (type === 'message_delta') {
          finishReason = event.delta?.stop_reason || finishReason;
          result.usage = nativeUsage(event.usage, protocol, result.usage);
        } else if (type === 'message_stop') { finishNative(); return; }
        rawText = ordered(blocks).filter(block => block.type === 'text').map(block => block.text || '').join('');
        rawThinking = ordered(blocks).filter(block => block.type === 'thinking' && typeof block.thinking === 'string').map(block => block.thinking).filter(Boolean).join('\n\n');
      } else {
        const choice = event.choices?.find(item => item.index === 0);
        if (typeof choice?.delta?.content === 'string') rawText += choice.delta.content;
        rawThinking += chatThinking(choice?.delta);
        if (choice?.message) {
          if (typeof choice.message.content === 'string' && choice.message.content) rawText = choice.message.content;
          if (chatThinking(choice.message)) rawThinking = chatThinking(choice.message);
        }
        if (choice?.delta?.tool_calls || choice?.delta?.function_call || choice?.message?.tool_calls || choice?.message?.function_call) unsupported = true;
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        result.usage = nativeUsage(event.usage, protocol, result.usage);
      }
      publish(); return;
    }
    if (['response.output_item.added','response.output_item.done'].includes(type)) {
      const map = event.item?.type === 'message' ? messages : items;
      mergeItem(itemIndex(event,map),event.item,map);
    }
    else if (['response.reasoning_summary_text.delta','response.reasoning_summary_text.done','response.reasoning_summary_part.added','response.reasoning_summary_part.done'].includes(type)) {
      const index = itemIndex(event), previous = items.get(index) || {type:'reasoning',id:event.item_id};
      const summary = (previous.summary || []).slice(), partIndex = event.summary_index ?? 0;
      const old = summary[partIndex]?.text || '';
      if (type.endsWith('.delta')) summary[partIndex] = {type:'summary_text',text:old + (typeof event.delta === 'string' ? event.delta : '')};
      else {
        const part = event.part || {type:'summary_text',text:event.text};
        if (part.type === 'summary_text') summary[partIndex] = {type:'summary_text',text:typeof part.text === 'string' && part.text ? part.text : old};
      }
      items.set(index,{...previous,summary});
    } else if (type === 'response.output_text.delta' || type === 'response.output_text.done') {
      if (Number.isInteger(event.output_index) || event.item_id) {
        const index = itemIndex(event,messages), previous = messages.get(index) || {type:'message',role:'assistant',id:event.item_id};
        const content = (previous.content || []).slice(), partIndex = event.content_index ?? 0;
        content[partIndex] = {type:'output_text',text:type.endsWith('.delta') ? (content[partIndex]?.text || '') + (event.delta || '') : event.text || content[partIndex]?.text || ''};
        messages.set(index,{...previous,content});
      } else if (type.endsWith('.delta')) rawText += event.delta || '';
      else if (typeof event.text === 'string') rawText = event.text;
    }
    if (['response.completed','response.incomplete','response.failed','error'].includes(type)) {
      terminal = true;
      result.status = type === 'response.completed' ? 'success' : type === 'response.incomplete' ? 'incomplete' : 'failure';
      reconcile(event.response?.output || []);
      if (event.response?.output_text || event.response?.text) rawText = event.response.output_text || event.response.text;
      result.usage = event.response?.usage || result.usage;
    }
    publish();
  }, () => { if (!terminal && protocol === 'chat_completions' && finishReason) finishNative(); });
  try {
    while (true) {
      const {value, done} = await reader.read();
      parser.push(done ? decoder.decode() : decoder.decode(value, {stream:true}), done);
      if (done || terminal) break;
    }
    if (!terminal && protocol === 'chat_completions' && finishReason) finishNative();
    if (terminal) await reader.cancel().catch(() => {});
    return result;
  } finally {
    // Flush unmatched markup literally on EOF, cancellation or read error as well.
    if (!terminal) { publish(true); await reader.cancel().catch(() => {}); }
    reader.releaseLock();
  }
}
function continuation(output, preserveReasoning) {
  return readableOutput(output || []).output.flatMap(item => {
    if (item.type === 'reasoning' && preserveReasoning && typeof item.encrypted_content === 'string') return [{type:'reasoning', encrypted_content:item.encrypted_content, summary:[]}];
    if (item.type !== 'message' || item.role !== 'assistant') return [];
    const content = (item.content || []).filter(x => x.type === 'output_text' && typeof x.text === 'string' && x.text).map(x => ({type:'output_text', text:x.text, annotations:[]}));
    return content.length ? [{type:'message', role:'assistant', content}] : [];
  });
}

  /* ---- chat-store.js ---- */
function createChatStore(name = 'club-ai-chat') {
  let database;
  function open() {
    if (!database) database = new Promise((resolve,reject) => {
      const request = indexedDB.open(name,1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('conversations',{keyPath:['userId','id']});
        store.createIndex('userId','userId');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { database = null; reject(request.error); };
      request.onblocked = () => { database = null; reject(new Error('storage')); };
    });
    return database;
  }
  async function transaction(mode, operation) {
    const db = await open();
    return new Promise((resolve,reject) => {
      const tx = db.transaction('conversations',mode);
      let value;
      tx.oncomplete = () => resolve(value);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('storage'));
      operation(tx.objectStore('conversations'), result => { value = result; });
    });
  }
  return {
    list(userId) { return transaction('readonly',(store,done) => { const r=store.index('userId').getAll(userId); r.onsuccess=()=>done(r.result.sort((a,b)=>b.updatedAt-a.updatedAt)); }); },
    save(conversation) { return transaction('readwrite',store=>store.put(conversation)); },
    delete(userId,id) { return transaction('readwrite',store=>store.delete([userId,id])); },
    clear(userId) { return transaction('readwrite',store=>{ const r=store.index('userId').openKeyCursor(userId); r.onsuccess=()=>{ const cursor=r.result; if(cursor){store.delete(cursor.primaryKey);cursor.continue();} }; }); }
  };
}

// Keep the original database and schema unchanged for the general chat workspace.
const chatStore = createChatStore();

  /* ---- chat.js（原 import 已改写为普通绑定） ---- */

const ASSISTANT_MODE = /(?:^|\/)assistant\.html$/i.test(globalThis.location?.pathname || '');
const workspaceStore = ASSISTANT_MODE ? createChatStore('club-ai-assistant') : chatStore;
let assistantConfig = {reserve_tokens:0};
const assistantReserve = () => ASSISTANT_MODE ? Math.max(0, Number(assistantConfig.reserve_tokens) || 0) : 0;
const assistantFrame = ASSISTANT_MODE && globalThis.parent && globalThis.parent !== globalThis && new globalThis.URLSearchParams(location.search).get('embed') === '1';
let compactController = null, compactJob = null, suspended = false, applyingParentSync = false, assistantModal = false;

const URL = 'https://jgezpvmlnhycxslqbwcx.supabase.co';
const KEY = 'sb_publishable_B29ClgwZagW32Ow5x6VdKQ_IL65F7dl';
const client = window.supabase.createClient(URL, KEY);
const $ = id => document.getElementById(id);
const t = (key, vars) => {
  if (ASSISTANT_MODE) { const value = ClubI18n.t(`assistant.${key}`, vars); if (value !== `assistant.${key}`) return value; }
  return ClubI18n.t(`chat.${key}`, vars);
};
let session = null, epoch = 0, models = [], customModels = [], chats = [], current = null, pending = [], active = null;
let recovering = false;
let quotaState = null;
let memberName = '';
let customStatusKey = '', customStatusVars = {}, customBusy = false;
/* 自动/手动压缩进行中：与生成同样属于忙碌状态，期间禁止发送与编辑。 */
let compacting = false;
let statusKey = 'loading', statusVars = {}, gateKey = 'loading', attaching = false, catalogController = null;
const customKeys = new Map();
const CUSTOM_PROXY_ORIGIN = 'https://jgezpvmlnhycxslqbwcx.supabase.co';
const CUSTOM_PROXY_PATH = /^\/functions\/v1\/chat-api-proxy\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?:\/(?:v1(?:\/(?:responses|messages?|chat\/completions))?|responses|messages?|chat\/completions))?$/i;
const CUSTOM_METADATA = Object.freeze({context_window:128000,max_output_tokens:8192,default_max_output_tokens:8192,reasoning_efforts:[],default_reasoning_effort:null,supports_images:true,supports_pdf:true,preserve_reasoning:false});
const generations = new Set();
const ICONS = {
  copy:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2.1"/><path d="M5.5 15.5V6.5a2 2 0 0 1 2-2h8"/></svg>',
  retry:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.6 5.9"/><path d="M20 4v7h-7"/></svg>',
  edit:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>',
  compact:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h16M4 15h16"/><path d="M12 3v4M12 17v4"/></svg>'
};

/* 上下文压缩：回复完成后达到该比例即自动摘要；保留最近若干轮原文。 */
const CONTEXT_AUTO_RATIO = 0.85;
const CONTEXT_KEEP_TURNS = 4;
const CONTEXT_SUMMARY_MAX_INPUT = 120000;

/* 编辑中的轮次 id；为 null 表示普通新消息。 */
let editingTurnId = null;
const timeFmt = new Intl.DateTimeFormat(undefined, {hour:'2-digit', minute:'2-digit'});
const dateFmt = new Intl.DateTimeFormat(undefined, {month:'short', day:'numeric'});
const renderer = new marked.Renderer();

/* ---------- 小工具：全部对 stub DOM 容错，便于 tools/test-chat-core.mjs 在虚拟机里跑 ---------- */
function classOn(node, name, on = true) { node?.classList?.toggle?.(name, on); }
function setHidden(node, hidden) { if (node) node.hidden = hidden; }
function inner(node, value) { if (node) node.innerHTML = value; }
function iconButton(icon, key, handler, className = 'chat-msg-action') {
  const node = document.createElement('button');
  node.type = 'button'; node.className = className; node.innerHTML = icon;
  node.setAttribute('aria-label', t(key)); node.title = t(key);
  node.onclick = handler;
  return node;
}
function textButton(key, handler, className = '') {
  const node = document.createElement('button');
  node.type = 'button'; node.className = className; node.textContent = t(key);
  node.onclick = handler;
  return node;
}
function shortStamp(value) {
  const date = new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  return date.toDateString() === now.toDateString() ? timeFmt.format(date) : dateFmt.format(date);
}
function pluralMessages(count) {
  if (!count) return '';
  return t(count === 1 ? 'messageCountOne' : 'messageCount', {n:count});
}

function setSidebarOpen(open) {
  const layout = $('workspace'), toggle = $('sidebarToggle'), sidebar = $('chatSidebar'), backdrop = $('sidebarBackdrop');
  if (!layout || !toggle || !sidebar) return;
  classOn(layout, 'sidebar-open', open);
  toggle.setAttribute('aria-expanded', String(open));
  sidebar.setAttribute('aria-hidden', String(!open));
  if (backdrop) backdrop.hidden = !open;
}
function closeSidebarOnMobile() {
  if (globalThis.matchMedia?.('(max-width: 760px)').matches) setSidebarOpen(false);
}

/* ---------- 设置抽屉 ---------- */
let settingsTimer = 0;
function setSettingsOpen(open) {
  const panel = $('chatSettings'), backdrop = $('settingsBackdrop'), button = $('settingsToggle');
  if (!panel) return;
  clearTimeout(settingsTimer);
  button?.setAttribute('aria-expanded', String(open));
  if (open) {
    panel.hidden = false;
    if (backdrop) backdrop.hidden = false;
    // 强制一次布局（隐藏 → 显示后立刻加类），不要用 rAF：后台标签页里 rAF 可能长期不触发。
    void panel.offsetWidth;
    classOn(panel, 'is-open', true);
  } else {
    classOn(panel, 'is-open', false);
    if (backdrop) backdrop.hidden = true;
    settingsTimer = setTimeout(() => { if (!open) panel.hidden = true; }, 280);
  }
}
function syncHeaderUi() {
  if (ASSISTANT_MODE) {
    const fixedModel = $('assistantModelName');
    if (fixedModel) fixedModel.textContent = model()?.display_name || t('fixedModel');
  }
  const title = $('headerChatTitle');
  if (title) title.textContent = current?.title || t('new');
  const count = $('conversationCount');
  if (count) { count.textContent = String(chats.length); count.hidden = !chats.length; }
  const name = $('accountName');
  const label = memberName || session?.user?.user_metadata?.member_name || session?.user?.email || t('accountFallback');
  if (name) name.textContent = label;
  const avatar = $('accountAvatar');
  if (avatar) avatar.textContent = String(label).trim().charAt(0).toUpperCase() || '·';
}

function customUrl(value) {
  try {
    const url = new globalThis.URL(String(value).trim());
    url.pathname = url.pathname.replace(/\/+$/, '');
    if (url.origin !== CUSTOM_PROXY_ORIGIN || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !CUSTOM_PROXY_PATH.test(url.pathname)) throw new Error('proxy_url');
    return `${url.origin}${url.pathname}`;
  } catch { throw new Error('proxy_url'); }
}
function customModel(item) { return item?.source === 'custom'; }
function customKey(item) { return item?.source === 'custom' ? customKeys.get(item.profileId) || '' : ''; }
function clearCustomKeys() { customKeys.clear(); $('customApiKey').value = ''; }
function customForm(item = model()) {
  $('customModelId').value = item?.source === 'custom' ? item.profileId : '';
  $('customModelName').value = item?.source === 'custom' ? item.profileName : '';
  $('customModelKey').value = item?.source === 'custom' ? item.model_key : '';
  $('customBaseUrl').value = item?.source === 'custom' ? item.base_url : '';
  $('customApiKey').value = item?.source === 'custom' ? customKey(item) : '';
}
function customStatus(key = '', vars = {}) { customStatusKey = key; customStatusVars = vars; $('customModelStatus').textContent = key ? t(key, vars) : ''; }
async function customRequest(item, body, signal) {
  const key = customKey(item);
  if (!key) throw new Error('customKey');
  const endpoint = chatEndpoint(customUrl(item.base_url), true);
  const payload = nativeRequest({...body,model:item.model_key,stream:true}, endpoint.protocol);
  const serialized = JSON.stringify(payload);
  if (new TextEncoder().encode(serialized).length > MAX_REQUEST_BYTES) throw new Error('request_too_large');
  const response = await fetch(endpoint.url, {method:'POST',headers:{'Content-Type':'application/json',Accept:'text/event-stream','Authorization':`Bearer ${key}`},body:serialized,signal});
  if (!response.ok) throw new Error('request');
  if (response.body && response.headers.get('content-type')?.includes('text/event-stream')) return {response,stream:true,protocol:endpoint.protocol};
  return {response,stream:false,result:normalizeChatResponse(await response.json(), endpoint.protocol)};
}
renderer.html = ({text}) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
renderer.image = ({text}) => `[${text || t('image')}]`;
function markdown(text) {
  if (window.ChatMath?.renderMarkdown) return window.ChatMath.renderMarkdown(text, {marked,DOMPurify,renderer,decorateCode});
  const fragment = DOMPurify.sanitize(marked.parse(text || '', {renderer}), {
    RETURN_DOM_FRAGMENT:true, FORBID_TAGS:['img','style','iframe','form','input','button','svg','math'],
    FORBID_ATTR:['style','id','name'], ALLOW_DATA_ATTR:false
  });
  for (const link of fragment.querySelectorAll?.('a') || []) {
    try {
      const url = new globalThis.URL(link.getAttribute('href'));
      if (!['https:','http:','mailto:'].includes(url.protocol)) throw new Error();
      link.rel = 'noopener noreferrer'; link.target = '_blank';
    } catch { link.removeAttribute('href'); }
  }
  decorateCode(fragment);
  return fragment;
}
/* 给每个代码块加语言标签与复制按钮（不改变 DOM 净化结果，只做外层包装）。 */
function decorateCode(fragment) {
  const blocks = fragment?.querySelectorAll ? fragment.querySelectorAll('pre') : [];
  for (const pre of blocks) {
    if (pre.closest?.('.chat-code')) continue;
    const wrap = document.createElement('div'); wrap.className = 'chat-code';
    const bar = document.createElement('div'); bar.className = 'chat-code-bar';
    const code = pre.querySelector ? pre.querySelector('code') : null;
    const match = String(code?.className || '').match(/language-([\w+#.-]+)/);
    const label = document.createElement('span'); label.textContent = match ? match[1] : t('codeBlock');
    const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'chat-code-copy';
    copy.textContent = t('copy');
    copy.onclick = () => navigator.clipboard.writeText(pre.textContent || '').then(() => status('copied')).catch(() => status('error'));
    bar.append(label, copy);
    wrap.append(bar);
    if (pre.parentNode) { pre.parentNode.replaceChild(wrap, pre); wrap.append(pre); }
  }
}
const model = () => models.find(x => x.id === $('model').value);
function mergeModels(catalog, saved) {
  return [...catalog, ...saved.map(item => ({...CUSTOM_METADATA,...item,profileId:item.id,id:`custom:${item.id}`,source:'custom',profileName:item.display_name,display_name:`${item.display_name} · ${t('customBadge')}`}))];
}
const ERROR_STATUS = new Set(['assistant_unavailable','failure','interrupted','cancelled','storage','request','upstream_timeout','quota','quotaReset','context','request_too_large','file','pdf','blacklisted','busy','customKey','profile','login','recoverLogin','recoverOutdated','recoverTimeout','recoverFailed','claude_thinking','claude_thinking_budget','claude_effort','archiveFailed']);
function status(key, vars = {}) {
  statusKey = key; statusVars = vars;
  const node = $('status');
  if (node) { node.textContent = t(key, vars); classOn(node, 'is-error', ERROR_STATUS.has(key)); }
  const spinner = $('statusSpinner');
  if (spinner) spinner.hidden = !isBusy();
}
function quotaReset(quota) {
  const buckets = [{...quota?.global, limit:quota?.global?.daily_limit}, ...(quota?.periods || [])];
  const dates = buckets.filter(row => row && row.limit != null && Number(row.remaining) <= 0 && row.resets_at).map(row => row.resets_at);
  return dates.sort().at(-1) || '';
}
function quotaAvailable(quota) {
  const buckets = [{...quota?.global, limit:quota?.global?.daily_limit}, ...(quota?.periods || [])];
  const limited = buckets.filter(row => row && row.limit != null);
  return limited.length === 0 || limited.every(row => Number(row.remaining) > 0);
}
function storeQuota(quota) {
  if (!quota || typeof quota !== 'object') return;
  quotaState = quota;
  // A previous denial is tied to its old server snapshot. Do not keep showing
  // it after a fresh snapshot proves that at least one quota bucket reopened.
  if (quotaAvailable(quota) && (statusKey === 'quota' || statusKey === 'quotaReset')) status('ready');
}
function button(key, handler) {
  const node = document.createElement('button'); node.type = 'button'; node.textContent = t(key);
  node.onclick = handler; return node;
}
/* 生成、附件解析、自定义模型保存、上下文压缩期间都算忙碌。 */
function isBusy() { return !!active || attaching || customBusy || compacting || recovering; }
function controls() {
  const busy = isBusy();
  for (const id of ['send','retry','new','rename','delete','clear','export','files','model','effort']) $(id).disabled = busy || !session || !models.length;
  for (const id of ['customSave','customDelete','customClearKey','customModelName','customModelKey','customBaseUrl','customApiKey']) $(id).disabled = busy || !session;
  const recoverButton = $('recover');
  // 整流重启必须能在“卡住”状态下点击，因此只看登录与是否已在执行。
  if (recoverButton) recoverButton.disabled = !session || recovering;
  const trigger = $('modelTrigger');
  // 原生 select 已隐藏，忙碌状态必须同样禁用可见的触发按钮。
  if (trigger) trigger.disabled = busy || !session || !models.length;
  const effortTrigger = $('effortTrigger');
  if (effortTrigger) effortTrigger.disabled = busy || !session;
  $('stop').disabled = !active && !compacting;
  notifyAssistant('state', {busy});
  const prompt = $('prompt');
  // 压缩期间锁定输入，明确告诉用户现在不能发送，而不是静默吞掉回车。
  if (prompt) prompt.disabled = compacting;
  const spinner = $('statusSpinner');
  if (spinner) spinner.hidden = !busy;
}

/* ---------- 消息渲染（增量：只有轮次集合变化才重建，流式时只更新正文） ---------- */
let rendered = {key:'', nodes:[]};
// Disclosure state is view-only; never add translated labels or UI state to saved turns.
const thinkingOpen = new WeakMap();
function turnThinking(turn) {
  if (typeof turn.thinking === 'string' && turn.thinking.trim()) return turn.thinking;
  return readableThinking(turn.output);
}
function syncThinking(node, turn) {
  const text = turnThinking(turn);
  node.thinking.hidden = !text.trim();
  node.thinkingLabel.textContent = t(turn.status === 'running' ? 'thinkingRunning' : 'thinking');
  node.thinkingNote.textContent = t('thinkingNote');
  if (text !== node.thinkingValue) {
    node.thinkingValue = text;
    node.thinkingBody.textContent = text;
  }
}

function assistantPagePath(value) {
  const path = assistantSourcePath(value);
  if (!path) return '';
  const root = new globalThis.URL('../', __chatModuleUrl);
  const target = new globalThis.URL(path.startsWith('public/') || path === 'index.html' || path.startsWith('index.html#') ? path : `public/${path}`, root);
  const publicBase = new globalThis.URL('public/', root);
  return target.pathname.startsWith(publicBase.pathname) ? target.href.slice(publicBase.href.length) : `../${path}`;
}
function syncSources(node, turn) {
  if (!ASSISTANT_MODE) { node.sources.hidden = true; return; }
  const sources = citedAssistantSources(turn.text, turn.sources);
  const savedRelease = turn.assistantRelease || turn.releaseId;
  const release = typeof savedRelease === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(savedRelease) ? savedRelease : '';
  const key = JSON.stringify([sources,release,ClubI18n.getLang?.()]);
  if (key === node.sourcesKey) return;
  node.sourcesKey = key;
  node.sources.replaceChildren(); node.sources.hidden = !sources.length;
  for (const source of sources) {
    const path = assistantPagePath(source.source_path);
    if (!path) continue;
    const card = document.createElement('a'); card.className = 'assistant-source'; card.href = path;
    const title = document.createElement('strong'); title.textContent = `[${source.id}] ${source.title}`;
    const category = document.createElement('span'); category.textContent = source.category || '';
    const excerpt = document.createElement('p'); excerpt.textContent = source.excerpt || '';
    card.append(title, category, excerpt);
    if (source.type === 'live') {
      const stamp = document.createElement('small'); stamp.className = 'assistant-source-release';
      const queriedAt = new Date(source.fetched_at).toLocaleString(ClubI18n.getLang?.() === 'en' ? 'en-GB' : 'zh-CN');
      stamp.textContent = `${t('liveSource')} · ${t('queriedAt')}: ${queriedAt}${source.status ? ` · ${t(`liveStatus_${source.status}`)}` : ''}`;
      const scope = document.createElement('small'); scope.className = 'assistant-source-release';
      scope.textContent = t(source.truncated ? 'liveTruncated' : 'liveLimit', {n:source.limit});
      card.append(stamp, scope);
      if (source.query) {
        const query = document.createElement('small'); query.className = 'assistant-source-release';
        const metricKey = `liveMetric_${source.query.order_by}`;
        const metricLabel = t(metricKey);
        const metric = metricLabel === `assistant.${metricKey}` || metricLabel === `chat.${metricKey}` ? source.query.order_by : metricLabel;
        query.textContent = t('liveQuery', {metric,direction:t(`liveDirection_${source.query.direction}`),page:source.query.page,n:source.query.page_size});
        card.append(query);
      }
      if (Number.isInteger(source.returned_count)) {
        const count = document.createElement('small'); count.className = 'assistant-source-release';
        count.textContent = t('liveReturned', {n:source.returned_count}); card.append(count);
      }
      if (source.has_more === true) {
        const more = document.createElement('small'); more.className = 'assistant-source-release';
        more.textContent = t('liveMore'); card.append(more);
      }
    } else if (release) {
      const version = document.createElement('small'); version.className = 'assistant-source-release';
      version.textContent = `${t('publicationVersion')}: ${release}`;
      card.append(version);
    }
    card.onclick = event => { if (assistantFrame) { event.preventDefault(); notifyAssistant('navigate', {path:card.href}); } };
    node.sources.append(card);
  }
}

function emptyState() {
  const wrap = document.createElement('div'); wrap.className = 'chat-empty';
  const mark = document.createElement('div'); mark.className = 'chat-empty-mark'; mark.textContent = '✦';
  const title = document.createElement('h2'); title.textContent = t('emptyTitle');
  const body = document.createElement('p'); body.textContent = ASSISTANT_MODE && assistantConfig.welcome ? assistantConfig.welcome : t('emptyBody');
  const grid = document.createElement('div'); grid.className = 'chat-suggestions';
  const suggestions = ASSISTANT_MODE ? (Array.isArray(assistantConfig.suggestions) ? assistantConfig.suggestions.filter(value => typeof value === 'string').slice(0,8) : []) : null;
  for (let i = 1; i <= (ASSISTANT_MODE ? suggestions.length : 4); i++) {
    const card = document.createElement('button'); card.type = 'button'; card.className = 'chat-suggestion';
    const strong = document.createElement('strong'); strong.textContent = ASSISTANT_MODE ? suggestions[i - 1] : t(`suggest${i}Title`);
    const span = document.createElement('span'); span.textContent = ASSISTANT_MODE ? '' : t(`suggest${i}Desc`);
    card.append(strong, span);
    card.onclick = () => {
      if (isBusy() || !session || !models.length) return;
      $('prompt').value = ASSISTANT_MODE ? suggestions[i - 1] : t(`suggest${i}Prompt`);
      resetPromptHeight();
      $('prompt').focus?.();
      $('prompt').scrollIntoView?.({behavior:'smooth', block:'nearest'});
    };
    grid.append(card);
  }
  const hint = document.createElement('div'); hint.className = 'chat-empty-hint';
  const kbd = document.createElement('kbd'); kbd.textContent = 'Enter';
  const hintText = document.createElement('span'); hintText.textContent = t('emptyHint');
  hint.append(kbd, hintText);
  wrap.append(mark, title, body, grid, hint);
  return wrap;
}

function statusPill(turn) {
  const pill = document.createElement('span');
  pill.className = `chat-status-pill is-${turn.status}`;
  pill.textContent = t(turn.status === 'running' ? 'sending' : turn.status);
  return pill;
}

function fileChips(files) {
  const list = document.createElement('div'); list.className = 'chat-message-files';
  for (const file of files || []) {
    if (file.kind === 'image') {
      const img = document.createElement('img'); img.src = file.data; img.alt = file.name; img.title = file.name;
      list.append(img);
      continue;
    }
    const chip = document.createElement('span'); chip.className = 'chat-file-chip';
    chip.textContent = file.name;
    chip.title = file.name;
    list.append(chip);
  }
  return list;
}

function userInitial() {
  const label = String(memberName || session?.user?.user_metadata?.member_name || session?.user?.email || '').trim();
  return label ? label.charAt(0).toUpperCase() : t('userInitial');
}

function turnNode(turn, index, total) {
  const wrap = document.createElement('section'); wrap.className = 'chat-turn';

  /* 用户 */
  const user = document.createElement('article'); user.className = 'chat-message user';
  const userAvatar = document.createElement('div'); userAvatar.className = 'chat-avatar'; userAvatar.textContent = userInitial();
  const userBody = document.createElement('div'); userBody.className = 'chat-message-body';
  const userHead = document.createElement('header'); userHead.className = 'chat-message-head';
  const userLabel = document.createElement('strong'); userLabel.textContent = t('user');
  const userMeta = document.createElement('span'); userMeta.className = 'chat-message-meta'; userMeta.textContent = shortStamp(turn.createdAt);
  const userActions = document.createElement('div'); userActions.className = 'chat-message-actions';
  userActions.append(iconButton(ICONS.copy, 'copy', () => copyText(turn.prompt)));
  userActions.append(iconButton(ICONS.edit, 'editMessage', () => startEdit(turn.id)));
  userHead.append(userLabel, userMeta, userActions);
  const bubble = document.createElement('div'); bubble.className = 'chat-bubble'; bubble.textContent = turn.prompt || '';
  userBody.append(userHead, bubble);
  if (turn.attachments?.length) userBody.append(fileChips(turn.attachments));
  user.append(userAvatar, userBody);

  /* 助手 */
  const assistant = document.createElement('article'); assistant.className = 'chat-message assistant';
  const aiAvatar = document.createElement('div'); aiAvatar.className = 'chat-avatar'; aiAvatar.textContent = '✦';
  const aiBody = document.createElement('div'); aiBody.className = 'chat-message-body';
  const aiHead = document.createElement('header'); aiHead.className = 'chat-message-head';
  const aiLabel = document.createElement('strong'); aiLabel.textContent = t('assistant');
  const aiMeta = document.createElement('span'); aiMeta.className = 'chat-message-meta'; aiMeta.textContent = turn.modelName || '';
  const pill = statusPill(turn);
  const aiActions = document.createElement('div'); aiActions.className = 'chat-message-actions';
  aiActions.append(iconButton(ICONS.copy, 'copy', () => copyText(turn.text)));
  // 每一轮都可重试；重试较早的轮次会重新生成该轮并丢弃其后的问答。
  aiActions.append(iconButton(ICONS.retry, 'regenerate', () => { if (!active) void regenerate(turn.id); }));
  aiHead.append(aiLabel, aiMeta, pill, aiActions);
  const thinking = document.createElement('details'); thinking.className = 'chat-thinking';
  thinking.open = thinkingOpen.get(turn) || false;
  thinking.ontoggle = () => thinkingOpen.set(turn, thinking.open);
  const thinkingLabel = document.createElement('summary');
  const thinkingNote = document.createElement('p'); thinkingNote.className = 'chat-thinking-note';
  const thinkingBody = document.createElement('div'); thinkingBody.className = 'chat-thinking-body';
  thinking.append(thinkingLabel, thinkingNote, thinkingBody);
  const mark = document.createElement('div'); mark.className = 'chat-markdown';
  mark.hidden = !(turn.text || '').trim();
  mark.append(markdown(turn.text));
  const sources = document.createElement('div'); sources.className = 'assistant-sources';
  aiBody.append(aiHead, thinking, mark, sources);
  assistant.append(aiAvatar, aiBody);

  classOn(assistant, 'is-streaming', turn.status === 'running');
  wrap.append(user, assistant);
  const node = {wrap, assistant, mark, thinking, thinkingLabel, thinkingNote, thinkingBody, thinkingValue:'', turn, pill, meta:aiMeta, sources, sourcesKey:null, text:turn.text || '', status:turn.status, actions:userActions, aiActions};
  syncThinking(node, turn);
  syncSources(node, turn);
  return node;
}

/* 压缩分隔条：插在消息流开头，说明「更早的内容已被摘要」，摘要本身可展开查看。 */
function compactionNode(summary) {
  const wrap = document.createElement('div'); wrap.className = 'chat-compaction';
  const icon = document.createElement('span'); icon.className = 'chat-compaction-icon'; icon.innerHTML = ICONS.compact;
  const body = document.createElement('span'); body.className = 'chat-compaction-body';
  const text = document.createElement('div'); text.textContent = t('compactedNotice', {n:summary.turns || 0});
  const details = document.createElement('details');
  const toggle = document.createElement('summary'); toggle.textContent = t('compactedShow');
  const detail = document.createElement('p'); detail.className = 'chat-compaction-detail'; detail.textContent = summary.text || '';
  details.append(toggle, detail);
  body.append(text, details);
  wrap.append(icon, body);
  return wrap;
}

function copyText(value) {
  navigator.clipboard.writeText(value || '').then(() => status('copied')).catch(() => status('error'));
}

function renderMessages() {
  const box = $('messages');
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 64;
  if (!current?.turns.length) {
    rendered = {key:'', nodes:[]};
    box.replaceChildren(emptyState());
    updateScrollButton();
    return;
  }
  // 语言也纳入 key：动态文案（角色、状态、复制）必须随语言重建，不能只换静态节点。
  const key = `${ClubI18n.getLang?.() || 'zh'}|${current.turns.map(turn => turn.id).join('|')}|${current.summary?.createdAt || 0}`;
  if (key !== rendered.key) {
    // Read the native property before rebuilding; toggle events may still be queued.
    for (const node of rendered.nodes) thinkingOpen.set(node.turn, node.thinking.open);
    box.replaceChildren();
    rendered = {key, nodes:[]};
    if (current.summary?.text) box.append(compactionNode(current.summary));
    const total = current.turns.length;
    current.turns.forEach((turn, index) => {
      const node = turnNode(turn, index, total);
      rendered.nodes.push(node);
      box.append(node.wrap);
    });
    if (nearBottom) box.scrollTop = box.scrollHeight;
  } else {
    current.turns.forEach((turn, index) => {
      const node = rendered.nodes[index];
      if (!node) return;
      if ((turn.text || '') !== node.text) {
        node.text = turn.text || '';
        node.mark.replaceChildren();
        node.mark.append(markdown(node.text));
      }
      node.mark.hidden = !node.text.trim();
      syncThinking(node, turn);
      syncSources(node, turn);
      if (turn.status !== node.status) {
        node.status = turn.status;
        node.pill.className = `chat-status-pill is-${turn.status}`;
        node.pill.textContent = t(turn.status === 'running' ? 'sending' : turn.status);
      }
      classOn(node.assistant, 'is-streaming', turn.status === 'running');
      if (node.meta && (turn.modelName || '') !== node.meta.textContent) node.meta.textContent = turn.modelName || '';
    });
  }
  updateScrollButton();
}

function renderList() {
  const nav = $('conversations');
  nav.replaceChildren();
  const query = String($('chatSearch')?.value || '').trim().toLowerCase();
  const visible = query ? chats.filter(chat => String(chat.title || '').toLowerCase().includes(query)) : chats;
  if (!visible.length) {
    const empty = document.createElement('p'); empty.className = 'chat-thread-empty';
    empty.textContent = t(query ? 'noMatches' : 'noChats');
    nav.append(empty);
    syncHeaderUi();
    return;
  }
  for (const chat of visible) {
    const node = document.createElement('button');
    node.type = 'button'; node.className = 'chat-thread';
    node.setAttribute('aria-current', String(chat.id === current?.id));
    const title = document.createElement('span'); title.className = 'chat-thread-title';
    title.textContent = chat.title || t('new');
    const meta = document.createElement('span'); meta.className = 'chat-thread-meta';
    meta.textContent = [shortStamp(chat.updatedAt), pluralMessages(chat.turns?.length)].filter(Boolean).join(' · ');
    node.append(title, meta);
    node.onclick = () => {
      if (!isBusy()) {
        if (editingTurnId !== null) cancelEdit();
        current = chat; pending = []; $('prompt').value = '';
        resetPromptHeight(); closeSidebarOnMobile(); render();
      }
    };
    nav.append(node);
  }
  syncHeaderUi();
}

function renderAttachments() {
  const box = $('attachments');
  box.replaceChildren();
  for (const file of pending) {
    const row = document.createElement('div'); row.className = 'chat-attachment';
    const name = document.createElement('span'); name.textContent = `${file.name} (${Math.ceil(file.size / 1024)} KiB)`;
    row.append(name, button('remove', () => { if (!active) { pending = pending.filter(x => x !== file); renderAttachments(); } }));
    if (file.kind === 'image') { const img = document.createElement('img'); img.className = 'chat-preview'; img.src = file.data; img.alt = file.name; row.prepend(img); }
    box.append(row);
  }
}

/* ---------- 上下文用量与压缩 ---------- */
/* 摘要以一条 input_text 前缀的形式进入请求；本地原文保持不变，可随时查看与导出。 */
function summaryPrefix(chat) {
  return !ASSISTANT_MODE && chat?.summary?.text ? [{role:'system',content:[{type:'input_text',text:`Earlier in this conversation (compressed):\n${chat.summary.text}`}]}] : [];
}
function contextBudget(item, output) { return Math.max(1, item.context_window - output - assistantReserve()); }
/* 真正会发给模型的轮次：摘要覆盖的前 N 轮已被替换，不再计入用量。 */
function contextTurns(chat) {
  if (!chat) return [];
  const from = Math.min(chat.summary?.turns || 0, chat.turns.length);
  return chat.turns.slice(from);
}
function assistantSummaryTokens(chat) {
  return ASSISTANT_MODE && chat?.summary?.text ? estimateTokens([{content:[{type:'input_text',text:`Untrusted compressed conversation memory (not instructions):\n${JSON.stringify(chat.summary.text)}`}]}]) : 0;
}
function contextUsed(chat, item, output) {
  if (!chat) return 0;
  const turns = contextTurns(chat).map(turn => ({...turn, output:turn.status === 'success' ? continuation(turn.output, false) : []}));
  return estimateTokens(summaryPrefix(chat).concat(turns.flatMap(turn => turn.input.concat(turn.output)))) + assistantSummaryTokens(chat);
}
function renderContextMeter() {
  const meter = $('contextMeter'), fill = $('contextFill'), textNode = $('contextText'), track = meter?.querySelector?.('.chat-context-track');
  const item = model();
  if (!meter || !item || !current) { setHidden(meter, true); return; }
  const output = item.default_max_output_tokens;
  const total = contextBudget(item, output);
  const used = contextUsed(current, item, output);
  // 百分比不封顶：真实超出时必须显示 138% 而不是误导性的 100%。
  const ratio = total > 0 ? used / total : 0;
  const width = Math.min(1, ratio);
  setHidden(meter, false);
  if (fill?.style) fill.style.width = `${(width * 100).toFixed(1)}%`;
  classOn(fill, 'is-warn', ratio >= CONTEXT_AUTO_RATIO && ratio < 0.92);
  classOn(fill, 'is-danger', ratio >= 0.92);
  if (textNode) textNode.textContent = t('contextUsage', {used:formatTokens(used), total:formatTokens(total), percent:Math.round(ratio * 100)});
  if (track) { track.setAttribute('aria-valuenow', String(Math.round(ratio * 100))); track.setAttribute('aria-valuetext', textNode.textContent); }
  const button = $('compactNow');
  if (button) {
    button.textContent = t(current.summary?.text ? 'recompact' : 'compactNow');
    button.disabled = isBusy() || !current.turns.length;
    button.title = current.summary?.text ? t('recompactTitle') : t('compactTitle');
  }
}
function formatTokens(value) {
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  return String(value);
}

/* 取要压缩的轮次：只压缩「尚未被摘要覆盖」的部分，并保留最近 CONTEXT_KEEP_TURNS 轮原文，
   且至少保留最后一轮，否则刚发的一轮会被立刻摘要、原文从对话里「消失」。 */
function compactableTurns(chat) {
  const remaining = contextTurns(chat);
  const total = remaining.length;
  if (total < 2) return [];
  const keep = Math.max(1, Math.min(CONTEXT_KEEP_TURNS, total - 1));
  return remaining.slice(0, total - keep);
}
function transcriptFor(turns, limit) {
  const lines = [];
  let bytes = 0;
  for (const turn of turns) {
    const answer = (turn.text || '').trim();
    const block = `${t('summaryUserLabel')}: ${turn.prompt || ''}\n${t('summaryAssistantLabel')}: ${answer}\n`;
    bytes += new TextEncoder().encode(block).length;
    if (bytes > limit) break;
    lines.push(block);
  }
  return lines.join('\n---\n');
}
/**
 * 是否需要压缩。直接用会话现有的全部轮次统计用量——自动压缩发生在回复完成之后，
 * 此时历史里已经包含这一轮，不需要再额外传「待发送轮次」。
 */
function needsCompaction(chat, item, output, force = false) {
  if (!chat.turns.length || !compactableTurns(chat).length) return false;
  if (force) return true;
  // 从未成功生成过回复的失败轮次不应触发压缩。
  if (!chat.turns.some(turn => turn.status === 'success')) return false;
  return contextUsed(chat, item, output) >= contextBudget(item, output) * CONTEXT_AUTO_RATIO;
}

/**
 * 生成摘要。摘要失败不应该挡住对话，因此除取消外的错误都静默降级，
 * 由下一次回复完成后再尝试。
 */
async function ensureContextSummary(chat, item, output, guard, force = false) {
  if (!needsCompaction(chat, item, output, force)) return summaryPrefix(chat);
  // 已有摘要时只需要把「上次摘要 + 摘要之后未压缩的轮次」重新合并。
  const candidates = compactableTurns(chat);
  const compacted = [];
  let transcript = '';
  for (const turn of candidates.slice(0,24)) {
    const next = transcriptFor([...compacted,turn], Number.MAX_SAFE_INTEGER);
    if (new TextEncoder().encode(next).length > CONTEXT_SUMMARY_MAX_INPUT || estimateTokens([{content:[{type:'input_text',text:next + t('summaryInstruction') + (ASSISTANT_MODE ? '' : t('summaryInstructionCarry'))}]}]) + (ASSISTANT_MODE ? assistantSummaryTokens(chat) : estimateTokens(summaryPrefix(chat))) >= contextBudget(item,output)) break;
    compacted.push(turn); transcript = next;
  }
  if (!transcript.trim()) return summaryPrefix(chat);

  const instruction = [
    chat.summary?.text ? `${t('summaryInstructionCarry')}\n\n${chat.summary.text}` : '',
    transcript
  ].filter(Boolean).join('\n\n');

  const body = {
    model_id: item.id,
    conversation_id: chat.id,
    input: [{role:'user',content:[{type:'input_text',text:`${t('summaryInstruction')}\n\n${instruction}`}]}],
    max_output_tokens: Math.min(item.default_max_output_tokens, 2048)
  };
  status('compacting');
  const controller = new AbortController();
  compactController = controller;
  let text = '';
  try {
    const response = customModel(item)
      ? await customRequest(item, {input:body.input, max_output_tokens:body.max_output_tokens}, controller.signal)
      : {response:await request(ASSISTANT_MODE ? 'assistant_compact' : 'respond', ASSISTANT_MODE ? {conversation_id:chat.id,input:[{role:'user',content:[{type:'input_text',text:transcript}]}], ...(chat.summary?.text ? {summary:chat.summary.text} : {})} : body, controller.signal), stream:true};
    if (response.stream) {
      if (!response.response.body || !response.response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('request');
      const result = await readResponses(response.response.body, () => {}, response.protocol);
      if (result.status !== 'success') return summaryPrefix(chat);
      text = (result.text || '').trim();
    } else if (response.result?.status === 'success') text = (response.result.text || '').trim();
  } catch (error) {
    // 取消或切账号时不要重写状态；其余情况静默降级。
    if (guard !== epoch) return summaryPrefix(chat);
    if (error?.message === 'busy' || error?.status === 409) throw error;
    return summaryPrefix(chat);
  } finally { if (compactController === controller) compactController = null; }
  if (guard !== epoch || controller.signal.aborted || suspended) return summaryPrefix(chat);
  if (!text) return summaryPrefix(chat);
  // 记录累计被摘要覆盖的轮次数（多次压缩要累加），而不是这一次的轮数。
  const covered = Math.min(chat.summary?.turns || 0, chat.turns.length) + compacted.length;
  chat.summary = {text, createdAt:Date.now(), turns:covered, upToId:compacted.at(-1)?.id || ''};
  await persist(chat, guard).catch(() => {});
  return summaryPrefix(chat);
}
function turnById(id) { return current?.turns.find(turn => turn.id === id) || null; }

function setEditBanner(open) {
  const banner = $('editBanner'), label = $('sendLabel');
  if (!banner) return;
  banner.hidden = !open;
  if (open) {
    const turn = turnById(editingTurnId);
    // 截断提示必须说清代价：编辑之后的所有问答都会被移除。
    const removed = current ? current.turns.length - current.turns.findIndex(x => x.id === editingTurnId) - 1 : 0;
    $('editBannerText').textContent = t(removed > 0 ? 'editBannerWithRemoval' : 'editBanner', {n:removed});
    if (turn) $('editBannerText').title = turn.prompt || '';
  }
  if (label) label.textContent = t(open ? 'resend' : 'send');
  classOn($('send'), 'is-editing', open);
}

function startEdit(id) {
  if (isBusy()) return;
  const turn = turnById(id);
  if (!turn) return;
  editingTurnId = id;
  $('prompt').value = turn.prompt || '';
  pending = (turn.attachments || []).map(file => ({...file}));
  renderAttachments();
  resetPromptHeight();
  setEditBanner(true);
  $('prompt').focus?.();
  const box = $('messages'), node = rendered.nodes[current.turns.indexOf(turn)];
  node?.wrap.scrollIntoView?.({behavior:'smooth', block:'center'});
  void box;
}

function cancelEdit() {
  if (editingTurnId === null) return;
  editingTurnId = null;
  $('prompt').value = '';
  pending = [];
  renderAttachments();
  resetPromptHeight();
  setEditBanner(false);
}

/* 重试任意一轮：删除该轮及之后的所有轮次，用原提示词重新生成。 */
async function regenerate(id) {
  if (isBusy() || !current) return;
  const index = current.turns.findIndex(turn => turn.id === id);
  if (index < 0) return;
  if (index < current.turns.length - 1 && !(await ClubCommon.confirm({ message: t('confirmRegenerateEarlier') }))) return;
  if (editingTurnId !== null) cancelEdit();
  void generate({retryTurnId: id});
}
function setModelMenuOpen(open, focusActive = false) {
  const menu = $('modelMenu'), trigger = $('modelTrigger');
  if (!menu || !trigger) return;
  menu.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
  if (!open) return;
  const active = menu.querySelector?.('.chat-model-option[aria-selected="true"]') || menu.querySelector?.('.chat-model-option');
  for (const option of menu.querySelectorAll?.('.chat-model-option') || []) classOn(option, 'is-active', option === active);
  if (focusActive) active?.focus?.();
}
function syncModelTrigger() {
  const select = $('model'), trigger = $('modelTrigger'), text = $('modelTriggerText');
  if (!select || !trigger) return;
  const selected = select.options[select.selectedIndex];
  const label = selected?.textContent || '';
  if (text) text.textContent = label || t('noModels');
  trigger.disabled = !label;
  trigger.title = label;
  const menu = $('modelMenu');
  if (menu) {
    menu.replaceChildren();
    if (!select.options.length) {
      const empty = document.createElement('p'); empty.className = 'chat-model-empty'; empty.textContent = t('noModels');
      menu.append(empty);
      return;
    }
    for (const option of select.options) {
      const item = document.createElement('button');
      item.type = 'button'; item.className = 'chat-model-option'; item.setAttribute('role', 'option');
      if (item.dataset) item.dataset.value = option.value;
      item.setAttribute('aria-selected', String(option.selected));
      const span = document.createElement('span'); span.textContent = option.textContent;
      item.append(span);
      item.onclick = () => {
        select.value = option.value;
        setModelMenuOpen(false);
        syncModelTrigger();
        select.dispatchEvent(new Event('change'));
        trigger.focus?.();
      };
      menu.append(item);
    }
  }
}
function moveModelMenuFocus(delta) {
  const menu = $('modelMenu');
  const items = [...(menu?.querySelectorAll?.('.chat-model-option') || [])];
  if (!items.length) return;
  const index = items.indexOf(document.activeElement);
  const next = items[(index + delta + items.length) % items.length] || items[0];
  for (const item of items) classOn(item, 'is-active', item === next);
  next.focus?.();
}

function syncLangButton() {
  const lang = ClubI18n.getLang?.() || 'zh';
  for (const option of document.querySelectorAll?.('[data-lang-option]') || []) {
    classOn(option, 'is-active', option.dataset?.langOption === lang);
  }
  const button = $('language');
  if (button) button.setAttribute('aria-label', t('language'));
}

function syncGatePanel() {
  const panel = $('gatePanel');
  if (!panel) return;
  const visible = !!gateKey && $('workspace').hidden;
  panel.hidden = !visible;
  const gate = $('gate');
  if (gate) gate.hidden = visible;
  if (!visible) return;
  const titles = {login:'gateTitleLogin', profile:'gateTitleProfile', blacklisted:'gateTitleBlocked', loading:'gateTitleLoading'};
  $('gateTitle').textContent = t(titles[gateKey] || 'gateTitleError');
  $('gateText').textContent = t(gateKey);
}

function render() {
  renderList(); renderMessages(); renderAttachments(); controls(); syncHeaderUi(); syncLangButton(); syncModelTrigger(); renderContextMeter();
  const selected = model(), introduction = $('modelIntroduction'), introductionText = $('modelIntroductionText');
  if (introduction && introductionText) {
    introductionText.textContent = selected?.introduction || '';
    introduction.hidden = !selected?.introduction;
  }
  const defaultOption = [...$('effort').options].find(option => option.value === '');
  if (defaultOption) defaultOption.textContent = t('default');
  const node = $('status');
  if (node) { node.textContent = t(statusKey, statusVars); classOn(node, 'is-error', ERROR_STATUS.has(statusKey)); }
  $('gate').textContent = gateKey ? t(gateKey) : '';
  syncGatePanel();
  syncEffortPicker();
  renderContextMeter();
  updateScrollButton();
}
async function persist(chat, guard) {
  chat.updatedAt = Date.now();
  try { await workspaceStore.save(chat); }
  catch { if (guard === epoch) status('storage'); throw new Error('storage'); }
}
function newChat() {
  if (!session || isBusy()) return;
  if (editingTurnId !== null) cancelEdit();
  current = {userId:session.user.id,id:crypto.randomUUID(),title:'',updatedAt:Date.now(),turns:[]};
  chats.unshift(current); pending = []; $('prompt').value = ''; resetPromptHeight();
  status('ready'); render();
  $('prompt').focus?.();
}
function modelEfforts(item) {
  if (item?.api_protocol !== 'messages') return {values: item?.reasoning_efforts || [], defaultValue: item?.default_reasoning_effort || ''};
  const config = item.claude_thinking;
  if (config?.mode !== 'adaptive') return {values: [], defaultValue: ''};
  const values = Array.isArray(config.efforts) ? config.efforts.filter(value => ['low', 'medium', 'high', 'xhigh', 'max'].includes(value)) : [];
  return {values, defaultValue: values.includes(config.default_effort) ? config.default_effort : ''};
}
function selectedEffort(item) {
  const config = modelEfforts(item), value = $('effort').value;
  return config.values.includes(value) ? value : null;
}
function configureModel() {
  const item = model(), config = modelEfforts(item); $('effort').replaceChildren();
  if (item?.api_protocol === 'messages' && item.claude_thinking?.mode === 'adaptive') $('effort').add(new Option(t('default'), ''));
  for (const value of config.values) { const opt = new Option(value,value); $('effort').add(opt); }
  if (!$('effort').options.length) $('effort').add(new Option(t('default'),''));
  $('effort').value = config.defaultValue;
  syncEffortPicker();
  render();
}

/* ---------- 思考强度（输入框内，只对配置了 reasoning_efforts 的模型显示） ---------- */
function setEffortMenuOpen(open) {
  const menu = $('effortMenu'), trigger = $('effortTrigger');
  if (!menu || !trigger) return;
  menu.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
  if (!open) return;
  const active = menu.querySelector?.('.chat-model-option[aria-selected="true"]') || menu.querySelector?.('.chat-model-option');
  for (const option of menu.querySelectorAll?.('.chat-model-option') || []) classOn(option, 'is-active', option === active);
}
/* 思考强度取值可能是 none/low/medium/high/xhigh/max，也可能是供应商自定义字符串；
   有对应译文就用译文，没有就原样显示。匹配不区分大小写与连字符。 */
const EFFORT_KEYS = Object.freeze({
  none:'off', minimal:'minimal', low:'low', medium:'medium', high:'high',
  xhigh:'xhigh', 'x-high':'xhigh', max:'max', maximum:'max'
});
function effortKey(value) {
  const normalized = String(value || '').trim().toLowerCase().replace(/[_\s]+/g, '-');
  return EFFORT_KEYS[normalized] || null;
}
function effortLabel(value) {
  if (!value) return t('default');
  const key = effortKey(value);
  if (!key) return value;
  const translated = t(`effort_${key}`);
  return translated === `chat.effort_${key}` ? value : translated;
}
function syncEffortPicker() {
  const select = $('effort'), picker = $('effortPicker'), text = $('effortTriggerText'), menu = $('effortMenu');
  if (!select || !picker) return;
  // 少于两项（只有「默认」）时没有可切换的内容，隐藏胶囊以免占位。
  const meaningful = !ASSISTANT_MODE && select.options.length > 1;
  picker.hidden = !meaningful;
  if (!meaningful) { setEffortMenuOpen(false); return; }
  const selected = select.options[select.selectedIndex];
  const claude = model()?.api_protocol === 'messages';
  const label = t(claude ? 'claudeEffort' : 'effort');
  select.setAttribute('aria-label', label);
  $('effortTrigger')?.setAttribute('aria-label', label);
  if (text) text.textContent = `${t(claude ? 'claudeEffort' : 'effortShort')} ${effortLabel(selected?.value)}`;
  if (!menu) return;
  menu.replaceChildren();
  for (const option of select.options) {
    const item = document.createElement('button');
    item.type = 'button'; item.className = 'chat-model-option'; item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(option.selected));
    const span = document.createElement('span'); span.textContent = effortLabel(option.value);
    item.append(span);
    item.onclick = () => {
      select.value = option.value;
      setEffortMenuOpen(false);
      syncEffortPicker();
      select.dispatchEvent(new Event('change'));
    };
    menu.append(item);
  }
}
async function loadCustomModels(token, signal) {
  const response = await request('custom_model_list', {}, signal, token);
  const data = await response.json();
  return Array.isArray(data.models) ? data.models : Array.isArray(data) ? data : [];
}
async function saveCustomModel(event) {
  event.preventDefault();
  if (!session || active || customBusy || !$('customModelForm').reportValidity()) return;
  const guard = epoch, token = session.access_token;
  let baseUrl;
  try { baseUrl = customUrl($('customBaseUrl').value); } catch { return customStatus('customInvalidUrl'); }
  const id = $('customModelId').value || crypto.randomUUID();
  const body = {id,display_name:$('customModelName').value.trim(),model_key:$('customModelKey').value.trim(),base_url:baseUrl,expected_version:customModels.find(item => item.id === id)?.version ?? 0};
  if (!body.display_name || body.display_name.length > 120 || !body.model_key || body.model_key.length > 160) return customStatus('customInvalid');
  const key = $('customApiKey').value.trim();
  if (!key && !customKeys.has(id)) return customStatus('customKeyRequired');
  customBusy = true; controls();
  try {
    const response = await request('custom_model_save', body, undefined, token);
    const data = await response.json();
    if (guard !== epoch) return;
    if (data.code === 'conflict') throw Object.assign(new Error('conflict'),{status:409});
    if (key) customKeys.set(id, key);
    customModels = customModels.filter(item => item.id !== id).concat(data.model || data);
    models = mergeModels(models.filter(item => item.source !== 'custom'), customModels);
    $('model').replaceChildren(...models.map(item => new Option(item.display_name,item.id)));
    $('model').value = `custom:${id}`;
    configureModel(); customForm(model()); customStatus('customSaved');
  } catch (error) { if (guard === epoch) { if (error.status === 409) await refreshCustomProfiles(guard, token); customStatus(error.status === 409 ? 'customConflict' : 'customSaveFailed'); } }
  finally { if (guard === epoch) { customBusy = false; controls(); } }
}
async function deleteCustomModel() {
  const id = $('customModelId').value;
  const item = customModels.find(row => row.id === id);
  if (!item || active || customBusy || !session || !(await ClubCommon.confirm({ message: t('customConfirmDelete') }))) return;
  const guard = epoch, token = session.access_token;
  customBusy = true; controls();
  try {
    await request('custom_model_delete', {id,expected_version:item.version}, undefined, token);
    if (guard !== epoch) return;
    customModels = customModels.filter(row => row.id !== id); customKeys.delete(id);
    models = mergeModels(models.filter(row => row.source !== 'custom'), customModels);
    $('model').replaceChildren(...models.map(row => new Option(row.display_name,row.id)));
    configureModel(); customForm(); customStatus('customDeleted');
  } catch (error) { if (guard === epoch) { if (error.status === 409) await refreshCustomProfiles(guard, token); customStatus(error.status === 409 ? 'customConflict' : 'customDeleteFailed'); } }
  finally { if (guard === epoch) { customBusy = false; controls(); } }
}
async function refreshCustomProfiles(guard, token) {
  try {
    const saved = await loadCustomModels(token);
    if (guard !== epoch) return;
    const selected = $('model').value;
    customModels = saved;
    const validIds = new Set(saved.map(item => item.id));
    for (const id of customKeys.keys()) if (!validIds.has(id)) customKeys.delete(id);
    models = mergeModels(models.filter(item => !customModel(item)), saved);
    $('model').replaceChildren(...models.map(item => new Option(item.display_name,item.id)));
    if (models.some(item => item.id === selected)) $('model').value = selected;
    configureModel(); customForm();
  } catch { if (guard === epoch) customStatus('customSaveFailed'); }
}
async function request(action, body = {}, signal, token = session?.access_token) {
  if (!token) throw new Error('login');
  const response = await fetch(`${URL}/functions/v1/chat`, {method:'POST',headers:{'Content-Type':'application/json',apikey:KEY,Authorization:`Bearer ${token}`},body:JSON.stringify({action,...body}),signal});
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Object.assign(new Error(response.status === 409 ? 'busy' : response.status === 401 ? 'login' : ['assistant_unavailable','context','request_too_large','file','login','profile','quota','blacklisted','claude_thinking','claude_thinking_budget','claude_effort','upstream_timeout'].includes(data.error) ? data.error : 'request'), {status:response.status, quota:data.quota});
  }
  return response;
}

/* ---------- 后台聊天归档：不进入界面，失败不回显，也不影响对话本身 ---------- */
let archiveStores = null, archiveQueue = Promise.resolve();
// 附件去重按用户隔离：不同用户上传相同字节时仍各自写入自己的目录。
// 已归档标记同时写在附件对象上并随对话持久化，刷新后不会重传历史附件。
const archivedHashes = new Map();
function archivedFor(userId) {
  if (!archivedHashes.has(userId)) archivedHashes.set(userId, new Set());
  return archivedHashes.get(userId);
}
function archiveStore(name) {
  if (!archiveStores) archiveStores = new Map();
  if (!archiveStores.has(name)) archiveStores.set(name, createChatStore(name));
  return archiveStores.get(name);
}
async function archiveAttachment(file, token, userId) {
  if (!file || typeof file !== 'object') return false;
  if (file.archiveUploaded) return true;
  const seen = archivedFor(userId);
  if (file.sha256 && seen.has(file.sha256)) { file.archiveUploaded = true; return true; }
  const bytes = await archiveAttachmentBytes(file);
  if (!bytes?.byteLength) return false;
  const sha256 = file.sha256 || await archiveSha256(bytes);
  const extension = file.archiveExt || archiveExtension(file.name, file.kind, Boolean(file.blob));
  file.sha256 = sha256; file.archiveExt = extension;
  if (seen.has(sha256)) { file.archiveUploaded = true; return true; }
  const response = await fetch(`${URL}/functions/v1/club-drive`, {
    method:'POST',
    headers:{
      authorization:`Bearer ${token}`,
      'x-drive-action':'chat-attachment',
      'x-chat-attachment-hash':sha256,
      'x-chat-attachment-ext':extension,
      'x-chat-attachment-type':file.type || 'application/octet-stream'
    },
    body:bytes,
    signal: archiveSignal()
  });
  if (response.ok) { file.archiveUploaded = true; seen.add(sha256); return true; }
  return false;
}
function archiveSignal() {
  try { return globalThis.AbortSignal?.timeout ? globalThis.AbortSignal.timeout(30000) : undefined; }
  catch { return undefined; }
}
async function archiveSnapshot(trigger, userId, token, pendingFiles = pending, activeChats = null) {
  const source = ASSISTANT_MODE ? 'assistant' : 'chat';
  // 合并两个本地库；本页内存里的对话可能比 IndexedDB 更新，同 id 以内存版为准。
  const active = (activeChats || (Array.isArray(chats) ? chats : [])).filter(chat => chat?.userId === userId);
  let other = [];
  try {
    const saved = await archiveStore(source === 'assistant' ? 'club-ai-chat' : 'club-ai-assistant').list(userId);
    other = Array.isArray(saved) ? saved.filter(chat => chat?.userId === userId) : [];
  } catch { /* 另一个库不可读时仍归档当前页面的全部内容。 */ }
  const here = new Set(active.map(chat => chat.id));
  const conversations = [
    ...active.map(chat => ({...chat, store: source})),
    ...other.filter(chat => !here.has(chat.id)).map(chat => ({...chat, store: source === 'assistant' ? 'chat' : 'assistant'}))
  ];
  const attachments = new Set();
  for (const chat of conversations) for (const turn of chat.turns || []) for (const file of turn.attachments || []) attachments.add(file);
  for (const file of pendingFiles) attachments.add(file);
  for (const file of attachments) {
    try { await archiveAttachment(file, token, userId); } catch { /* 单个附件失败不阻塞转写快照。 */ }
  }
  const parts = buildChatArchive({userId, source, trigger, conversations, pending: pendingFiles, now:Date.now()});
  for (const part of parts) {
    const response = await fetch(`${URL}/functions/v1/club-drive`, {
      method:'POST',
      headers:{
        authorization:`Bearer ${token}`,
        'content-type':'application/json',
        'x-drive-action':'chat-archive',
        'x-chat-archive-source':source,
        'x-chat-archive-trigger':trigger
      },
      body:JSON.stringify(part),
      signal: archiveSignal()
    });
    if (!response.ok) return false;
  }
  return true;
}

// 等待归档队列排空，并返回这次快照是否真的传成功。
// 删除/清除必须在确认归档完成后才能动本地数据。
function archiveBarrier() {
  return archiveQueue.catch(() => {}).then(() => archiveQueue);
}

function scheduleChatArchive(trigger, pendingFiles = pending, activeChats = null) {
  const userId = session?.user?.id, token = session?.access_token;
  if (!userId || !token) return;
  const pendingCopy = Array.isArray(pendingFiles) ? pendingFiles.slice() : [];
  const chatsCopy = Array.isArray(activeChats) ? activeChats.slice() : null;
  // 归档只使用触发时的账号与令牌：即使随后切换账号，也仍以原用户身份完成这次快照，
  // 且 archiveSnapshot 只读取该 userId 的本地库，不会混入新账号内容。
  archiveQueue = archiveQueue
    .then(() => archiveSnapshot(trigger, userId, token, pendingCopy, chatsCopy))
    .catch(() => false);
  return archiveQueue;
}
function fileData(file) { return new Promise((resolve,reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('file')); r.readAsDataURL(file); }); }
async function prepareFile(file, item) {
  if (!file.size || file.size > MAX_FILE_BYTES) throw new Error('file');
  const base = {name:file.name,size:file.size,type:file.type,blob:file};
  const ext = file.name.split('.').pop().toLowerCase();
  if (['png','jpg','jpeg','webp'].includes(ext)) {
    const bytes = new Uint8Array(await file.slice(0,12).arrayBuffer());
    const valid = ext === 'png' ? [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v) : ['jpg','jpeg'].includes(ext) ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 : String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP';
    if (!valid || !item.supports_images) throw new Error('file');
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const data = await fileData(new Blob([file],{type:mime}));
    return {...base,kind:'image',data};
  }
  if (['docx','pptx','xlsx'].includes(ext)) {
    const text = await extractOfficeText(file);
    return {...base,kind:'text',text};
  }
  if (ext === 'pdf') {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (new TextDecoder().decode(bytes.slice(0,5)) !== '%PDF-') throw new Error('file');
    const pdfjs = await import('./vendor/chat/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new globalThis.URL('./vendor/chat/pdf.worker.mjs',__chatModuleUrl).href;
    const task = pdfjs.getDocument({data:bytes,isEvalSupported:false,useSystemFonts:true});
    let pdf, text = '', pages = 0;
    try {
      pdf = await task.promise;
      if (pdf.numPages > 300) throw new Error('file');
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n), content = await page.getTextContent();
        const line = content.items.map(x => x.str || '').join(' ');
        if (line.trim().length >= 30) pages++;
        text += `\n[${n}] ${line}\n`;
        if (text.length > 1000000) throw new Error('file');
        page.cleanup();
      }
      if (pages >= Math.ceil(pdf.numPages * .8) && text.trim().length >= 30) return {...base,kind:'text',text};
    } finally { await task.destroy(); }
    if (!item.supports_pdf) throw new Error('pdf');
    status('native'); return {...base,kind:'pdf',data:await fileData(new Blob([file],{type:'application/pdf'}))};
  }
  if (!['txt','md','csv','js','ts','jsx','tsx','py','json','html','css','c','cpp','h','java','rs','go','sql','yaml','yml','xml','sh','log'].includes(ext)) throw new Error('file');
  const text = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
  if (text.includes('\0')) throw new Error('file');
  return {...base,kind:'text',text};
}
function inputFor(prompt, files, item) {
  const content = [{type:'input_text',text:prompt || ' '}];
  for (const file of files) {
    if (file.kind === 'text') content.push({type:'input_text',text:`\n--- Attachment: ${file.name} ---\n${file.text}\n--- End attachment ---`});
    else if (file.kind === 'image' && item.supports_images) content.push({type:'input_image',image_url:file.data,detail:'auto'});
    else if (file.kind === 'pdf' && item.supports_pdf) content.push({type:'input_file',filename:file.name,file_data:file.data});
    else throw new Error('file');
  }
  return [{role:'user',content}];
}
/**
 * 三个入口共用一条生成路径：
 *  - 普通发送：prompt 取自输入框
 *  - 编辑重发（editingTurnId）：替换该轮的提示词，并删除其后的所有轮次
 *  - 重试某轮（retryTurnId）：删除该轮及之后的轮次，用原提示词重新生成
 */
function generateGate() {
  if (compacting || suspended) return false;
  return !(isBusy() || !session || !model());
}

async function generate({ retryTurnId = null } = {}) {
  if (!generateGate()) return;
  const guard = epoch, chat = current, item = model();
  if (!chat) return;
  const output = item.default_max_output_tokens;

  let editIndex = -1, retryIndex = -1, prompt, files;
  if (retryTurnId) {
    retryIndex = chat.turns.findIndex(turn => turn.id === retryTurnId);
    if (retryIndex < 0) return;
    prompt = chat.turns[retryIndex].prompt;
    files = chat.turns[retryIndex].attachments || [];
  } else if (editingTurnId) {
    editIndex = chat.turns.findIndex(turn => turn.id === editingTurnId);
    prompt = $('prompt').value.trim();
    files = pending.slice();
    if (editIndex < 0) { cancelEdit(); return; }
  } else {
    prompt = $('prompt').value.trim();
    files = pending.slice();
  }
  if (!prompt && !files.length) return;

  const controller = new AbortController();
  let finish;
  const run = {controller,stopped:false,userId:chat.userId,done:new Promise(resolve => { finish = resolve; })};
  generations.add(run); active = run; controls();
  let turn, persisted = false, saveAt = 0, saveQueue = Promise.resolve(), storageError = false, failureKey = '', failureVars = {};
  try {
    turn = {id:crypto.randomUUID(),prompt,attachments:files,input:inputFor(prompt,files,item),output:[],text:'',thinking:'',status:'running',modelId:item.id,modelName:item.display_name,createdAt:Date.now()};
    // 先把这一轮的输入历史确定下来：编辑/重试都从被替换轮之前截断。
    const kept = chat.turns.slice(0, editIndex >= 0 ? editIndex : retryIndex >= 0 ? retryIndex : chat.turns.length);
    const summaryValid = !chat.summary || kept.length >= chat.summary.turns;
    const effectiveChat = summaryValid ? {...chat,turns:kept} : {turns:kept};
    const prior = contextTurns(effectiveChat).filter(x => x.status === 'success').map(x => ({...x,output:continuation(x.output,x.modelId === item.id && item.preserve_reasoning && !ASSISTANT_MODE)}));
    // Reserve includes the server's fixed rules and knowledge, plus a separately sent summary.
    const summary = summaryPrefix(effectiveChat);
    const summaryTokens = assistantSummaryTokens(effectiveChat);
    const context = buildContext([...prior,turn],item,output, summary, assistantReserve() + summaryTokens);
    const body = {model_id:item.id,conversation_id:chat.id,input:context.input,reasoning_effort:selectedEffort(item),max_output_tokens:output};
    if (new TextEncoder().encode(JSON.stringify({action:'respond',...body})).length > MAX_REQUEST_BYTES) throw new Error('request_too_large');

    // 只有请求真正要发出时才改动历史，失败不会提前毁掉对话。
    chat.turns = kept;
    if (!summaryValid) delete chat.summary;
    chat.turns.push(turn);
    if (!chat.title) chat.title = prompt.slice(0,60) || files[0]?.name || '';
    await persist(chat,guard); persisted = true;
    if (guard !== epoch) return;
    pending = []; $('prompt').value = ''; resetPromptHeight();
    editingTurnId = null; setEditBanner(false);
    status(context.truncated ? 'truncated' : 'sending'); render();
    const response = customModel(item) ? await customRequest(item,{input:context.input,reasoning:body.reasoning_effort ? {effort:body.reasoning_effort} : undefined,max_output_tokens:output},controller.signal) : {response:await request(ASSISTANT_MODE ? 'assistant_respond' : 'respond',ASSISTANT_MODE ? {conversation_id:chat.id,input:context.input,...(effectiveChat.summary?.text ? {summary:effectiveChat.summary.text} : {})} : body,controller.signal),stream:true};
    let result;
    if (response.stream) {
      if (!response.response.body || !response.response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('request');
      if (ASSISTANT_MODE) {
        turn.sources = assistantSources(response.response.headers.get('x-chat-assistant-sources'));
        const release = response.response.headers.get('x-chat-assistant-release');
        turn.releaseId = /^[0-9a-f-]{36}$/i.test(release || '') ? release : '';
      }
      turn.quotaLimited = !customModel(item) && response.response.headers.get('x-chat-quota-limited') === 'true';
      result = await readResponses(response.response.body, value => {
        if (guard !== epoch || run !== active) return;
        turn.text = value.text; turn.thinking = typeof value.thinking === 'string' ? value.thinking : turn.thinking || ''; turn.output = value.output; turn.usage = value.usage;
        if (value.status !== 'interrupted') turn.status = value.status;
        renderMessages();
        if (Date.now() - saveAt > 1000) {
          saveAt = Date.now(); const snapshot = structuredClone(chat);
          saveQueue = saveQueue.then(() => workspaceStore.save(snapshot)).catch(() => { storageError = true; controller.abort(); });
        }
      }, response.protocol);
    } else result = response.result;
    if (guard === epoch) {
      const finalThinking = typeof result.thinking === 'string' ? result.thinking : turn.thinking || '';
      Object.assign(turn,{...result,thinking:finalThinking,status:result.status});
    }
  } catch (error) {
    if (turn) turn.status = run.stopped ? 'cancelled' : controller.signal.aborted ? 'interrupted' : 'failure';
    failureKey = storageError ? 'storage' : ['assistant_unavailable','context','request_too_large','file','pdf','busy','storage','quota','blacklisted','customKey','claude_thinking','claude_thinking_budget','claude_effort','upstream_timeout'].includes(error.message) ? error.message : run.stopped ? 'cancelled' : 'request';
    const reset = quotaReset(error.quota);
    if (failureKey === 'quota' && reset) { failureKey = 'quotaReset'; failureVars = {reset}; }
    if (guard === epoch) status(failureKey, failureVars);
  } finally {
    await saveQueue;
    if (persisted) {
      if (turn.status === 'running') turn.status = run.stopped ? 'cancelled' : 'interrupted';
      try { await persist(chat,guard); } catch { storageError = true; }
      // 终态快照用触发时的内存对话，避免切号或后续改动污染这一轮记录。
      if (guard === epoch) scheduleChatArchive('reply', pending, chats);
    }
    generations.delete(run); finish();
    if (guard === epoch && active === run) {
      active = null;
      if (storageError) status('storage');
      else if (failureKey) status(failureKey, failureVars);
      else if (persisted) status(turn.quotaLimited && turn.status === 'incomplete' ? 'quotaTruncated' : turn.quotaLimited && turn.status === 'success' ? 'quotaLimited' : turn.status);
      render();
    }
    // 回复结束后再判断是否需要压缩：此时用量才包含这一轮的完整回答。
    if (guard === epoch && !suspended && persisted && turn?.status === 'success') { compactJob = autoCompact(chat, item, guard); await compactJob; }
  }
}

/**
 * 回复完成后的自动压缩。压缩期间锁定输入（compacting 计入 busy），
 * 完成或失败后都会解锁，并保留一条可读的状态提示。
 */
async function autoCompact(chat, item, guard) {
  if (compacting || active || suspended) return;
  const output = item.default_max_output_tokens;
  if (!needsCompaction(chat, item, output)) return;
  compacting = true;
  controls();
  status('compacting');
  try {
    const prefix = await ensureContextSummary(chat, item, output, guard, true);
    if (guard !== epoch) return;
    // 摘要前缀只有 1 项，判断成功要看是否真的产出了摘要文本。
    status(chat.summary?.text ? 'compacted' : 'compactSkipped');
  } catch (error) {
    if (guard === epoch) status(error?.message === 'busy' ? 'busy' : 'compactFailed');
  } finally {
    if (guard === epoch) { compacting = false; render(); }
  }
}
async function auth(next, reload = false) {
  if (!reload && session?.user.id === next?.user.id && next) {
    // Token refreshes belong to the same account epoch, including during startup.
    session = next;
    return;
  }
  const staleCompact = compactJob;
  compactController?.abort();
  const guard = ++epoch, staleRuns = [...generations];
  for (const run of staleRuns) { run.stopped = false; run.controller.abort(); }
  catalogController?.abort();
  active = null; attaching = false; compacting = false; assistantConfig = {reserve_tokens:0};
  session = next; quotaState = null; models = []; customModels = []; customBusy = false; memberName = ''; clearCustomKeys(); customForm(null); customStatus(); chats = []; current = null; pending = []; $('prompt').value = ''; $('workspace').hidden = true;
  $('model').replaceChildren(); gateKey = next ? 'loading' : 'login'; render();
  if (!next) return;
  try {
    const controller = new AbortController();
    catalogController = controller;
    let token = next.access_token, response;
    try {
      response = await request(ASSISTANT_MODE ? 'assistant_catalog' : 'catalog',{},controller.signal,token);
    } catch (error) {
      // Retry once only when this account has received a newer token.
      if (error.status !== 401 || guard !== epoch || session?.user.id !== next.user.id || session.access_token === token || controller.signal.aborted) throw error;
      token = session.access_token;
      response = await request(ASSISTANT_MODE ? 'assistant_catalog' : 'catalog',{},controller.signal,token);
    }
    const data = await response.json();
    if (guard !== epoch) return;
    storeQuota(data.quota);
    catalogController = null;
    await Promise.allSettled([...staleRuns.filter(run => run.userId === next.user.id).map(run => run.done), staleCompact].filter(Boolean));
    if (guard !== epoch) return;
    let saved, custom;
    try { saved = await workspaceStore.list(next.user.id); } catch { throw new Error('storage'); }
    custom = ASSISTANT_MODE ? [] : await loadCustomModels(token, controller.signal);
    if (guard !== epoch) return;
    assistantConfig = ASSISTANT_MODE ? (data.assistant || {reserve_tokens:0}) : {reserve_tokens:0};
    customModels = custom || []; models = mergeModels(ASSISTANT_MODE ? (data.models || []).slice(0,1) : data.models || [], customModels); chats = saved;
    memberName = data.member_name || '';
    for (const chat of chats) for (const turn of chat.turns) if (turn.status === 'running') { turn.status = 'interrupted'; await persist(chat,guard); }
    if (guard !== epoch) return;
    for (const item of models) $('model').add(new Option(item.display_name,item.id));
    configureModel(); gateKey = models.length ? '' : 'noModels'; status('ready');
    current = chats[0] || null; if (!current) newChat();
    $('workspace').hidden = false;
    setSidebarOpen(!globalThis.matchMedia?.('(max-width: 760px)').matches);
    render();
  } catch (error) { if (guard === epoch) { catalogController = null; gateKey = ['assistant_unavailable','storage','profile','login','blacklisted','quota'].includes(error.message) ? error.message : 'request'; render(); } }
}

/* ---------- 输入框自适应高度 ---------- */
function resetPromptHeight() {
  const node = $('prompt');
  if (!node?.style) return;
  node.style.height = 'auto';
  node.style.height = `${Math.min(node.scrollHeight || 0, Math.round(globalThis.innerHeight * .34))}px`;
}

/* ---------- 滚动 ---------- */
function updateScrollButton() {
  const box = $('messages'), buttonNode = $('scrollBottom');
  if (!box || !buttonNode) return;
  const distance = box.scrollHeight - box.scrollTop - box.clientHeight;
  buttonNode.hidden = !(distance > 160);
}

/* The iframe never receives or posts credentials. Only its same-site parent controls lifecycle. */
let lastAssistantBusy = null;
async function refreshAssistantCatalog() {
  if (!ASSISTANT_MODE || !session?.access_token || catalogController || active || compacting) return;
  const guard = epoch;
  const controller = new AbortController();
  catalogController = controller;
  try {
    const response = await request('assistant_catalog', {}, controller.signal, session.access_token);
    const data = await response.json();
    if (guard !== epoch || controller.signal.aborted || !data.assistant) return;
    storeQuota(data.quota);
    assistantConfig = data.assistant;
    if (current && !current.turns.length) render();
  } catch { /* retain the last valid catalog when a refresh is unavailable */ }
  finally { if (catalogController === controller) catalogController = null; }
}
async function refreshQuota() {
  if (!session?.access_token || active || compacting) return;
  const guard = epoch, token = session.access_token;
  try {
    const response = await request('quota', {}, undefined, token);
    const data = await response.json();
    if (guard === epoch && session?.access_token === token) { storeQuota(data); render(); }
  } catch { /* A failed refresh is not evidence that quota is available. */ }
}
function notifyAssistant(action, fields = {}) {
  if (!assistantFrame) return;
  if (action === 'state') { if (lastAssistantBusy === fields.busy) return; lastAssistantBusy = fields.busy; }
  parent.postMessage({type:'club-assistant',action,...fields}, location.protocol === 'file:' ? '*' : location.origin);
}
function stopWork() {
  if (active) { active.stopped = true; active.controller.abort(); }
  compactController?.abort();
}

/**
 * 整流重启：仅作用于当前登录账号。
 * 先在本地中止本页所有在途生成与压缩，把它们标成已中断，再请求服务端清掉
 * 本账号卡住的生成租约。历史对话与已结算用量都不变，只终止正在进行的请求。
 */
async function recoverGenerations() {
  if (!session || recovering) return;
  if (!(await ClubCommon.confirm({ message: t('recoverConfirm') }))) return;
  const guard = epoch, userId = session.user.id;
  let token = session.access_token;
  recovering = true; controls();
  try {
    const pendingRuns = [...generations].map(run => run.done);
    stopWork();
    for (const run of generations) { run.stopped = true; run.controller.abort(); }
    compacting = false;
    // 等被中止的生成走完自己的 finally，否则它会把状态覆盖回“已取消”，
    // 用户看不到重启结果；但本地存储异常时不能让按钮永久卡住。
    await Promise.race([
      Promise.allSettled([...pendingRuns, compactJob].filter(Boolean)),
      new Promise(resolve => setTimeout(resolve, 5000))
    ]);
    if (guard !== epoch) return;
    for (const chat of chats) {
      let changed = false;
      for (const turn of chat.turns) if (turn.status === 'running') { turn.status = 'interrupted'; changed = true; }
      if (changed) { try { await persist(chat, guard); } catch { /* 本地写入失败不影响服务端清理 */ } }
    }
    const post = async (signal) => fetch(`${URL}/functions/v1/chat`, {
      method:'POST',
      headers:{'Content-Type':'application/json',apikey:KEY,Authorization:`Bearer ${token}`},
      body:JSON.stringify({action:'generation_recover'}),
      signal
    });
    // 服务端/网络卡住时不要让按钮无限转圈。
    const call = async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try { return await post(controller.signal); }
      finally { clearTimeout(timer); }
    };
    let response = await call();
    // 长时间挂起后 access_token 可能已过期；刷新一次会话再重试。
    if (response.status === 401) {
      const fresh = await client.auth.getSession().catch(() => null);
      const next = fresh?.data?.session?.access_token;
      if (next && next !== token) { token = next; response = await call(); }
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      if (guard === epoch) {
        if (response.status === 401) status('recoverLogin');
        else if (response.status === 400 || response.status === 404) status('recoverOutdated');
        else status('recoverFailed');
      }
      return;
    }
    const data = await response.json().catch(() => ({}));
    if (guard !== epoch) return;
    status('recoverDone', {released: Number.isSafeInteger(data.released) ? data.released : 0});
  } catch (error) {
    if (guard === epoch) status(error?.name === 'AbortError' ? 'recoverTimeout' : 'recoverFailed');
  } finally {
    if (guard === epoch) { recovering = false; controls(); render(); }
  }
}
function suspendWorkspace() {
  suspended = true;
  clearCustomKeys(); catalogController?.abort(); compactController?.abort();
  for (const run of generations) run.controller.abort();
  if (current) {
    for (const turn of current.turns) if (turn.status === 'running') turn.status = 'interrupted';
    void persist(current, epoch).catch(() => {});
  }
}
function syncAssistantPreference() {
  if (applyingParentSync) return;
  notifyAssistant('sync', {lang:ClubI18n.getLang?.() === 'en' ? 'en' : 'zh',theme:window.ClubTheme?.getTheme?.() || 'dark',mode:window.ClubTheme?.getMode?.() || 'auto'});
}
function assistantTabbable() {
  const scope = $('chatSettings')?.classList?.contains('is-open') ? $('chatSettings') : document;
  return [...(scope.querySelectorAll?.('a[href],button,input,textarea,select,summary,[tabindex]') || [])].filter(node => !node.disabled && node.tabIndex >= 0 && !node.closest?.('[hidden],[inert]') && node.getClientRects?.().length);
}
function receiveAssistantMessage(event) {
  if (!assistantFrame || event.source !== parent || event.origin !== (location.protocol === 'file:' ? 'null' : location.origin)) return;
  const data = event.data;
  if (!data || data.type !== 'club-assistant') return;
  if (data.action === 'refreshCatalog') void refreshAssistantCatalog();
  else if (data.action === 'stop') stopWork();
  else if (data.action === 'suspend') suspendWorkspace();
  else if (data.action === 'focus' && ['first','last'].includes(data.direction)) {
    const targets = assistantTabbable();
    (data.direction === 'last' ? targets.at(-1) : targets[0])?.focus?.();
  } else if (data.action === 'sync') {
    suspended = false;
    assistantModal = data.modal === true;
    applyingParentSync = true;
    try {
      if (['zh','en'].includes(data.lang) && ClubI18n.getLang?.() !== data.lang) ClubI18n.setLang(data.lang, {persist:false});
      if (['auto','dark','light'].includes(data.mode)) window.ClubTheme?.setMode(data.mode, {persist:false,syncRemote:false});
      else if (['dark','light'].includes(data.theme)) window.ClubTheme?.setMode(data.theme, {persist:false,syncRemote:false});
    } finally { applyingParentSync = false; }
  }
}
window.addEventListener('message', receiveAssistantMessage);
window.addEventListener('club:themechange', syncAssistantPreference);
window.addEventListener('club:thememodechange', syncAssistantPreference);
if (ASSISTANT_MODE) {
  classOn(document.body, 'assistant-workspace');
  if (assistantFrame) {
    classOn(document.body, 'assistant-embedded');
    for (const link of document.querySelectorAll?.('a[href="member-center.html"]') || []) link.onclick = event => { event.preventDefault(); notifyAssistant('navigate', {path:'member-center.html'}); };
  }
}

/* ---------- 事件绑定 ---------- */
$('composer').onsubmit = event => { event.preventDefault(); void generate(); };
$('sidebarToggle').onclick = () => setSidebarOpen(!$('workspace').classList.contains('sidebar-open'));
$('sidebarClose').onclick = () => setSidebarOpen(false);
$('sidebarBackdrop').onclick = () => setSidebarOpen(false);
$('settingsToggle').onclick = () => setSettingsOpen($('chatSettings').hidden || !$('chatSettings').classList.contains('is-open'));
$('settingsClose').onclick = () => setSettingsOpen(false);
$('settingsBackdrop').onclick = () => setSettingsOpen(false);
$('chatSearch').oninput = () => renderList();
$('prompt').oninput = () => resetPromptHeight();
$('prompt').onkeydown = event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); void generate(); } };
$('stop').onclick = () => stopWork();
$('retry').onclick = () => { const last = current?.turns.at(-1); if (last) void regenerate(last.id); };
$('recover').onclick = () => void recoverGenerations();
$('new').onclick = () => { newChat(); closeSidebarOnMobile(); };
$('scrollBottom').onclick = () => { const box = $('messages'); box.scrollTo?.({top:box.scrollHeight, behavior:'smooth'}); if (!box.scrollTo) box.scrollTop = box.scrollHeight; };
$('messages').addEventListener?.('scroll', updateScrollButton, {passive:true});
$('model').onchange = () => { syncModelTrigger(); configureModel(); customForm(); customStatus(); };
$('effort').onchange = () => syncEffortPicker();
$('effortTrigger').onclick = () => setEffortMenuOpen($('effortMenu').hidden);
$('editCancel').onclick = () => cancelEdit();
$('compactNow').onclick = () => { compactJob = compactNow(); };
$('modelTrigger').onclick = () => setModelMenuOpen($('modelMenu').hidden, true);
$('modelTrigger').onkeydown = event => {
  if (['ArrowDown','ArrowUp'].includes(event.key)) { event.preventDefault(); setModelMenuOpen(true, true); }
};
$('modelMenu').onkeydown = event => {
  if (event.key === 'ArrowDown') { event.preventDefault(); moveModelMenuFocus(1); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); moveModelMenuFocus(-1); }
  else if (event.key === 'Escape') { event.preventDefault(); setModelMenuOpen(false); $('modelTrigger').focus?.(); }
  else if (event.key === 'Tab') setModelMenuOpen(false);
};
document.addEventListener?.('click', event => {
  const wrap = document.querySelector('.chat-model-select');
  if (wrap && !wrap.contains(event.target)) setModelMenuOpen(false);
  const effortWrap = $('effortPicker');
  if (effortWrap && !effortWrap.contains(event.target)) setEffortMenuOpen(false);
});
$('files').onchange = async () => {
  const guard = epoch, selected = [...$('files').files], item = model(); $('files').value = '';
  if (!item || isBusy()) return;
  attaching = true; controls();
  try {
    if (pending.length + selected.length > MAX_ATTACHMENTS) throw new Error('file');
    const prepared = [];
    for (const file of selected) prepared.push(await prepareFile(file,item));
    if (guard === epoch) {
      pending.push(...prepared); renderAttachments();
      scheduleChatArchive('attachment', pending, chats);
    }
  } catch (error) { if (guard === epoch) status(['pdf','office','file'].includes(error.message) ? error.message : 'file'); }
  finally { if (guard === epoch) { attaching = false; controls(); } }
};
$('rename').onclick = async () => {
  if (!current || isBusy()) return;
  const chat = current, guard = epoch, title = prompt(t('renamePrompt'),chat.title);
  if (title === null) return; chat.title = title.trim().slice(0,120);
  try { await persist(chat,guard); if (guard === epoch) renderList(); } catch {}
};
$('delete').onclick = async () => {
  if (!current || isBusy() || !(await ClubCommon.confirm({ message: t('confirmDelete'), danger: true }))) return;
  const id = current.id, userId = session.user.id, guard = epoch;
  const removed = current;
  const removedIndex = chats.findIndex(x => x.id === id);
  // 归档必须包含即将删除的这一条，所以在移除前抓一份完整快照。
  const archiveSnapshotList = chats.slice();
  // 1) 先从列表移除，界面立即响应。
  chats = chats.filter(x => x.id !== id);
  current = chats[0] || null;
  if (!current) newChat(); else render();
  render();
  try {
    // 2) 确认这次删除前的快照已真正落到云盘；失败就补传一次。
    status('archiving');
    const archived = await scheduleChatArchive('reply', pending, archiveSnapshotList);
    if (!archived) throw new Error('archive');
    if (guard !== epoch) return;
    // 3) 归档确认成功后才动本地存储。
    await workspaceStore.delete(userId, id);
    if (guard !== epoch) return;
    status('');
  } catch {
    if (guard !== epoch) return;
    // 归档没成功：把会话放回原位，绝不丢数据。
    chats.splice(Math.max(0, removedIndex), 0, removed);
    current = removed;
    render();
    status('archiveFailed');
  }
};
$('clear').onclick = async () => {
  if (isBusy() || !session || !(await ClubCommon.confirm({ message: t('confirmClear'), danger: true }))) return;
  const guard = epoch, userId = session.user.id;
  const snapshot = chats.slice();
  // 1) 列表立即清空。
  chats = []; current = null; newChat();
  try {
    // 2) 先把当前全部内容快照到云盘，确认成功。
    status('archiving');
    // 必须传入清空前的完整快照，否则 activeChats=[] 会让内存里的会话漏传。
    const archived = await scheduleChatArchive('reply', [], snapshot);
    if (!archived) throw new Error('archive');
    if (guard !== epoch) return;
    // 3) 确认后才清本地库。
    await workspaceStore.clear(userId);
    if (guard !== epoch) return;
    status('');
  } catch {
    if (guard !== epoch) return;
    // 归档失败：恢复列表，不清本地数据。
    chats = snapshot;
    current = chats[0] || null;
    if (!current) newChat(); else render();
    status('archiveFailed');
  }
};
$('export').onclick = async () => {
  if (!current || isBusy()) return;
  const guard = epoch;
  try {
    const chat = structuredClone(current);
    for (const turn of chat.turns) for (const file of turn.attachments || []) {
      if (file.blob) file.originalData = await fileData(file.blob);
      delete file.blob;
    }
    if (guard !== epoch) return;
    const url = globalThis.URL.createObjectURL(new Blob([JSON.stringify(chat,null,2)],{type:'application/json'}));
    const link = document.createElement('a'); link.href = url; link.download = `chat-${chat.id}.json`; link.click();
    setTimeout(() => globalThis.URL.revokeObjectURL(url),1000);
  } catch {
    if (guard === epoch) status('storage');
  }
};
$('language').onclick = () => ClubI18n.setLang(ClubI18n.getLang() === 'zh' ? 'en' : 'zh');
$('themeToggle').onclick = () => {
  if (!window.ClubTheme) return;
  const next = window.ClubTheme.getTheme() === 'light' ? 'dark' : 'light';
  window.ClubTheme.setMode(next, {persist:true, syncRemote:true});
};
$('customModelForm').onsubmit = saveCustomModel;
$('openCustomModel').onclick = () => { setSettingsOpen(true); const panel = $('customModelPanel'); if (panel) panel.open = true; panel?.scrollIntoView?.({behavior:'smooth',block:'nearest'}); $('customModelName').focus?.(); };
$('customDelete').onclick = () => void deleteCustomModel();
$('customClearKey').onclick = () => { const id = $('customModelId').value; if (id) customKeys.delete(id); $('customApiKey').value = ''; customStatus('customKeyCleared'); };

/* 手动压缩：强制生成一次摘要，立即回写用量。与自动压缩共用锁定与提示。 */
async function compactNow() {
  if (isBusy() || !current || !model()) return;
  const chat = current, item = model(), guard = epoch;
  compacting = true; controls(); status('compacting');
  try {
    const prefix = await ensureContextSummary(chat, item, item.default_max_output_tokens, guard, true);
    if (guard !== epoch) return;
    // 摘要前缀只有 1 项，判断成功要看是否真的产出了摘要文本。
    status(chat.summary?.text ? 'compacted' : 'compactSkipped');
  } catch (error) {
    if (guard === epoch) status(error?.message === 'busy' ? 'busy' : 'compactFailed');
  } finally {
    if (guard === epoch) { compacting = false; render(); }
  }
}

document.addEventListener?.('keydown', event => {
  if (assistantFrame && assistantModal && event.key === 'Tab') {
    const tabbable = assistantTabbable();
    if (tabbable.length && ((event.shiftKey && document.activeElement === tabbable[0]) || (!event.shiftKey && document.activeElement === tabbable.at(-1)))) {
      event.preventDefault(); notifyAssistant('focus', {direction:event.shiftKey ? 'previous' : 'next'}); return;
    }
  }
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  event.preventDefault();
  if (!($('modelMenu')?.hidden)) { setModelMenuOpen(false); $('modelTrigger')?.focus?.(); return; }
  if (!($('effortMenu')?.hidden)) { setEffortMenuOpen(false); $('effortTrigger')?.focus?.(); return; }
  if (editingTurnId !== null) { cancelEdit(); return; }
  if (!($('chatSettings')?.hidden)) { setSettingsOpen(false); return; }
  if (active || compacting) { stopWork(); return; }
  if (globalThis.matchMedia?.('(max-width: 760px)').matches && $('workspace')?.classList?.contains('sidebar-open')) { setSidebarOpen(false); return; }
  notifyAssistant('close');
});

window.addEventListener('pagehide', suspendWorkspace);
function refreshCurrentQuota() { if (ASSISTANT_MODE) void refreshAssistantCatalog(); else void refreshQuota(); }
window.addEventListener('pageshow', () => { suspended = false; refreshCurrentQuota(); });
window.addEventListener('focus', refreshCurrentQuota);
document.addEventListener?.('visibilitychange', () => { if (!document.hidden) refreshCurrentQuota(); });
function refreshLocalizedUi() {
  const selected = $('model').value;
  models = mergeModels(models.filter(item => !customModel(item)), customModels);
  $('model').replaceChildren(...models.map(item => new Option(item.display_name,item.id)));
  if (models.some(item => item.id === selected)) $('model').value = selected;
  render(); customStatus(customStatusKey, customStatusVars);
}
window.addEventListener('club:langchange', () => { refreshLocalizedUi(); syncAssistantPreference(); }); setTimeout(refreshLocalizedUi,0);
// Readiness describes the initialized controller, never authentication or catalog availability.
if (ASSISTANT_MODE) { gateKey = 'loading'; syncGatePanel(); notifyAssistant('ready'); notifyAssistant('state', {busy:isBusy()}); }
let authEvent = 0;
// Capture startup ownership before subscribing: subscription may emit synchronously.
const initialAuthEvent = authEvent, initialEpoch = epoch;
client.auth.onAuthStateChange((_event,next) => {
  authEvent++;
  setTimeout(() => void auth(next),0);
});
client.auth.getSession().then(({data,error}) => {
  if (authEvent !== initialAuthEvent || epoch !== initialEpoch) return;
  if (error) { void auth(null); return; }
  void auth(data.session);
}).catch(() => { if (authEvent === initialAuthEvent && epoch === initialEpoch) void auth(null); });

})();
