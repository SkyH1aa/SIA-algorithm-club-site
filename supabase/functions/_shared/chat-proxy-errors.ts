// Return useful provider diagnostics without exposing raw response objects,
// credentials, upstream URLs, cookies, or arbitrary debug fields.
export type ProxyUpstreamError = {
  message: string; type: string; code: string | number; upstream_status: number;
  param?: string | number | null; request_id?: string; truncated?: true;
};
const PROXY_ERROR_BYTES = 32768;
const PROXY_ERROR_TIMEOUT_MS = 5000;

function cleanProxyDiagnostic(value: string, secrets: string[], limit: number): { text: string; truncated: boolean } {
  let text = value;
  for (const secret of secrets.filter(Boolean)) {
    for (const encoded of new Set([secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)])) {
      text = text.split(encoded).join('[redacted]');
    }
  }
  text = text.replace(/\b(?:Bearer|Basic)\s+[^\s,;"'<>]+/gi, '[redacted authorization]')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{8,}|cap_[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g, '[redacted credential]')
    .replace(/(["']?\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|secret|authorization|x-api-key)\b["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1[redacted]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[redacted URL]')
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  return { text: text.slice(0, limit), truncated: text.length > limit };
}

async function readProxyError(response: Response, signal: AbortSignal): Promise<{ raw: string; truncated: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) return { raw: '', truncated: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let interrupt: (() => void) | undefined;
  let stopped = false;
  const stop = () => { stopped = true; interrupt?.(); };
  const bytes = new Uint8Array(PROXY_ERROR_BYTES);
  let size = 0;
  try {
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    timer = setTimeout(stop, PROXY_ERROR_TIMEOUT_MS);
    if (Number(response.headers.get('content-length')) > PROXY_ERROR_BYTES) return { raw: '', truncated: true };
    while (!stopped) {
      const next = await Promise.race([reader.read(), new Promise<undefined>(resolve => { interrupt = () => resolve(undefined); })]);
      interrupt = undefined;
      if (!next || stopped) break;
      if (next.done) return { raw: new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)), truncated: false };
      // Do not expose incomplete JSON or a cut-off credential when over limit.
      if (next.value.byteLength > PROXY_ERROR_BYTES - size) return { raw: '', truncated: true };
      bytes.set(next.value, size); size += next.value.byteLength;
    }
  } catch { /* Unreadable error bodies fall back to the known upstream status. */ }
  finally {
    clearTimeout(timer); signal.removeEventListener('abort', stop);
    // Cancellation is untrusted and must not keep an admission lease alive.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return { raw: '', truncated: false };
}

function proxyErrorObject(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export async function proxyUpstreamError(response: Response, secrets: string[], signal: AbortSignal): Promise<ProxyUpstreamError> {
  const { raw, truncated } = await readProxyError(response, signal);
  let source: Record<string, unknown> | undefined;
  let message = '';
  try {
    const parsed = proxyErrorObject(JSON.parse(raw));
    source = proxyErrorObject(parsed?.error) || parsed;
    message = [typeof parsed?.error === 'string' ? parsed.error : undefined, source?.message, source?.detail, source?.msg]
      .find((value): value is string => typeof value === 'string' && !!value.trim()) || '';
  } catch {
    // Malformed JSON may contain a dumped request, so do not echo it as text.
    if (!/^\s*[\[{]/.test(raw)) {
      message = raw.replace(/<!--[^]*?-->|<script\b[^>]*>[^]*?<\/script\s*>|<style\b[^>]*>[^]*?<\/style\s*>/gi, ' ')
        .replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, entity => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' })[entity.toLowerCase()] || ' ');
    }
  }
  const clean = cleanProxyDiagnostic(message, secrets, 4096);
  const error: ProxyUpstreamError = {
    message: clean.text || `Provider returned HTTP ${response.status}.`,
    type: typeof source?.type === 'string' ? cleanProxyDiagnostic(source.type, secrets, 128).text || 'upstream_error' : 'upstream_error',
    code: typeof source?.code === 'number' && Number.isFinite(source.code) ? source.code
      : typeof source?.code === 'string' ? cleanProxyDiagnostic(source.code, secrets, 128).text || 'upstream_error' : 'upstream_error',
    upstream_status: response.status,
  };
  if (source?.param === null || (typeof source?.param === 'number' && Number.isFinite(source.param))) error.param = source.param;
  else if (typeof source?.param === 'string') error.param = cleanProxyDiagnostic(source.param, secrets, 256).text;
  const requestId = response.headers.get('x-request-id') || response.headers.get('request-id') || source?.request_id;
  if (typeof requestId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(requestId)) error.request_id = cleanProxyDiagnostic(requestId, secrets, 256).text;
  if (truncated || clean.truncated) error.truncated = true;
  return error;
}

export function proxyResponseDiagnostics(source: Headers, target: Headers, secrets: string[]): void {
  for (const name of ['x-request-id', 'request-id', 'retry-after', 'retry-after-ms', 'x-should-retry', 'x-codex-turn-state']) {
    const value = source.get(name);
    if (!value || value.length > (name === 'x-codex-turn-state' ? 4096 : 256) || /[^\x20-\x7e]/.test(value) || secrets.some(secret => secret && value.includes(secret))) continue;
    if (name === 'retry-after' && !/^\d{1,9}$/.test(value) && !/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)) continue;
    if (name === 'retry-after-ms' && !/^\d{1,9}$/.test(value)) continue;
    if (name === 'x-should-retry' && !/^(true|false)$/.test(value)) continue;
    if ((name === 'x-request-id' || name === 'request-id') && !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(value)) continue;
    target.set(name, value);
  }
  target.set('access-control-expose-headers', 'x-request-id, request-id, retry-after, retry-after-ms, x-should-retry, x-codex-turn-state');
}
