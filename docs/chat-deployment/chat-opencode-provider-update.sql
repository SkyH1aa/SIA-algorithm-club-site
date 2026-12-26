-- Generated from supabase/club-chat-schema.sql. Requires an existing Chat installation.
-- BEGIN CHAT OPENCODE UPDATE
-- Additive and safe to repeat for existing provider configurations.
alter table public.chat_providers add column if not exists is_opencode boolean not null default false;
alter table public.chat_providers add column if not exists opencode_session_id text;
alter table public.chat_providers drop constraint if exists chat_providers_opencode_session_check;
alter table public.chat_providers add constraint chat_providers_opencode_session_check
  check (opencode_session_id is null or (char_length(opencode_session_id) between 1 and 80
    and opencode_session_id !~ '[^A-Za-z0-9._:-]' and opencode_session_id ~ '^[A-Za-z0-9]'));
comment on column public.chat_providers.is_opencode is 'Send OpenCode conversation routing headers; direct opencode.ai URLs are also detected.';
comment on column public.chat_providers.opencode_session_id is 'Optional x-opencode-session prefix, combined with a per-user, per-conversation hash.';
-- END CHAT OPENCODE UPDATE
