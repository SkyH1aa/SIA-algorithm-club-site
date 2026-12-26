// OpenCode Go requires a stable routing key for each conversation. Keep it in
// headers only; never add provider configuration to the model's prompt.
export class OpenCodeError extends Error {
  readonly status = 400;
  constructor() { super('opencode_session'); }
}

export function openCodeConfig(enabled: unknown = false, sessionId: unknown = null) {
  if (typeof enabled !== 'boolean' || (sessionId !== null && typeof sessionId !== 'string')) throw new OpenCodeError();
  const prefix = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (prefix && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(prefix)) throw new OpenCodeError();
  return { is_opencode: enabled, opencode_session_id: prefix || null };
}

export async function addOpenCodeHeaders(headers: Headers, provider: {
  id: string; base_url: string; is_opencode?: boolean; opencode_session_id?: string | null;
}, userId: string, conversation: string): Promise<Headers> {
  // Also repair existing direct OpenCode configurations; explicit opt-in covers
  // administrators' gateways without identifying a provider by its display name.
  if (provider.is_opencode !== true && new URL(provider.base_url).hostname !== 'opencode.ai') return headers;
  const config = openCodeConfig(provider.is_opencode, provider.opencode_session_id);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([provider.id, userId, conversation])));
  const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  headers.set('x-opencode-session', `${config.opencode_session_id || 'sia-chat'}-${key}`);
  headers.set('user-agent', 'SIA-AIChat/1.0');
  return headers;
}
