-- Chat configuration, metadata audit, and one-generation-per-user lease state.
-- Secrets are never stored here. Store provider API keys in Edge Function secrets
-- named CHAT_KEY_* and reference them with secret_name.

create table if not exists public.chat_providers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  label text not null default '' check (char_length(label) <= 120),
  base_url text not null check (char_length(base_url) between 10 and 2048),
  api_protocol text not null default 'auto' constraint chat_providers_api_protocol_check
    check (api_protocol in ('auto', 'responses', 'messages', 'chat')),
  image_protocol text not null default 'auto' constraint chat_providers_image_protocol_check
    check (image_protocol in ('auto', 'images_generations')),
  secret_name text not null check (secret_name ~ '^CHAT_KEY_[A-Z0-9_]{1,80}$'),
  auth_header text not null default 'authorization' check (auth_header in ('authorization', 'x-api-key')),
  enabled boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists chat_providers_name_uidx
  on public.chat_providers (lower(name));

alter table public.chat_providers
  add column if not exists label text not null default '';

-- Existing providers retain URL inference until an explicit protocol is selected.
alter table public.chat_providers
  add column if not exists api_protocol text not null default 'auto';
alter table public.chat_providers drop constraint if exists chat_providers_api_protocol_check;
alter table public.chat_providers add constraint chat_providers_api_protocol_check
  check (api_protocol in ('auto', 'responses', 'messages', 'chat'));

-- Image protocol is independent: one provider may serve both chat and Images API.
alter table public.chat_providers add column if not exists image_protocol text not null default 'auto';
alter table public.chat_providers drop constraint if exists chat_providers_image_protocol_check;
alter table public.chat_providers add constraint chat_providers_image_protocol_check
  check (image_protocol in ('auto', 'images_generations'));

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

-- 删除采用墓碑而非物理删除：chat_usage 对 provider/model 是 on delete restrict，
-- 物理删除会被历史用量挡住，也会让审计记录失去引用。墓碑行保留 id 与名称，
-- 但不再出现在管理列表、catalog 和任何可用性判断中，且不可复活。
alter table public.chat_providers
  add column if not exists deleted_at timestamptz;

-- 唯一索引只约束「未删除」的行，删除后可以重新创建同名供应商或同一上游模型。
drop index if exists public.chat_providers_name_uidx;
create unique index if not exists chat_providers_name_uidx
  on public.chat_providers (lower(name)) where deleted_at is null;
create table if not exists public.chat_models (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.chat_providers(id) on delete cascade,
  model_key text not null check (char_length(trim(model_key)) between 1 and 160),
  display_name text not null check (char_length(trim(display_name)) between 1 and 120),
  introduction text constraint chat_models_introduction_length_check check (introduction is null or char_length(introduction) <= 1000),
  context_window integer not null check (context_window between 256 and 1000000),
  max_output_tokens integer not null check (max_output_tokens between 1 and 131072),
  default_max_output_tokens integer not null check (default_max_output_tokens between 1 and 131072),
  reasoning_efforts jsonb not null default '[]'::jsonb check (jsonb_typeof(reasoning_efforts) = 'array'),
  default_reasoning_effort text,
  supports_images boolean not null default false,
  supports_pdf boolean not null default false,
  preserve_reasoning boolean not null default false,
  enabled boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (provider_id, model_key),
  check (default_max_output_tokens <= max_output_tokens),
  check (default_reasoning_effort is null or char_length(default_reasoning_effort) between 1 and 40)
);

alter table public.chat_models
  add column if not exists introduction text;

-- Existing generic effort settings remain stored; Messages now uses this native configuration.
alter table public.chat_models
  add column if not exists claude_thinking jsonb not null default '{"mode":"omit"}'::jsonb;
alter table public.chat_models drop constraint if exists chat_models_claude_thinking_check;
alter table public.chat_models add constraint chat_models_claude_thinking_check check (
  coalesce(case when jsonb_typeof(claude_thinking) = 'object' then
    case claude_thinking->>'mode'
      when 'omit' then claude_thinking - 'mode' = '{}'::jsonb
      when 'disabled' then claude_thinking - 'mode' = '{}'::jsonb
      when 'enabled' then
        claude_thinking - 'mode' - 'budget_tokens' = '{}'::jsonb
        and case when jsonb_typeof(claude_thinking->'budget_tokens') = 'number' then
          (claude_thinking->>'budget_tokens')::numeric >= 1024
          and (claude_thinking->>'budget_tokens')::numeric < default_max_output_tokens
          and trunc((claude_thinking->>'budget_tokens')::numeric) = (claude_thinking->>'budget_tokens')::numeric
        else false end
      when 'adaptive' then
        claude_thinking - 'mode' - 'efforts' - 'default_effort' = '{}'::jsonb
        and jsonb_typeof(coalesce(claude_thinking->'efforts', '[]'::jsonb)) = 'array'
        and coalesce(claude_thinking->'efforts', '[]'::jsonb) <@ '["low","medium","high","xhigh","max"]'::jsonb
        and (coalesce(claude_thinking->'default_effort', 'null'::jsonb) = 'null'::jsonb
          or (jsonb_typeof(claude_thinking->'default_effort') = 'string'
            and coalesce(claude_thinking->'efforts', '[]'::jsonb) ? (claude_thinking->>'default_effort')))
      else false
    end
  else false end, false)
);

alter table public.chat_models
  drop constraint if exists chat_models_introduction_length_check;
alter table public.chat_models
  add constraint chat_models_introduction_length_check
  check (introduction is null or char_length(introduction) <= 1000);

create index if not exists chat_models_enabled_idx
  on public.chat_models (enabled, display_name);

-- 模型同样用墓碑删除；唯一约束改为只对未删除行生效，
-- 否则删除后再建同一上游模型会撞上 old unique(provider_id, model_key)。
alter table public.chat_models
  add column if not exists deleted_at timestamptz;
alter table public.chat_models
  drop constraint if exists chat_models_provider_id_model_key_key;
alter table public.chat_models add column if not exists purpose text not null default 'chat';
alter table public.chat_models add column if not exists image_config jsonb not null default '{}'::jsonb;
alter table public.chat_models drop constraint if exists chat_models_purpose_check;
alter table public.chat_models add constraint chat_models_purpose_check check (purpose in ('chat','image'));
alter table public.chat_models drop constraint if exists chat_models_image_config_check;
alter table public.chat_models add constraint chat_models_image_config_check check (jsonb_typeof(image_config) = 'object');
drop index if exists public.chat_models_provider_key_uidx;
create unique index chat_models_provider_key_uidx
  on public.chat_models (provider_id, model_key, purpose) where deleted_at is null;

-- Model visibility is independent from the existing enabled switch. Existing
-- models remain available to every bound member after this additive migration.
alter table public.chat_models
  add column if not exists visibility text not null default 'all';
alter table public.chat_models drop constraint if exists chat_models_visibility_check;
alter table public.chat_models add constraint chat_models_visibility_check
  check (visibility in ('all', 'assigned'));

create table if not exists public.chat_model_access (
  model_id uuid not null references public.chat_models(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  primary key (model_id, user_id)
);
create index if not exists chat_model_access_user_idx
  on public.chat_model_access(user_id, model_id);
alter table public.chat_model_access enable row level security;
revoke all on public.chat_model_access from public, anon, authenticated;
grant select, insert, update, delete on public.chat_model_access to service_role;

create table if not exists public.chat_custom_models (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 120),
  model_key text not null check (
    char_length(trim(model_key)) between 1 and 160
    and model_key ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$'
  ),
  base_url text not null check (
    base_url ~ '^https://jgezpvmlnhycxslqbwcx[.]supabase[.]co/functions/v1/chat-api-proxy/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(/v1)?(/(responses|messages|message|chat/completions))?/?$'
  ),
  version bigint not null default 0 check (version >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, id)
);
alter table public.chat_custom_models drop constraint if exists chat_custom_models_base_url_check;
alter table public.chat_custom_models add constraint chat_custom_models_base_url_check check (
  base_url ~ '^https://jgezpvmlnhycxslqbwcx[.]supabase[.]co/functions/v1/chat-api-proxy/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(/v1)?(/(responses|messages|message|chat/completions))?/?$'
);
create index if not exists chat_custom_models_user_idx
  on public.chat_custom_models(user_id, updated_at desc);
alter table public.chat_custom_models enable row level security;
revoke all on public.chat_custom_models from public, anon, authenticated;
grant select, insert, update, delete on public.chat_custom_models to service_role;

create or replace function public.chat_model_access_get(
  p_actor_user_id uuid, p_model_id uuid
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_model_id is null or not exists (select 1 from public.chat_models where id = p_model_id) then
    raise exception 'Unknown model' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'model_id', p_model_id,
    'visibility', (select visibility from public.chat_models where id = p_model_id),
    'version', (select coalesce(extract(epoch from updated_at) * 1000, 0)::bigint from public.chat_models where id = p_model_id),
    'user_ids', coalesce((select jsonb_agg(user_id order by user_id) from public.chat_model_access where model_id = p_model_id), '[]'::jsonb)
  );
end;
$$;

create or replace function public.chat_model_access_save(
  p_actor_user_id uuid, p_model_id uuid, p_visibility text,
  p_user_ids uuid[], p_expected_version bigint
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_version bigint; v_count integer;
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_model_id is null or p_visibility not in ('all','assigned') or p_user_ids is null
    or p_expected_version is null or p_expected_version < 0 then
    raise exception 'Invalid model access arguments' using errcode = '22023';
  end if;
  if not exists (select 1 from public.chat_models where id = p_model_id) then
    raise exception 'Unknown model' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_user_ids) as u where u is null)
    or (select count(*) from unnest(p_user_ids)) <> (select count(distinct u) from unnest(p_user_ids) as u)
    or cardinality(p_user_ids) > 10000
    or exists (select 1 from unnest(p_user_ids) as u where not exists (select 1 from auth.users where id = u)) then
    raise exception 'Invalid user list' using errcode = '22023';
  end if;
  if p_visibility = 'assigned' and cardinality(p_user_ids) = 0 then
    -- An empty assigned list is valid and intentionally makes the model private.
    null;
  end if;
  select coalesce(extract(epoch from updated_at) * 1000, 0)::bigint into v_version
    from public.chat_models where id = p_model_id for update;
  if v_version <> p_expected_version then return jsonb_build_object('code','conflict'); end if;
  update public.chat_models set visibility = p_visibility, updated_at = clock_timestamp() where id = p_model_id;
  delete from public.chat_model_access where model_id = p_model_id;
  insert into public.chat_model_access(model_id,user_id,created_by)
    select p_model_id, u, p_actor_user_id from unnest(p_user_ids) as u;
  select coalesce(extract(epoch from updated_at) * 1000, 0)::bigint into v_version
    from public.chat_models where id = p_model_id;
  return jsonb_build_object('model_id',p_model_id,'visibility',p_visibility,'version',v_version,
    'user_ids',coalesce((select jsonb_agg(user_id order by user_id) from public.chat_model_access where model_id=p_model_id),'[]'::jsonb));
end;
$$;

create or replace function public.chat_custom_model_list(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if p_user_id is null or not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'Invalid user' using errcode = '22023';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(c) order by c.updated_at desc)
    from public.chat_custom_models c where c.user_id = p_user_id), '[]'::jsonb);
end;
$$;

create or replace function public.chat_custom_model_save(
  p_user_id uuid, p_id uuid, p_display_name text, p_model_key text,
  p_base_url text, p_expected_version bigint
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v public.chat_custom_models; v_id uuid;
begin
  if p_user_id is null or not exists (select 1 from auth.users where id = p_user_id)
    or p_id is null or p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 120
    or p_model_key is null or char_length(btrim(p_model_key)) not between 1 and 160
    or p_base_url is null or p_base_url !~ '^https://jgezpvmlnhycxslqbwcx[.]supabase[.]co/functions/v1/chat-api-proxy/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(/v1)?(/(responses|messages|message|chat/completions))?/?$'
    or p_expected_version is null or p_expected_version < 0 then
    raise exception 'Invalid custom model' using errcode = '22023';
  end if;
  select * into v from public.chat_custom_models where id=p_id and user_id=p_user_id for update;
  if not found and exists (select 1 from public.chat_custom_models where id=p_id) then
    raise exception 'Custom model belongs to another user' using errcode = '42501';
  end if;
  if found and v.version <> p_expected_version then return jsonb_build_object('code','conflict'); end if;
  if not found and p_expected_version <> 0 then return jsonb_build_object('code','conflict'); end if;
  v_id := p_id;
  insert into public.chat_custom_models(id,user_id,display_name,model_key,base_url,version)
    values(v_id,p_user_id,btrim(p_display_name),btrim(p_model_key),regexp_replace(p_base_url,'/$',''),0)
    on conflict (id) do update set display_name=excluded.display_name, model_key=excluded.model_key,
      base_url=excluded.base_url, version=public.chat_custom_models.version+1, updated_at=clock_timestamp()
    returning * into v;
  return to_jsonb(v);
end;
$$;

create or replace function public.chat_custom_model_delete(
  p_user_id uuid, p_id uuid, p_expected_version bigint
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v public.chat_custom_models;
begin
  if p_user_id is null or p_id is null or p_expected_version is null or p_expected_version < 0 then
    raise exception 'Invalid custom model delete' using errcode = '22023';
  end if;
  select * into v from public.chat_custom_models where id=p_id and user_id=p_user_id for update;
  if not found then return jsonb_build_object('code','not_found'); end if;
  if v.version <> p_expected_version then return jsonb_build_object('code','conflict'); end if;
  delete from public.chat_custom_models where id=p_id and user_id=p_user_id;
  return jsonb_build_object('deleted',true,'id',p_id);
end;
$$;

create or replace function public.chat_model_delete(
  p_actor_user_id uuid, p_model_id uuid, p_expected_version bigint
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v public.chat_models; v_version bigint;
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_model_id is null or p_expected_version is null or p_expected_version < 0 then
    raise exception 'Invalid model delete' using errcode = '22023';
  end if;
  select * into v from public.chat_models where id = p_model_id for update;
  if not found then return jsonb_build_object('code','not_found'); end if;
  if v.deleted_at is not null then return jsonb_build_object('code','deleted'); end if;
  v_version := coalesce(extract(epoch from v.updated_at) * 1000, 0)::bigint;
  if v_version <> p_expected_version then return jsonb_build_object('code','conflict'); end if;
  -- 墓碑删除：保留 usage 审计引用，同时让 catalog/可用性判断彻底看不到它。
  update public.chat_models
    set enabled = false, deleted_at = clock_timestamp(), updated_at = clock_timestamp()
    where id = p_model_id returning * into v;
  delete from public.chat_model_access where model_id = p_model_id;
  return jsonb_build_object('deleted', true, 'id', p_model_id, 'model_key', v.model_key);
end;
$$;

create or replace function public.chat_provider_delete(
  p_actor_user_id uuid, p_provider_id uuid
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v public.chat_providers; v_models integer;
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_provider_id is null then
    raise exception 'Invalid provider delete' using errcode = '22023';
  end if;
  select * into v from public.chat_providers where id = p_provider_id for update;
  if not found then return jsonb_build_object('code','not_found'); end if;
  if v.deleted_at is not null then return jsonb_build_object('code','deleted'); end if;
  -- 供应商删除会连带墓碑其下所有模型：留下可用模型却指向已删供应商只会造成孤儿配置。
  select count(*) into v_models from public.chat_models where provider_id = p_provider_id and deleted_at is null;
  update public.chat_models
    set enabled = false, deleted_at = clock_timestamp(), updated_at = clock_timestamp()
    where provider_id = p_provider_id and deleted_at is null;
  delete from public.chat_model_access
    where model_id in (select id from public.chat_models where provider_id = p_provider_id);
  update public.chat_providers
    set enabled = false, deleted_at = clock_timestamp(), updated_at = clock_timestamp()
    where id = p_provider_id returning * into v;
  return jsonb_build_object('deleted', true, 'id', p_provider_id, 'name', v.name, 'models', v_models);
end;
$$;

revoke all on function public.chat_model_access_get(uuid,uuid), public.chat_model_access_save(uuid,uuid,text,uuid[],bigint),
  public.chat_custom_model_list(uuid), public.chat_custom_model_save(uuid,uuid,text,text,text,bigint),
  public.chat_custom_model_delete(uuid,uuid,bigint),
  public.chat_model_delete(uuid,uuid,bigint), public.chat_provider_delete(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.chat_model_access_get(uuid,uuid), public.chat_model_access_save(uuid,uuid,text,uuid[],bigint),
  public.chat_custom_model_list(uuid), public.chat_custom_model_save(uuid,uuid,text,text,text,bigint),
  public.chat_custom_model_delete(uuid,uuid,bigint),
  public.chat_model_delete(uuid,uuid,bigint), public.chat_provider_delete(uuid,uuid)
  to service_role;

create table if not exists public.chat_usage (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_name text,
  username text,
  provider_name text,
  model_name text,
  action text not null check (action in ('respond', 'admin_test')),
  provider_id uuid not null references public.chat_providers(id) on delete restrict,
  model_id uuid not null references public.chat_models(id) on delete restrict,
  model_key text not null,
  input_bytes integer not null check (input_bytes between 0 and 12582912),
  max_output_tokens integer not null check (max_output_tokens between 1 and 131072),
  reasoning_effort text,
  status text not null default 'audited' check (status in ('audited', 'upstream_started', 'completed', 'incomplete', 'interrupted', 'failed', 'cancelled')),
  upstream_status integer,
  input_tokens integer,
  output_tokens integer,
  total_tokens integer,
  error_code text,
  started_at timestamptz not null default timezone('utc', now()),
  finished_at timestamptz
);

-- Existing installations also need the immutable display-name snapshots.
alter table public.chat_usage
  add column if not exists username text,
  add column if not exists provider_name text,
  add column if not exists model_name text;

-- Keep existing installations in sync with the interrupted-stream audit status.
alter table public.chat_usage drop constraint if exists chat_usage_status_check;
alter table public.chat_usage add constraint chat_usage_status_check
  check (status in ('audited', 'upstream_started', 'completed', 'incomplete', 'interrupted', 'failed', 'cancelled'));

create index if not exists chat_usage_started_idx
  on public.chat_usage (started_at desc);
create index if not exists chat_usage_user_started_idx
  on public.chat_usage (user_id, started_at desc);
create index if not exists chat_usage_model_started_idx
  on public.chat_usage (model_id, started_at desc);

create table if not exists public.chat_generation_leases (
  user_id uuid primary key references auth.users(id) on delete cascade,
  request_id uuid not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.chat_providers enable row level security;
alter table public.chat_models enable row level security;
alter table public.chat_usage enable row level security;
alter table public.chat_generation_leases enable row level security;

revoke all on table public.chat_providers, public.chat_models, public.chat_usage, public.chat_generation_leases from public, anon, authenticated;
grant select, insert, update, delete on table public.chat_providers, public.chat_models, public.chat_usage, public.chat_generation_leases to service_role;

create or replace function public.chat_acquire_generation_lease(
  p_user_id uuid,
  p_request_id uuid,
  p_expires_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted_count integer;
begin
  if p_user_id is null or p_request_id is null or p_expires_at <= timezone('utc', now()) then
    return false;
  end if;

  -- Legacy lease admission must serialize with retention and quota settlement.
  perform public.chat_quota_lock(p_user_id);
  delete from public.chat_generation_leases
  where user_id = p_user_id and expires_at <= timezone('utc', now());

  insert into public.chat_generation_leases (user_id, request_id, expires_at)
  values (p_user_id, p_request_id, p_expires_at)
  on conflict (user_id) do nothing;

  get diagnostics inserted_count = row_count;
  return inserted_count = 1;
end;
$$;

create or replace function public.chat_release_generation_lease(
  p_user_id uuid,
  p_request_id uuid
)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.chat_generation_leases
  where user_id = p_user_id and request_id = p_request_id;
$$;

-- Settlement paths already know the request id but not the user id. Releasing by
-- request id is equally safe: the request id is a server-generated UUID that was
-- persisted with the lease, and it only removes the matching row.
create or replace function public.chat_release_generation_lease_by_request(
  p_request_id uuid
)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.chat_generation_leases where request_id = p_request_id;
$$;
-- Renew the lease only while the original request still owns it. A mismatch (or
-- an already released/expired lease) is a no-op, so this cannot extend a lease
-- after settlement or steal a newer generation's slot.
create or replace function public.chat_touch_generation_lease(
  p_request_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  if p_request_id is null then return false; end if;
  update public.chat_generation_leases
    set expires_at = clock_timestamp() + interval '3 minutes'
    where request_id = p_request_id;
  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

-- A lease whose request reached a terminal usage status but whose settlement
-- RPC failed would otherwise keep the account busy for the full TTL. Releasing
-- it here does not refund or rewrite the reservation; quota accounting is
-- unchanged and remains conservatively reserved. Only the lease row is removed.
create or replace function public.chat_force_release_terminal_lease(
  p_request_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_updated integer;
begin
  if p_request_id is null then return false; end if;
  select status into v_status from public.chat_usage where request_id = p_request_id;
  if v_status is null or v_status not in ('completed','incomplete','interrupted','failed','cancelled') then
    return false;
  end if;
  delete from public.chat_generation_leases where request_id = p_request_id;
  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

-- User-triggered recovery: a failed or killed generation can leave the
-- per-user lease behind, which makes every later request return 409 busy until
-- the TTL expires. This removes only that user's lease rows. It never touches
-- quota reservations, buckets, usage audits or another account's lease, so a
-- possibly-started upstream request keeps its conservative reservation.
create or replace function public.chat_recover_generations(
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_released integer := 0;
begin
  if p_user_id is null then return jsonb_build_object('released', 0); end if;
  perform public.chat_quota_lock(p_user_id);
  delete from public.chat_generation_leases where user_id = p_user_id;
  get diagnostics v_released = row_count;
  return jsonb_build_object('released', v_released);
end;
$$;

revoke all on function public.chat_acquire_generation_lease(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.chat_release_generation_lease(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_release_generation_lease_by_request(uuid) from public, anon, authenticated;
revoke all on function public.chat_touch_generation_lease(uuid) from public, anon, authenticated;
revoke all on function public.chat_force_release_terminal_lease(uuid) from public, anon, authenticated;
revoke all on function public.chat_recover_generations(uuid) from public, anon, authenticated;
grant execute on function public.chat_acquire_generation_lease(uuid, uuid, timestamptz) to service_role;
grant execute on function public.chat_release_generation_lease(uuid, uuid) to service_role;
grant execute on function public.chat_release_generation_lease_by_request(uuid) to service_role;
grant execute on function public.chat_touch_generation_lease(uuid) to service_role;
grant execute on function public.chat_force_release_terminal_lease(uuid) to service_role;
grant execute on function public.chat_recover_generations(uuid) to service_role;

-- Quotas count input + output tokens, including outstanding reservations. Lease
-- expiry ONLY permits another generation; it never refunds a reservation.
-- All quota operations lock the singleton global row, then the target user row,
-- then reservations/buckets/leases. Keep this order in future RPCs as well.
alter table public.chat_usage
  alter column input_tokens type bigint,
  alter column output_tokens type bigint,
  alter column total_tokens type bigint;
alter table public.chat_usage drop constraint if exists chat_usage_nonnegative_tokens;
alter table public.chat_usage add constraint chat_usage_nonnegative_tokens check (
  (input_tokens is null or input_tokens >= 0) and
  (output_tokens is null or output_tokens >= 0) and
  (total_tokens is null or total_tokens >= 0)
);

create table if not exists public.chat_quota_global (
  singleton boolean primary key default true check (singleton),
  daily_limit bigint check (daily_limit between 0 and 1000000000000),
  version bigint not null default 0 check (version >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
insert into public.chat_quota_global(singleton) values (true) on conflict do nothing;

create table if not exists public.chat_quota_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  daily_limit bigint check (daily_limit between 0 and 1000000000000),
  weekly_limit bigint check (weekly_limit between 0 and 1000000000000),
  monthly_limit bigint check (monthly_limit between 0 and 1000000000000),
  version bigint not null default 0 check (version >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
-- Existing installations gain metadata without inventing a historical actor.
alter table public.chat_quota_global
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by uuid references auth.users(id);
alter table public.chat_quota_users
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by uuid references auth.users(id);

create table if not exists public.chat_blacklist (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text constraint chat_blacklist_reason_length_check check (char_length(reason) <= 1000),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.chat_blacklist drop constraint if exists chat_blacklist_reason_length_check;
alter table public.chat_blacklist add constraint chat_blacklist_reason_length_check
  check (char_length(reason) <= 1000);
create table if not exists public.chat_quota_buckets (
  -- A text scope avoids NULL uniqueness and collision with any real user UUID.
  scope text not null,
  period text not null check (period in ('day', 'week', 'month')),
  starts_at timestamptz not null,
  resets_at timestamptz not null check (resets_at > starts_at),
  used bigint not null default 0 check (used >= 0),
  primary key (scope, period, starts_at),
  check (scope = 'global' or scope ~ '^user:[0-9a-f-]{36}$'),
  check (scope <> 'global' or period = 'day')
);
create table if not exists public.chat_quota_reservations (
  request_id uuid primary key references public.chat_usage(request_id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  input_tokens bigint not null check (input_tokens >= 0),
  reserved_tokens bigint not null check (reserved_tokens >= input_tokens),
  settled_tokens bigint check (settled_tokens >= 0),
  settled_at timestamptz,
  refunded boolean not null default false,
  check ((settled_at is null) = (settled_tokens is null)),
  check (not refunded or settled_tokens = 0)
);
create table if not exists public.chat_quota_allocations (
  request_id uuid not null references public.chat_quota_reservations(request_id) on delete restrict,
  scope text not null,
  period text not null,
  starts_at timestamptz not null,
  primary key (request_id, scope, period),
  foreign key (scope, period, starts_at)
    references public.chat_quota_buckets(scope, period, starts_at) on delete restrict
);

alter table public.chat_quota_global enable row level security;
alter table public.chat_quota_users enable row level security;
alter table public.chat_blacklist enable row level security;
alter table public.chat_quota_buckets enable row level security;
alter table public.chat_quota_reservations enable row level security;
alter table public.chat_quota_allocations enable row level security;
revoke all on table public.chat_quota_global, public.chat_quota_users,
  public.chat_blacklist, public.chat_quota_buckets, public.chat_quota_reservations,
  public.chat_quota_allocations from public, anon, authenticated;
grant select, insert, update, delete on table public.chat_quota_global,
  public.chat_quota_users, public.chat_blacklist, public.chat_quota_buckets,
  public.chat_quota_reservations, public.chat_quota_allocations to service_role;

-- No email/name bootstrap or fallback: a missing admin table fails closed.
create or replace function public.chat_quota_assert_admin(p_actor_user_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_admin boolean;
begin
  if p_actor_user_id is null or not exists (
    select 1 from auth.users where id = p_actor_user_id
  ) then raise exception 'Invalid actor' using errcode = '42501'; end if;
  execute 'select exists (select 1 from public.club_super_admins where user_id = $1)'
    into v_admin using p_actor_user_id;
  if not v_admin then raise exception 'Administrator required' using errcode = '42501'; end if;
end;
$$;

create or replace function public.chat_quota_lock(p_user_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform 1 from public.chat_quota_global where singleton for update;
  if p_user_id is not null then
    if not exists (select 1 from auth.users where id = p_user_id) then
      raise exception 'Unknown user' using errcode = '22023';
    end if;
    insert into public.chat_quota_users(user_id) values (p_user_id) on conflict do nothing;
    perform 1 from public.chat_quota_users where user_id = p_user_id for update;
  end if;
end;
$$;

create or replace function public.chat_quota_get(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public
set timezone = 'UTC' as $$
declare
  v_global public.chat_quota_global%rowtype;
  v_user public.chat_quota_users%rowtype;
  v_now timestamp;
  v_start timestamptz;
  v_reset timestamptz;
  v_period text;
  v_limit bigint;
  v_used bigint;
  v_global_used bigint;
  v_global_reset timestamptz;
  v_reason text;
  v_blocked boolean;
  v_periods jsonb := '[]'::jsonb;
begin
  perform public.chat_quota_lock(p_user_id);
  v_now := clock_timestamp() at time zone 'UTC';
  select * into v_global from public.chat_quota_global where singleton;
  select * into v_user from public.chat_quota_users where user_id = p_user_id;
  v_global_reset := (date_trunc('day', v_now) + interval '1 day') at time zone 'UTC';
  select coalesce((select used from public.chat_quota_buckets
    where scope = 'global' and period = 'day'
      and starts_at = date_trunc('day', v_now) at time zone 'UTC'), 0) into v_global_used;
  foreach v_period in array array['day','week','month'] loop
    v_start := date_trunc(v_period, v_now) at time zone 'UTC';
    v_reset := (date_trunc(v_period, v_now) + case v_period
      when 'day' then interval '1 day' when 'week' then interval '1 week'
      else interval '1 month' end) at time zone 'UTC';
    v_limit := case v_period when 'day' then v_user.daily_limit
      when 'week' then v_user.weekly_limit else v_user.monthly_limit end;
    select coalesce((select used from public.chat_quota_buckets
      where scope = 'user:' || p_user_id::text and period = v_period and starts_at = v_start), 0)
      into v_used;
    v_periods := v_periods || jsonb_build_array(jsonb_build_object(
      'period', v_period, 'limit', v_limit, 'used', v_used,
      'remaining', case when v_limit is null then null else greatest(0, v_limit - v_used) end,
      'resets_at', v_reset));
  end loop;
  select reason into v_reason from public.chat_blacklist where user_id = p_user_id;
  v_blocked := found;
  return jsonb_build_object(
    'global', jsonb_build_object('daily_limit', v_global.daily_limit, 'version', v_global.version,
      'used', v_global_used, 'remaining', case when v_global.daily_limit is null then null
      else greatest(0, v_global.daily_limit - v_global_used) end, 'resets_at', v_global_reset),
    'user', jsonb_build_object('daily_limit', v_user.daily_limit, 'weekly_limit', v_user.weekly_limit,
      'monthly_limit', v_user.monthly_limit, 'version', coalesce(v_user.version, 0)),
    'periods', v_periods, 'blacklisted', v_blocked, 'reason', v_reason);
end;
$$;

create or replace function public.chat_quota_save(
  p_actor_user_id uuid, p_user_id uuid, p_daily_limit bigint,
  p_weekly_limit bigint, p_monthly_limit bigint, p_expected_version bigint
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_version bigint;
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_expected_version is null or p_expected_version < 0
    or p_daily_limit not between 0 and 1000000000000
    or p_weekly_limit not between 0 and 1000000000000
    or p_monthly_limit not between 0 and 1000000000000 then
    raise exception 'Invalid limit/version' using errcode = '22023';
  end if;
  if p_user_id is null and (p_weekly_limit is not null or p_monthly_limit is not null) then
    raise exception 'Global quota supports daily limit only' using errcode = '22023';
  end if;
  perform public.chat_quota_lock(p_user_id);
  if p_user_id is null then
    select version into v_version from public.chat_quota_global where singleton;
  else
    select version into v_version from public.chat_quota_users where user_id = p_user_id;
  end if;
  if v_version <> p_expected_version then return jsonb_build_object('code','conflict'); end if;
  if p_user_id is null then
    update public.chat_quota_global set daily_limit = p_daily_limit, version = version + 1,
      updated_by = p_actor_user_id, updated_at = clock_timestamp() where singleton;
  else
    update public.chat_quota_users set daily_limit = p_daily_limit,
      weekly_limit = p_weekly_limit, monthly_limit = p_monthly_limit, version = version + 1,
      updated_by = p_actor_user_id, updated_at = clock_timestamp()
      where user_id = p_user_id;
  end if;
  return public.chat_quota_get(p_user_id);
end;
$$;

create or replace function public.chat_blacklist_set(
  p_actor_user_id uuid, p_user_id uuid, p_blocked boolean, p_reason text
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_user_id is null or p_blocked is null then
    raise exception 'User and blocked are required' using errcode = '22023';
  end if;
  -- Reject the supplied value before trimming, including on unblock requests.
  if char_length(p_reason) > 1000 then
    raise exception 'Blacklist reason exceeds 1000 characters' using errcode = '22023';
  end if;
  perform public.chat_quota_lock(p_user_id);
  if p_blocked then
    insert into public.chat_blacklist(user_id, reason, updated_by)
      values (p_user_id, nullif(btrim(p_reason), ''), p_actor_user_id)
      on conflict (user_id) do update set reason = excluded.reason,
        updated_by = excluded.updated_by, updated_at = clock_timestamp();
  else
    delete from public.chat_blacklist where user_id = p_user_id;
  end if;
  return public.chat_quota_get(p_user_id);
end;
$$;

create or replace function public.chat_user_directory(p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  -- One aggregate row is not truncated by PostgREST's row cap. Includes unbound
  -- auth accounts; no silent LIMIT or incomplete client-side join.
  return jsonb_build_object('users', (
    select coalesce(jsonb_agg(jsonb_build_object('user_id', u.id,
      'username', coalesce(p.username, u.raw_user_meta_data->>'username', u.email, u.id::text),
      'member_name', p.member_name, 'bound', p.user_id is not null) order by u.id), '[]'::jsonb)
    from auth.users u left join public.club_member_profiles p on p.user_id = u.id
  ), 'blacklist', (
    select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id, 'reason', reason)
      order by user_id), '[]'::jsonb) from public.chat_blacklist
  ));
end;
$$;

create or replace function public.chat_begin_generation(
  p_user_id uuid, p_request_id uuid, p_input_tokens bigint,
  p_output_tokens integer, p_audit jsonb
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_snapshot jsonb;
  v_period jsonb;
  v_remaining bigint;
  v_output bigint;
  v_reserved bigint;
  v_now timestamp;
  v_name text;
  v_start timestamptz;
  v_reset timestamptz;
begin
  if p_user_id is null or p_request_id is null or p_input_tokens is null
    or p_input_tokens < 0 or p_output_tokens is null or p_output_tokens not between 1 and 131072
    or p_audit is null or jsonb_typeof(p_audit) <> 'object' then
    raise exception 'Invalid generation arguments' using errcode = '22023';
  end if;
  perform public.chat_quota_lock(p_user_id);
  -- Capture snapshot/time AFTER waiting for locks, not transaction-start now().
  v_snapshot := public.chat_quota_get(p_user_id);
  -- Derive the reservation calendar from the very same snapshot even if UTC
  -- midnight passes between statements; no stale quota/new bucket mismatch.
  v_now := ((v_snapshot->'global'->>'resets_at')::timestamptz at time zone 'UTC') - interval '1 day';
  if (v_snapshot->>'blacklisted')::boolean then
    return jsonb_build_object('allowed', false, 'code','blacklisted', 'max_output_tokens',0,
      'quota_limited', false, 'quota',v_snapshot);
  end if;
  -- Duplicate request IDs are never allowed to start another upstream call.
  if exists (select 1 from public.chat_usage where request_id = p_request_id) then
    return jsonb_build_object('allowed',false,'code','duplicate_request','max_output_tokens',0,
      'quota_limited',false,'quota',v_snapshot);
  end if;
  if exists (select 1 from public.chat_generation_leases
    where user_id = p_user_id and expires_at > clock_timestamp()) then
    return jsonb_build_object('allowed',false,'code','busy','max_output_tokens',0,
      'quota_limited',false,'quota',v_snapshot);
  end if;
  v_output := p_output_tokens;
  v_remaining := (v_snapshot->'global'->>'remaining')::bigint;
  if v_remaining is not null then v_output := least(v_output, v_remaining - p_input_tokens); end if;
  for v_period in select value from jsonb_array_elements(v_snapshot->'periods') loop
    v_remaining := (v_period->>'remaining')::bigint;
    if v_remaining is not null then v_output := least(v_output, v_remaining - p_input_tokens); end if;
  end loop;
  if v_output < 1 then
    return jsonb_build_object('allowed',false,'code','quota_exceeded','max_output_tokens',0,
      'quota_limited',true,'quota',v_snapshot);
  end if;
  -- Numeric intermediate prevents overflowing bigint before validation.
  if p_input_tokens::numeric + v_output > 9223372036854775807 then
    raise exception 'Token reservation overflow' using errcode = '22003';
  end if;
  v_reserved := p_input_tokens + v_output;
  insert into public.chat_usage(request_id,user_id,member_name,username,provider_name,model_name,
    action,provider_id,model_id,model_key,input_bytes,max_output_tokens,reasoning_effort,status,started_at)
  values (p_request_id,p_user_id,p_audit->>'member_name',p_audit->>'username',
    p_audit->>'provider_name',p_audit->>'model_name',p_audit->>'action',
    (p_audit->>'provider_id')::uuid,(p_audit->>'model_id')::uuid,p_audit->>'model_key',
    (p_audit->>'input_bytes')::integer,v_output::integer,p_audit->>'reasoning_effort',
    'audited',clock_timestamp());
  insert into public.chat_quota_reservations(request_id,user_id,input_tokens,reserved_tokens)
    values (p_request_id,p_user_id,p_input_tokens,v_reserved);
  foreach v_name in array array['global','day','week','month'] loop
    v_start := date_trunc(case when v_name = 'global' then 'day' else v_name end, v_now) at time zone 'UTC';
    v_reset := (date_trunc(case when v_name = 'global' then 'day' else v_name end, v_now)
      + case v_name when 'month' then interval '1 month' when 'week' then interval '1 week'
      else interval '1 day' end) at time zone 'UTC';
    insert into public.chat_quota_buckets(scope,period,starts_at,resets_at,used)
      values (case when v_name = 'global' then 'global' else 'user:' || p_user_id::text end,
        case when v_name = 'global' then 'day' else v_name end,v_start,v_reset,v_reserved)
      on conflict (scope,period,starts_at) do update
        set used = public.chat_quota_buckets.used + excluded.used;
    insert into public.chat_quota_allocations(request_id,scope,period,starts_at)
      values (p_request_id,case when v_name = 'global' then 'global' else 'user:' || p_user_id::text end,
        case when v_name = 'global' then 'day' else v_name end,v_start);
  end loop;
  delete from public.chat_generation_leases where user_id = p_user_id and expires_at <= clock_timestamp();
  insert into public.chat_generation_leases(user_id,request_id,expires_at)
    values (p_user_id,p_request_id,clock_timestamp() + interval '3 minutes');
  return jsonb_build_object('allowed',true,'max_output_tokens',v_output,
    'quota_limited',v_output < p_output_tokens,'quota',public.chat_quota_get(p_user_id));
end;
$$;

create or replace function public.chat_finish_generation(
  p_request_id uuid, p_patch jsonb, p_refund boolean default false
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_user_id uuid;
  v_res public.chat_quota_reservations%rowtype;
  v_audit public.chat_usage%rowtype;
  v_input bigint;
  v_output bigint;
  v_total bigint;
  v_actual bigint;
  v_status text;
begin
  if p_request_id is null or p_patch is null or jsonb_typeof(p_patch) <> 'object'
    or p_refund is null then
    raise exception 'Invalid settlement arguments' using errcode = '22023';
  end if;
  select user_id into v_user_id from public.chat_quota_reservations where request_id = p_request_id;
  if not found then raise exception 'Unknown reservation' using errcode = '22023'; end if;
  perform public.chat_quota_lock(v_user_id);
  select * into v_res from public.chat_quota_reservations where request_id = p_request_id for update;
  -- First settlement wins, including its audit and refund decision.
  if v_res.settled_at is not null then return public.chat_quota_get(v_user_id); end if;
  select * into v_audit from public.chat_usage where request_id = p_request_id for update;
  v_input := coalesce((p_patch->>'input_tokens')::bigint, v_audit.input_tokens);
  v_output := coalesce((p_patch->>'output_tokens')::bigint, v_audit.output_tokens);
  v_total := coalesce((p_patch->>'total_tokens')::bigint, v_audit.total_tokens);
  if v_input < 0 or v_output < 0 or v_total < 0 then
    raise exception 'Negative usage' using errcode = '22023';
  end if;
  v_status := coalesce(p_patch->>'status', 'failed');
  if v_status not in ('completed','incomplete','interrupted','failed','cancelled') then
    raise exception 'Final status required' using errcode = '22023';
  end if;
  if p_refund then
    -- The caller additionally guarantees no upstream request started. Refuse
    -- any persisted/patch evidence to the contrary; expiry is never evidence.
    if v_audit.status <> 'audited' or v_audit.upstream_status is not null
      or p_patch->>'upstream_status' is not null or v_input is not null
      or v_output is not null or v_total is not null or v_status not in ('failed','cancelled') then
      raise exception 'Refund requires guaranteed not-started request' using errcode = '22023';
    end if;
    v_actual := 0;
  elsif v_total is not null or (v_input is not null and v_output is not null) then
    -- A reported total may omit reasoning tokens in some providers; never
    -- accept less than input+output. Missing input uses the reserved estimate.
    if coalesce(v_input,v_res.input_tokens)::numeric + coalesce(v_output,0) > 9223372036854775807 then
      raise exception 'Actual token usage overflow' using errcode = '22003';
    end if;
    v_actual := greatest(coalesce(v_total,0), coalesce(v_input,v_res.input_tokens) + coalesce(v_output,0));
  else
    -- Incomplete/missing usage is not a refund. Preserve the reservation, and
    -- never undercount even partial usage evidence that exceeds that reserve.
    if coalesce(v_input,v_res.input_tokens)::numeric + coalesce(v_output,0) > 9223372036854775807 then
      raise exception 'Actual token usage overflow' using errcode = '22003';
    end if;
    v_actual := greatest(v_res.reserved_tokens,
      coalesce(v_input,v_res.input_tokens) + coalesce(v_output,0));
  end if;
  update public.chat_quota_buckets b set used = b.used - v_res.reserved_tokens + v_actual
    from public.chat_quota_allocations a where a.request_id = p_request_id
      and b.scope = a.scope and b.period = a.period and b.starts_at = a.starts_at;
  update public.chat_usage set status = v_status,
    upstream_status = coalesce((p_patch->>'upstream_status')::integer, upstream_status),
    input_tokens = v_input, output_tokens = v_output,
    total_tokens = case when v_total is not null or (v_input is not null and v_output is not null)
      then v_actual else null end,
    error_code = p_patch->>'error_code', finished_at = clock_timestamp()
    where request_id = p_request_id;
  update public.chat_quota_reservations set settled_tokens = v_actual,
    settled_at = clock_timestamp(), refunded = p_refund where request_id = p_request_id;
  -- Do not release a newer lease acquired after this request's lease expired.
  delete from public.chat_generation_leases where user_id = v_user_id and request_id = p_request_id;
  return public.chat_quota_get(v_user_id);
end;
$$;

revoke all on function public.chat_quota_assert_admin(uuid), public.chat_quota_lock(uuid),
  public.chat_quota_get(uuid), public.chat_quota_save(uuid,uuid,bigint,bigint,bigint,bigint),
  public.chat_blacklist_set(uuid,uuid,boolean,text), public.chat_user_directory(uuid),
  public.chat_begin_generation(uuid,uuid,bigint,integer,jsonb),
  public.chat_finish_generation(uuid,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.chat_quota_get(uuid),
  public.chat_quota_save(uuid,uuid,bigint,bigint,bigint,bigint),
  public.chat_blacklist_set(uuid,uuid,boolean,text), public.chat_user_directory(uuid),
  public.chat_begin_generation(uuid,uuid,bigint,integer,jsonb),
  public.chat_finish_generation(uuid,jsonb,boolean) to service_role;

-- Administrative usage is read-only. The entire result uses one SQL snapshot
-- and one database timestamp; filters never narrow the 90 * 24 hour summary.
create or replace function public.chat_admin_usage(
  p_actor_user_id uuid, p_page integer, p_page_size integer,
  p_from timestamptz default null, p_to timestamptz default null
)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public
set timezone = 'UTC' as $$
declare v_result jsonb;
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_page is null or p_page not between 1 and 100000
    or p_page_size is null or p_page_size not between 1 and 200
    or (p_from is not null and not isfinite(p_from))
    or (p_to is not null and not isfinite(p_to))
    or p_from > p_to then
    raise exception 'Invalid usage page/date range' using errcode = '22023';
  end if;
  with bounds as materialized (
    select clock_timestamp() as as_of
  ), retained as materialized (
    select u.request_id,u.user_id,u.member_name,u.username,u.model_key,u.model_name,
      u.provider_name,u.action,u.input_bytes,u.max_output_tokens,u.reasoning_effort,
      u.status,u.upstream_status,u.input_tokens,u.output_tokens,u.total_tokens,
      u.error_code,u.started_at,u.finished_at
    from public.chat_usage u cross join bounds b
    where u.started_at >= b.as_of - interval '2160 hours' and u.started_at < b.as_of
  ), filtered as materialized (
    select * from retained
    where (p_from is null or started_at >= p_from) and (p_to is null or started_at <= p_to)
  ), page_rows as (
    select * from filtered order by started_at desc, request_id desc
    limit p_page_size offset ((p_page::bigint - 1) * p_page_size)
  )
  select jsonb_build_object(
    'usage', (select coalesce(jsonb_agg(to_jsonb(r) order by r.started_at desc,r.request_id desc), '[]'::jsonb) from page_rows r),
    'page', p_page, 'pageSize', p_page_size,
    'total', (select count(*) from filtered),
    'summary', (select jsonb_build_object('total_records',count(*),
      -- SUM(bigint) is numeric: preserve exact totals beyond JS safe integers.
      'total_tokens',coalesce(sum(total_tokens),0)::text) from retained),
    'window_start', b.as_of - interval '2160 hours', 'window_end', b.as_of
  ) into v_result from bounds b;
  return v_result;
end;
$$;

-- At most 1000 terminal, settled requests per invocation keeps global-lock
-- occupancy bounded. Outstanding reservations remain settleable after lease
-- expiry; audited/upstream_started rows are also protected for legacy callers.
-- No quota bucket, limit, or refund is changed by retention.
create or replace function public.chat_cleanup_usage()
returns integer language plpgsql security definer set search_path = pg_catalog, public
set timezone = 'UTC' as $$
declare
  v_as_of timestamptz;
  v_requests uuid[];
  v_deleted integer;
begin
  perform public.chat_quota_lock(null);
  v_as_of := clock_timestamp();
  select array_agg(request_id) into v_requests from (
    select u.request_id from public.chat_usage u
    where u.started_at < v_as_of - interval '2160 hours'
      and u.status not in ('audited','upstream_started')
      and u.finished_at is not null
      and not exists (select 1 from public.chat_quota_reservations r
        where r.request_id=u.request_id and r.settled_at is null)
      and not exists (select 1 from public.chat_generation_leases l
        where l.request_id=u.request_id and l.expires_at > v_as_of)
    order by u.started_at,u.request_id limit 1000
  ) candidates;
  if v_requests is null then return 0; end if;
  -- Preserve global -> users -> reservations -> audits -> leases ordering.
  perform 1 from public.chat_quota_users where user_id in (
    select user_id from public.chat_usage where request_id=any(v_requests)
  ) order by user_id for update;
  perform 1 from public.chat_quota_reservations where request_id=any(v_requests)
    order by request_id for update;
  select array_agg(request_id) into v_requests from (
    select u.request_id from public.chat_usage u
    where u.request_id=any(v_requests)
      and u.started_at < v_as_of - interval '2160 hours'
      and u.status not in ('audited','upstream_started')
      and u.finished_at is not null
      and not exists (select 1 from public.chat_quota_reservations r
        where r.request_id=u.request_id and r.settled_at is null)
      and not exists (select 1 from public.chat_generation_leases l
        where l.request_id=u.request_id and l.expires_at > v_as_of)
    order by u.request_id for update of u skip locked
  ) locked_candidates;
  if v_requests is null then return 0; end if;
  delete from public.chat_quota_allocations where request_id=any(v_requests);
  delete from public.chat_quota_reservations where request_id=any(v_requests) and settled_at is not null;
  delete from public.chat_generation_leases where request_id=any(v_requests) and expires_at <= v_as_of;
  delete from public.chat_usage where request_id=any(v_requests);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.chat_admin_usage(uuid,integer,integer,timestamptz,timestamptz),
  public.chat_cleanup_usage() from public, anon, authenticated;
grant execute on function public.chat_admin_usage(uuid,integer,integer,timestamptz,timestamptz),
  public.chat_cleanup_usage() to service_role;

-- Supabase supports pg_cron. Disposable PostgreSQL without it still migrates,
-- but deployment must configure an external hourly scheduler if this warns.
do $$
declare v_job bigint;
begin
  if not exists (select 1 from pg_extension where extname='pg_cron') then
    if not exists (select 1 from pg_available_extensions where name='pg_cron') then
      raise warning 'Chat retention: pg_cron unavailable. REQUIRED: external hourly scheduler must execute select public.chat_cleanup_usage(); until the expired backlog is drained.';
      return;
    end if;
    begin
      create extension if not exists pg_cron;
    exception when others then
      raise warning 'Chat retention: cannot install pg_cron (%). REQUIRED: configure an external hourly scheduler for select public.chat_cleanup_usage();', SQLERRM;
      return;
    end;
  end if;
  begin
    -- Replace existing jobs by name, including any historical duplicates.
    for v_job in execute 'select jobid from cron.job where jobname = ''chat-usage-retention-90d''' loop
      execute 'select cron.unschedule($1)' using v_job;
    end loop;
    execute 'select cron.schedule($1,$2,$3)' using 'chat-usage-retention-90d', '0 * * * *',
      'select public.chat_cleanup_usage();';
  exception when others then
    raise warning 'Chat retention: hourly pg_cron scheduling failed (%). REQUIRED: configure an external hourly scheduler for select public.chat_cleanup_usage();', SQLERRM;
  end;
end;
$$;

-- Independent Responses gateway. All admission and mutations lock route first,
-- then key. Expiry recovers capacity after worker termination; no payload stored.
create table if not exists public.chat_proxy_routes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  base_url text not null check (char_length(base_url) between 10 and 2048),
  secret_name text not null check (secret_name ~ '^CHAT_KEY_[A-Z0-9_]{1,80}$'),
  enabled boolean not null default true,
  exposed_model_ids jsonb not null default '[]'::jsonb,
  deleted_at timestamptz,
  version bigint not null default 1 check (version > 0),
  created_by uuid references auth.users(id), updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.chat_proxy_routes add column if not exists deleted_at timestamptz;
alter table public.chat_proxy_routes add column if not exists exposed_model_ids jsonb not null default '[]'::jsonb;
create table if not exists public.chat_proxy_keys (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.chat_proxy_routes(id),
  label text not null check (char_length(trim(label)) between 1 and 120),
  key_hash text not null unique check (key_hash ~ '^[a-f0-9]{64}$'),
  key_prefix text not null, key_last4 text not null,
  enabled boolean not null default true, revoked_at timestamptz,
  version bigint not null default 1 check (version > 0),
  created_by uuid references auth.users(id), updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.chat_proxy_leases (
  request_id uuid primary key,
  route_id uuid not null references public.chat_proxy_routes(id),
  key_id uuid not null references public.chat_proxy_keys(id),
  created_at timestamptz not null default now(), expires_at timestamptz not null
);
create index if not exists chat_proxy_leases_route_idx on public.chat_proxy_leases(route_id, expires_at);
create index if not exists chat_proxy_leases_key_idx on public.chat_proxy_leases(key_id, expires_at);
alter table public.chat_proxy_routes enable row level security;
alter table public.chat_proxy_keys enable row level security;
alter table public.chat_proxy_leases enable row level security;
revoke all on public.chat_proxy_routes, public.chat_proxy_keys, public.chat_proxy_leases from public, anon, authenticated;
grant select, insert, update, delete on public.chat_proxy_routes, public.chat_proxy_keys, public.chat_proxy_leases to service_role;

create or replace function public.chat_proxy_key_metadata(k public.chat_proxy_keys)
returns jsonb language sql immutable set search_path=public as $$
  select jsonb_build_object('id',k.id,'route_id',k.route_id,'label',k.label,
    'key_prefix',k.key_prefix,'key_last4',k.key_last4,'enabled',k.enabled,
    'revoked_at',k.revoked_at,'version',k.version,'created_at',k.created_at);
$$;
revoke all on function public.chat_proxy_key_metadata(public.chat_proxy_keys) from public,anon,authenticated;
grant execute on function public.chat_proxy_key_metadata(public.chat_proxy_keys) to service_role;

create or replace function public.chat_proxy_admin(p_actor uuid, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.chat_proxy_routes; k public.chat_proxy_keys; rid uuid; result jsonb;
begin
  perform public.chat_quota_assert_admin(p_actor);
  if p_action is null or p_action not in ('admin_proxy_list','admin_proxy_save','admin_proxy_route_state','admin_proxy_route_delete','admin_proxy_route_hard_delete','admin_proxy_key_create','admin_proxy_key_state','admin_proxy_key_hard_delete') then
    raise exception 'invalid action';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'invalid data'; end if;
  if exists (
    select 1 from jsonb_object_keys(p_data) as key
    where (p_action = 'admin_proxy_list')
       or (p_action = 'admin_proxy_save' and key not in ('id','name','base_url','secret_name','enabled','expected_version','exposed_model_ids'))
       or (p_action = 'admin_proxy_route_state' and key not in ('id','enabled','expected_version'))
       or (p_action in ('admin_proxy_route_delete','admin_proxy_route_hard_delete','admin_proxy_key_hard_delete') and key not in ('id','expected_version'))
       or (p_action = 'admin_proxy_key_create' and key not in ('route_id','label','key_hash','key_prefix','key_last4'))
       or (p_action = 'admin_proxy_key_state' and key not in ('id','enabled','revoked','expected_version'))
  ) then raise exception 'invalid data'; end if;
  if p_action = 'admin_proxy_list' and p_data <> '{}'::jsonb then raise exception 'invalid data'; end if;
  if p_action = 'admin_proxy_save' then
    if not (p_data ?& array['id','name','base_url','secret_name','enabled','expected_version'])
      or jsonb_typeof(p_data->'id') not in ('null','string')
      or (jsonb_typeof(p_data->'id') = 'string' and (p_data->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
      or jsonb_typeof(p_data->'name') <> 'string' or length(btrim(p_data->>'name')) not between 1 and 80
      or jsonb_typeof(p_data->'base_url') <> 'string' or length(p_data->>'base_url') not between 10 and 2048
      or jsonb_typeof(p_data->'secret_name') <> 'string' or (p_data->>'secret_name') !~ '^CHAT_KEY_[A-Z0-9_]{1,80}$'
      or jsonb_typeof(p_data->'enabled') <> 'boolean'
      or jsonb_typeof(p_data->'expected_version') <> 'number'
      or (p_data->>'expected_version') !~ '^(0|[1-9][0-9]*)$'
      or (p_data->>'expected_version')::numeric > 9007199254740991
      or (p_data->'id' <> 'null'::jsonb and (p_data->>'expected_version')::numeric < 1) then
      raise exception 'invalid data';
    end if;
    if p_data ? 'exposed_model_ids' then
      if jsonb_typeof(p_data->'exposed_model_ids') <> 'array' then raise exception 'invalid data'; end if;
      if jsonb_array_length(p_data->'exposed_model_ids') > 100
        or exists (select 1 from jsonb_array_elements(p_data->'exposed_model_ids') as e(value)
          where jsonb_typeof(value) <> 'string' or length(value #>> '{}') not between 1 and 200
            or (value #>> '{}') collate "C" !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]*$')
        or (select count(*) <> count(distinct (value #>> '{}') collate "C")
          from jsonb_array_elements(p_data->'exposed_model_ids') as e(value)) then
        raise exception 'invalid data';
      end if;
    end if;
  elsif p_action = 'admin_proxy_route_state' then
    if not (p_data ?& array['id','enabled','expected_version'])
      or jsonb_typeof(p_data->'id') <> 'string' or (p_data->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(p_data->'enabled') <> 'boolean'
      or jsonb_typeof(p_data->'expected_version') <> 'number'
      or (p_data->>'expected_version') !~ '^[1-9][0-9]*$'
      or (p_data->>'expected_version')::numeric > 9007199254740991 then raise exception 'invalid data'; end if;
  elsif p_action in ('admin_proxy_route_delete','admin_proxy_route_hard_delete','admin_proxy_key_hard_delete') then
    if not (p_data ?& array['id','expected_version'])
      or jsonb_typeof(p_data->'id') <> 'string' or (p_data->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(p_data->'expected_version') <> 'number'
      or (p_data->>'expected_version') !~ '^[1-9][0-9]*$'
      or (p_data->>'expected_version')::numeric > 9007199254740991 then raise exception 'invalid data'; end if;
  elsif p_action = 'admin_proxy_key_create' then
    if not (p_data ?& array['route_id','label','key_hash','key_prefix','key_last4'])
      or jsonb_typeof(p_data->'route_id') <> 'string' or (p_data->>'route_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(p_data->'label') <> 'string' or length(btrim(p_data->>'label')) not between 1 and 120
      or jsonb_typeof(p_data->'key_hash') <> 'string' or (p_data->>'key_hash') !~ '^[a-f0-9]{64}$'
      or jsonb_typeof(p_data->'key_prefix') <> 'string' or (p_data->>'key_prefix') !~ '^cap_[A-Za-z0-9_-]{8}$'
      or jsonb_typeof(p_data->'key_last4') <> 'string' or (p_data->>'key_last4') !~ '^[A-Za-z0-9_-]{4}$' then raise exception 'invalid data'; end if;
  elsif p_action = 'admin_proxy_key_state' then
    if not (p_data ?& array['id','enabled','revoked','expected_version'])
      or jsonb_typeof(p_data->'id') <> 'string' or (p_data->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(p_data->'enabled') <> 'boolean' or jsonb_typeof(p_data->'revoked') <> 'boolean'
      or jsonb_typeof(p_data->'expected_version') <> 'number'
      or (p_data->>'expected_version') !~ '^[1-9][0-9]*$'
      or (p_data->>'expected_version')::numeric > 9007199254740991 then raise exception 'invalid data'; end if;
  end if;
  if p_action = 'admin_proxy_list' then
    return jsonb_build_object('routes', coalesce((select jsonb_agg(to_jsonb(t) - 'created_by' - 'updated_by' order by created_at) from public.chat_proxy_routes t), '[]'::jsonb),
      'keys', coalesce((select jsonb_agg(public.chat_proxy_key_metadata(t) order by created_at) from public.chat_proxy_keys t), '[]'::jsonb));
  end if;
  if p_action = 'admin_proxy_save' and p_data->>'id' is null then
    if (p_data->>'expected_version')::bigint <> 0 then return '{"code":"conflict"}'; end if;
    insert into public.chat_proxy_routes(name,base_url,secret_name,enabled,exposed_model_ids,created_by,updated_by)
      values(p_data->>'name',p_data->>'base_url',p_data->>'secret_name',(p_data->>'enabled')::boolean,coalesce(p_data->'exposed_model_ids','[]'::jsonb),p_actor,p_actor) returning * into r;
    return jsonb_build_object('route',to_jsonb(r)-'created_by'-'updated_by');
  end if;
  if p_action in ('admin_proxy_save','admin_proxy_route_state','admin_proxy_route_delete','admin_proxy_route_hard_delete') then rid := (p_data->>'id')::uuid;
  elsif p_action = 'admin_proxy_key_create' then rid := (p_data->>'route_id')::uuid;
  elsif p_action in ('admin_proxy_key_state','admin_proxy_key_hard_delete') then select route_id into rid from public.chat_proxy_keys where id = (p_data->>'id')::uuid;
  else raise exception 'invalid action'; end if;
  select * into r from public.chat_proxy_routes where id = rid for update;
  if not found then return '{"code":"not_found"}'; end if;
  if p_action = 'admin_proxy_route_hard_delete' then
    if r.version <> (p_data->>'expected_version')::bigint then return '{"code":"conflict"}'; end if;
    if r.deleted_at is null then return '{"code":"not_revoked"}'; end if;
    -- Serialize with admission and key mutations: route, then all child keys.
    perform id from public.chat_proxy_keys where route_id=rid order by id for update;
    delete from public.chat_proxy_leases where route_id=rid;
    delete from public.chat_proxy_keys where route_id=rid;
    delete from public.chat_proxy_routes where id=rid;
    return jsonb_build_object('deleted_route_id',rid);
  end if;
  if p_action = 'admin_proxy_key_create' and r.deleted_at is not null then return '{"code":"deleted"}'; end if;
  if p_action in ('admin_proxy_save','admin_proxy_route_state','admin_proxy_route_delete') then
    if r.deleted_at is not null then return '{"code":"deleted"}'; end if;
    if r.version <> (p_data->>'expected_version')::bigint then return '{"code":"conflict"}'; end if;
    if p_action = 'admin_proxy_route_delete' then
      delete from public.chat_proxy_leases where route_id = rid;
      update public.chat_proxy_keys set enabled=false, revoked_at=coalesce(revoked_at,now()), version=version+1, updated_at=now(), updated_by=p_actor where route_id=rid and revoked_at is null;
      update public.chat_proxy_routes set enabled=false, deleted_at=now(), version=version+1, updated_at=now(), updated_by=p_actor where id=rid returning * into r;
      return jsonb_build_object('route',to_jsonb(r)-'created_by'-'updated_by');
    end if;
    update public.chat_proxy_routes set enabled=(p_data->>'enabled')::boolean,
      name=case when p_action='admin_proxy_save' then p_data->>'name' else name end,
      base_url=case when p_action='admin_proxy_save' then p_data->>'base_url' else base_url end,
      secret_name=case when p_action='admin_proxy_save' then p_data->>'secret_name' else secret_name end,
      exposed_model_ids=case when p_action='admin_proxy_save' and p_data ? 'exposed_model_ids' then p_data->'exposed_model_ids' else exposed_model_ids end,
      version=version+1,updated_at=now(),updated_by=p_actor where id=rid returning * into r;
    return jsonb_build_object('route',to_jsonb(r)-'created_by'-'updated_by');
  end if;
  if p_action='admin_proxy_key_create' then
    insert into public.chat_proxy_keys(route_id,label,key_hash,key_prefix,key_last4,created_by,updated_by)
      values(rid,p_data->>'label',p_data->>'key_hash',p_data->>'key_prefix',p_data->>'key_last4',p_actor,p_actor) returning * into k;
  else
    select * into k from public.chat_proxy_keys where id=(p_data->>'id')::uuid for update;
    if not found then return '{"code":"not_found"}'; end if;
    if k.version <> (p_data->>'expected_version')::bigint then return '{"code":"conflict"}'; end if;
    if p_action = 'admin_proxy_key_hard_delete' then
      if k.revoked_at is null then return '{"code":"not_revoked"}'; end if;
      delete from public.chat_proxy_leases where key_id=k.id;
      delete from public.chat_proxy_keys where id=k.id;
      return jsonb_build_object('deleted_key_id',k.id);
    end if;
    if k.revoked_at is not null and not (p_data->>'revoked')::boolean then return '{"code":"revoked"}'; end if;
    update public.chat_proxy_keys set enabled=case when (p_data->>'revoked')::boolean then false else (p_data->>'enabled')::boolean end,
      revoked_at=case when (p_data->>'revoked')::boolean then coalesce(revoked_at,now()) else revoked_at end,
      version=version+1,updated_at=now(),updated_by=p_actor where id=k.id returning * into k;
  end if;
  return jsonb_build_object('key',public.chat_proxy_key_metadata(k));
end; $$;

create or replace function public.chat_proxy_admit(p_route_id uuid,p_key_hash text,p_request_id uuid,p_key_limit integer,p_route_limit integer,p_ttl_ms integer)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.chat_proxy_routes; k public.chat_proxy_keys;
begin
  if p_route_id is null or p_key_hash is null or p_key_hash !~ '^[a-f0-9]{64}$' or p_request_id is null
    or p_key_limit is null or p_route_limit is null or p_ttl_ms is null
    or p_key_limit not between 1 and 1000 or p_route_limit not between 1 and 10000 or p_ttl_ms not between 1000 and 150000 then raise exception 'invalid limits'; end if;
  select * into r from public.chat_proxy_routes where id=p_route_id for update;
  if not found or not r.enabled or r.deleted_at is not null then return '{"code":"invalid_key"}'; end if;
  select * into k from public.chat_proxy_keys where route_id=r.id and key_hash=p_key_hash for update;
  if not found or not k.enabled or k.revoked_at is not null then return '{"code":"invalid_key"}'; end if;
  delete from public.chat_proxy_leases where route_id=r.id and expires_at<=clock_timestamp();
  if (select count(*) from public.chat_proxy_leases where route_id=r.id) >= p_route_limit or
     (select count(*) from public.chat_proxy_leases where key_id=k.id) >= p_key_limit then return '{"code":"busy"}'; end if;
  insert into public.chat_proxy_leases(request_id,route_id,key_id,expires_at)
    values(p_request_id,r.id,k.id,clock_timestamp()+p_ttl_ms*interval '1 millisecond');
  return jsonb_build_object('route',to_jsonb(r)-'created_by'-'updated_by');
end; $$;
create or replace function public.chat_proxy_release(p_request_id uuid)
returns void language sql security definer set search_path=public as $$
  delete from public.chat_proxy_leases where request_id=p_request_id;
$$;
revoke all on function public.chat_proxy_admin(uuid,text,jsonb), public.chat_proxy_admit(uuid,text,uuid,integer,integer,integer), public.chat_proxy_release(uuid) from public,anon,authenticated;
grant execute on function public.chat_proxy_admin(uuid,text,jsonb), public.chat_proxy_admit(uuid,text,uuid,integer,integer,integer), public.chat_proxy_release(uuid) to service_role;

-- Club assistant: drafts and immutable releases are service-role only. All draft
-- mutations serialize on one config row and use its monotonically increasing version.
alter table public.chat_usage drop constraint if exists chat_usage_action_check;
alter table public.chat_usage add constraint chat_usage_action_check
  check (action in ('respond','admin_test','assistant_respond','assistant_compact'));

create table if not exists public.chat_assistant_config (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  model_id uuid references public.chat_models(id),
  system_prompt text not null default '' check (char_length(system_prompt) <= 12000),
  welcome text not null default '' check (char_length(welcome) <= 2000),
  suggestions jsonb not null default '[]'::jsonb check (jsonb_typeof(suggestions)='array'),
  current_release_id uuid,
  version bigint not null default 0 check (version >= 0),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
insert into public.chat_assistant_config(singleton) values(true) on conflict do nothing;
create table if not exists public.chat_assistant_documents (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  category text not null check (char_length(category)<=100),
  source_path text not null check (char_length(source_path)<=300),
  language text not null check (char_length(btrim(language)) between 1 and 20),
  content text not null check (char_length(btrim(content)) between 1 and 50000),
  keywords jsonb not null check (jsonb_typeof(keywords)='array'),
  archived boolean not null default false,
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
create table if not exists public.chat_assistant_releases (
  id uuid primary key default gen_random_uuid(),
  config jsonb not null check (jsonb_typeof(config)='object'),
  documents jsonb not null check (jsonb_typeof(documents)='array'),
  created_by uuid not null references auth.users(id), created_at timestamptz not null default now()
);
alter table public.chat_assistant_config drop constraint if exists chat_assistant_config_release_fk;
alter table public.chat_assistant_config add constraint chat_assistant_config_release_fk
  foreign key(current_release_id) references public.chat_assistant_releases(id);
alter table public.chat_assistant_config enable row level security;
alter table public.chat_assistant_documents enable row level security;
alter table public.chat_assistant_releases enable row level security;
revoke all on public.chat_assistant_config,public.chat_assistant_documents,public.chat_assistant_releases from public,anon,authenticated;
grant select,insert,update,delete on public.chat_assistant_config,public.chat_assistant_documents to service_role;
grant select,insert on public.chat_assistant_releases to service_role;

create or replace function public.chat_assistant_immutable()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin raise exception 'Published assistant releases are immutable' using errcode='42501'; end;
$$;
drop trigger if exists chat_assistant_release_immutable on public.chat_assistant_releases;
create trigger chat_assistant_release_immutable before update or delete on public.chat_assistant_releases
  for each row execute function public.chat_assistant_immutable();

create or replace function public.chat_assistant_runtime()
returns jsonb language sql security definer set search_path=pg_catalog,public as $$
  select jsonb_build_object('enabled',c.enabled,'release',case when r.id is null then null else
    jsonb_build_object('id',r.id,'config',r.config,'documents',r.documents) end)
  from public.chat_assistant_config c left join public.chat_assistant_releases r on r.id=c.current_release_id where c.singleton;
$$;

create or replace function public.chat_assistant_admin(p_actor_user_id uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare c public.chat_assistant_config; d jsonb; v_docs jsonb; rid uuid; v_keys text[];
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_action is null or p_action not in ('assistant_admin_get','assistant_admin_config_save','assistant_admin_document_save',
    'assistant_admin_document_archive','assistant_admin_publish','assistant_admin_rollback','assistant_admin_import')
    or p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'Invalid assistant action' using errcode='22023'; end if;
  v_keys := case p_action
    when 'assistant_admin_get' then array[]::text[]
    when 'assistant_admin_config_save' then array['expected_version','enabled','model_id','system_prompt','welcome','suggestions']
    when 'assistant_admin_document_save' then array['expected_version','document']
    when 'assistant_admin_document_archive' then array['expected_version','slug']
    when 'assistant_admin_rollback' then array['expected_version','release_id']
    when 'assistant_admin_import' then array['expected_version','documents']
    else array['expected_version'] end;
  if exists(select 1 from jsonb_object_keys(p_data) k where not(k=any(v_keys)))
    or not(p_data ?& v_keys) then raise exception 'Invalid assistant fields' using errcode='22023'; end if;
  select * into c from public.chat_assistant_config where singleton for update;
  if p_action<>'assistant_admin_get' then
    if jsonb_typeof(p_data->'expected_version')<>'number' or (p_data->>'expected_version') !~ '^(0|[1-9][0-9]*)$'
      or (p_data->>'expected_version')::numeric>9007199254740991 then raise exception 'Invalid version' using errcode='22023'; end if;
    if c.version<>(p_data->>'expected_version')::bigint then return '{"code":"conflict"}'::jsonb; end if;
  end if;
  if p_action='assistant_admin_config_save' then
    if jsonb_typeof(p_data->'enabled')<>'boolean' or jsonb_typeof(p_data->'model_id') not in ('null','string')
      or jsonb_typeof(p_data->'system_prompt')<>'string' or length(p_data->>'system_prompt')>12000
      or jsonb_typeof(p_data->'welcome')<>'string' or length(p_data->>'welcome')>2000
      or jsonb_typeof(p_data->'suggestions')<>'array' then raise exception 'Invalid assistant config' using errcode='22023'; end if;
    if jsonb_array_length(p_data->'suggestions')>8 or exists(select 1 from jsonb_array_elements(p_data->'suggestions') s
      where jsonb_typeof(s)<>'string' or length(btrim(s#>>'{}')) not between 1 and 200) then raise exception 'Invalid suggestions' using errcode='22023'; end if;
    if p_data->>'model_id' is not null and not exists(select 1 from public.chat_models m join public.chat_providers p on p.id=m.provider_id
      where m.id=(p_data->>'model_id')::uuid and m.enabled and p.enabled and m.visibility='all' and m.purpose='chat' and m.deleted_at is null and p.deleted_at is null)
      then return '{"code":"assistant_model"}'::jsonb; end if;
    if (p_data->>'enabled')::boolean and p_data->>'model_id' is null then return '{"code":"assistant_model"}'::jsonb; end if;
    update public.chat_assistant_config set enabled=(p_data->>'enabled')::boolean,model_id=(p_data->>'model_id')::uuid,
      system_prompt=p_data->>'system_prompt',welcome=p_data->>'welcome',suggestions=p_data->'suggestions' where singleton;
  elsif p_action in ('assistant_admin_document_save','assistant_admin_import') then
    if p_action='assistant_admin_document_save' then v_docs:=jsonb_build_array(p_data->'document');
    else
      if jsonb_typeof(p_data->'documents')<>'array' then raise exception 'Invalid documents' using errcode='22023'; end if;
      v_docs:=p_data->'documents';
    end if;
    if jsonb_array_length(v_docs) not between 1 and 200 then raise exception 'Invalid document count' using errcode='22023'; end if;
    if (select count(*) from jsonb_array_elements(v_docs))<>(select count(distinct x->>'slug') from jsonb_array_elements(v_docs) x)
      then raise exception 'Duplicate slug' using errcode='22023'; end if;
    for d in select value from jsonb_array_elements(v_docs) loop
      if jsonb_typeof(d)<>'object' or not(d ?& array['slug','title','category','source_path','language','content','keywords'])
        or exists(select 1 from jsonb_object_keys(d) k where k not in ('slug','title','category','source_path','language','content','keywords'))
        or jsonb_typeof(d->'slug')<>'string' or (d->>'slug') !~ '^[a-z0-9][a-z0-9_-]{0,79}$'
        or jsonb_typeof(d->'title')<>'string' or length(btrim(d->>'title')) not between 1 and 200
        or jsonb_typeof(d->'category')<>'string' or length(d->>'category')>100
        or jsonb_typeof(d->'source_path')<>'string' or length(d->>'source_path')>300
        or jsonb_typeof(d->'language')<>'string' or length(btrim(d->>'language')) not between 1 and 20
        or jsonb_typeof(d->'content')<>'string' or length(btrim(d->>'content')) not between 1 and 50000
        or jsonb_typeof(d->'keywords')<>'array' then raise exception 'Invalid document' using errcode='22023'; end if;
      if jsonb_array_length(d->'keywords')>40 or exists(select 1 from jsonb_array_elements(d->'keywords') k
        where jsonb_typeof(k)<>'string' or length(btrim(k#>>'{}')) not between 1 and 80) then raise exception 'Invalid keywords' using errcode='22023'; end if;
      if coalesce(d->>'source_path','')<>'' and ((d->>'source_path') !~ '^/[A-Za-z0-9_/-]+[.]html(#[A-Za-z0-9_-]+)?$' or position('//' in d->>'source_path')>0)
        then raise exception 'Invalid source path' using errcode='22023'; end if;
      insert into public.chat_assistant_documents(slug,title,category,source_path,language,content,keywords,updated_by)
        values(d->>'slug',d->>'title',d->>'category',d->>'source_path',d->>'language',d->>'content',d->'keywords',p_actor_user_id)
        on conflict(slug) do update set title=excluded.title,category=excluded.category,source_path=excluded.source_path,language=excluded.language,
          content=excluded.content,keywords=excluded.keywords,archived=false,updated_by=p_actor_user_id,updated_at=clock_timestamp();
    end loop;
    if (select count(*) from public.chat_assistant_documents)>200 or (select coalesce(sum(octet_length(content)),0) from public.chat_assistant_documents)>2000000
      then raise exception 'Assistant corpus limit' using errcode='22023'; end if;
  elsif p_action='assistant_admin_document_archive' then
    if jsonb_typeof(p_data->'slug')<>'string' then raise exception 'Invalid slug' using errcode='22023'; end if;
    update public.chat_assistant_documents set archived=true,updated_by=p_actor_user_id,updated_at=clock_timestamp() where slug=p_data->>'slug';
    if not found then return '{"code":"not_found"}'::jsonb; end if;
  elsif p_action in ('assistant_admin_publish','assistant_admin_rollback') then
    if p_action='assistant_admin_publish' then
      if not exists(select 1 from public.chat_models m join public.chat_providers p on p.id=m.provider_id where m.id=c.model_id and m.enabled and p.enabled
        and m.visibility='all' and m.purpose='chat' and m.deleted_at is null and p.deleted_at is null) then return '{"code":"assistant_model"}'::jsonb; end if;
      select coalesce(jsonb_agg(to_jsonb(x)-'archived'-'updated_by'-'updated_at' order by slug),'[]'::jsonb) into v_docs from public.chat_assistant_documents x where not archived;
      if jsonb_array_length(v_docs)=0 then return '{"code":"assistant_documents"}'::jsonb; end if;
      insert into public.chat_assistant_releases(config,documents,created_by)
        values(to_jsonb(c)-'updated_by'-'updated_at'-'singleton'-'current_release_id',v_docs,p_actor_user_id) returning id into rid;
    else
      if jsonb_typeof(p_data->'release_id')<>'string' then raise exception 'Invalid release' using errcode='22023'; end if;
      select id into rid from public.chat_assistant_releases where id=(p_data->>'release_id')::uuid;
      if not found then return '{"code":"not_found"}'::jsonb; end if;
      if not exists(select 1 from public.chat_assistant_releases r join public.chat_models m on m.id=(r.config->>'model_id')::uuid
        join public.chat_providers p on p.id=m.provider_id where r.id=rid and m.enabled and p.enabled and m.visibility='all' and m.purpose='chat' and m.deleted_at is null and p.deleted_at is null)
        then return '{"code":"assistant_model"}'::jsonb; end if;
    end if;
    update public.chat_assistant_config set current_release_id=rid where singleton;
  end if;
  if p_action<>'assistant_admin_get' then
    update public.chat_assistant_config set version=version+1,updated_at=clock_timestamp(),updated_by=p_actor_user_id where singleton;
  end if;
  return jsonb_build_object('config',(select to_jsonb(x)-'singleton' from public.chat_assistant_config x where singleton),
    'documents',coalesce((select jsonb_agg(to_jsonb(x) order by slug) from public.chat_assistant_documents x),'[]'::jsonb),
    'releases',coalesce((select jsonb_agg(jsonb_build_object('id',id,'created_at',created_at,'created_by',created_by,
      'document_count',jsonb_array_length(documents),'model_id',config->'model_id') order by created_at desc,id) from public.chat_assistant_releases),'[]'::jsonb));
end;
$$;
revoke all on function public.chat_assistant_immutable(),public.chat_assistant_runtime(),public.chat_assistant_admin(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.chat_assistant_runtime(),public.chat_assistant_admin(uuid,text,jsonb) to service_role;

-- Independent image accounting. Rows are never pruned by the 90-day reporting window.
create table if not exists public.chat_image_settings (
  singleton boolean primary key default true check(singleton),
  global_daily_limit bigint default 0 check(global_daily_limit between 0 and 1000000000000),
  default_user_daily_limit bigint default 0 check(default_user_daily_limit between 0 and 1000000000000),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
insert into public.chat_image_settings(singleton) values(true) on conflict do nothing;
create table if not exists public.chat_image_users (
  user_id uuid primary key references auth.users(id) on delete restrict,
  has_override boolean not null default false,
  daily_limit bigint check(daily_limit between 0 and 1000000000000),
  updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
create table if not exists public.chat_image_requests (
  request_id uuid primary key, user_id uuid not null references auth.users(id) on delete restrict,
  model_id uuid not null references public.chat_models(id) on delete restrict,
  count integer not null check(count between 1 and 10),
  fingerprint text not null check(length(fingerprint) between 1 and 256),
  audit jsonb not null default '{}'::jsonb check(jsonb_typeof(audit)='object'),
  day_start timestamptz not null, created_at timestamptz not null default clock_timestamp()
);
create table if not exists public.chat_image_slots (
  request_id uuid not null references public.chat_image_requests(request_id) on delete restrict,
  slot integer not null check(slot between 0 and 9),
  status text not null check(status in ('queued','running','dispatched','succeeded','failed','uncertain','cancelled')),
  generated integer not null default 0 check(generated between 0 and 1),
  claimed_at timestamptz, dispatched_at timestamptz, finished_at timestamptz,
  expires_at timestamptz not null,
  error_code text, archive_ok boolean,
  resolved_by uuid references auth.users(id), resolution_note text, resolved_at timestamptz,
  primary key(request_id,slot),
  check(status <> 'cancelled' or claimed_at is null),
  check(status <> 'succeeded' or generated=1),
  check(status = 'succeeded' or generated=0)
);
create index if not exists chat_image_requests_day_idx on public.chat_image_requests(day_start,user_id);
create index if not exists chat_image_requests_created_idx on public.chat_image_requests(created_at desc,request_id);
create index if not exists chat_image_slots_expiry_idx on public.chat_image_slots(expires_at) where status in ('queued','running','dispatched');
alter table public.chat_image_settings enable row level security;
alter table public.chat_image_users enable row level security;
alter table public.chat_image_requests enable row level security;
alter table public.chat_image_slots enable row level security;
revoke all on public.chat_image_settings,public.chat_image_users,public.chat_image_requests,public.chat_image_slots from public,anon,authenticated;
grant select,insert,update,delete on public.chat_image_settings,public.chat_image_users,public.chat_image_requests,public.chat_image_slots to service_role;

-- Every mutating operation takes the same global then user lock. Expiry is lazy
-- under that lock and also reaped every minute; queued and stale dispatched slots
-- release their reservation after ten minutes.
create or replace function public.chat_image_lock(p_user_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  perform 1 from public.chat_image_settings where singleton for update;
  if p_user_id is not null then
    if not exists(select 1 from auth.users where id=p_user_id) then raise exception 'Unknown user' using errcode='22023'; end if;
    insert into public.chat_image_users(user_id) values(p_user_id) on conflict do nothing;
    perform 1 from public.chat_image_users where user_id=p_user_id for update;
  end if;
  update public.chat_image_slots s set
    status=case when s.status='queued' and s.claimed_at is null then 'cancelled' else 'failed' end,
    finished_at=clock_timestamp(),error_code=case when s.status='queued' and s.claimed_at is null then 'expired' else 'timeout' end
    where s.status in ('queued','running','dispatched') and (s.expires_at<=clock_timestamp()
      or (s.status='queued' and s.claimed_at is null and exists (
        select 1 from public.chat_image_requests r where r.request_id=s.request_id
          and r.day_start < (date_trunc('day',clock_timestamp() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai')
      )));
end;
$$;

create or replace function public.chat_image_quota_get(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare cfg public.chat_image_settings; usr public.chat_image_users; start_day timestamptz; reset_day timestamptz; local_now timestamp;
  gl bigint; ul bigint; gg bigint; ug bigint; lim bigint;
begin
  if p_user_id is null then raise exception 'Invalid user' using errcode='22023'; end if;
  perform public.chat_image_lock(p_user_id);
  select * into cfg from public.chat_image_settings where singleton;
  select * into usr from public.chat_image_users where user_id=p_user_id;
  local_now := clock_timestamp() at time zone 'Asia/Shanghai';
  start_day := date_trunc('day',local_now) at time zone 'Asia/Shanghai';
  reset_day := (date_trunc('day',local_now) + interval '1 day') at time zone 'Asia/Shanghai';
  lim := case when usr.has_override then usr.daily_limit else cfg.default_user_daily_limit end;
  select count(*) filter(where s.status in ('queued','running','dispatched','succeeded','uncertain')),
    count(*) filter(where s.status='succeeded'),
    count(*) filter(where r.user_id=p_user_id and s.status in ('queued','running','dispatched','succeeded','uncertain')),
    count(*) filter(where r.user_id=p_user_id and s.status='succeeded')
    into gl,gg,ul,ug from public.chat_image_requests r join public.chat_image_slots s using(request_id) where r.day_start=start_day;
  return jsonb_build_object('global',jsonb_build_object('limit',cfg.global_daily_limit,'used',gl,'generated',gg,'reserved',gl-gg,
    'remaining',case when cfg.global_daily_limit is null then null else greatest(0,cfg.global_daily_limit-gl) end),
    'user',jsonb_build_object('limit',lim,'used',ul,'generated',ug,'reserved',ul-ug,
    'remaining',case when lim is null then null else greatest(0,lim-ul) end),
    'resets_at',reset_day,'blacklisted',exists(select 1 from public.chat_blacklist where user_id=p_user_id),
    'default_user_limit',cfg.default_user_daily_limit);
end;
$$;

create or replace function public.chat_image_admin_save(p_actor_user_id uuid,p_settings jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare k text; uid uuid; v bigint; r boolean;
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_settings is null or jsonb_typeof(p_settings)<>'object' or exists(select 1 from jsonb_object_keys(p_settings) x where x not in
    ('global_daily_limit','default_user_daily_limit','user_id','user_daily_limit','reset_user_override')) then
    raise exception 'Invalid settings' using errcode='22023'; end if;
  if p_settings ? 'user_id' then
    if jsonb_typeof(p_settings->'user_id')<>'string' then raise exception 'Invalid user' using errcode='22023'; end if;
    uid := (p_settings->>'user_id')::uuid;
  end if;
  if p_settings ? 'reset_user_override' and jsonb_typeof(p_settings->'reset_user_override')<>'boolean' then raise exception 'Invalid reset' using errcode='22023'; end if;
  r := coalesce((p_settings->>'reset_user_override')::boolean,false);
  if (p_settings ? 'user_daily_limit' or r) and uid is null then raise exception 'User required' using errcode='22023'; end if;
  if r and p_settings ? 'user_daily_limit' then raise exception 'Conflicting override' using errcode='22023'; end if;
  foreach k in array array['global_daily_limit','default_user_daily_limit','user_daily_limit'] loop
    if p_settings ? k and p_settings->k <> 'null'::jsonb then
      if jsonb_typeof(p_settings->k)<>'number' or (p_settings->>k) !~ '^(0|[1-9][0-9]*)$'
        or (p_settings->>k)::numeric>1000000000000 then raise exception 'Invalid limit' using errcode='22023'; end if;
    end if;
  end loop;
  perform public.chat_image_lock(uid);
  update public.chat_image_settings set
    global_daily_limit=case when p_settings ? 'global_daily_limit' then (p_settings->>'global_daily_limit')::bigint else global_daily_limit end,
    default_user_daily_limit=case when p_settings ? 'default_user_daily_limit' then (p_settings->>'default_user_daily_limit')::bigint else default_user_daily_limit end,
    updated_by=p_actor_user_id,updated_at=clock_timestamp() where singleton;
  if uid is not null and (r or p_settings ? 'user_daily_limit') then
    update public.chat_image_users set has_override=not r,daily_limit=case when r then null else (p_settings->>'user_daily_limit')::bigint end,
      updated_by=p_actor_user_id,updated_at=clock_timestamp() where user_id=uid;
  end if;
  return jsonb_build_object('settings',(select jsonb_build_object('global_daily_limit',global_daily_limit,'default_user_daily_limit',default_user_daily_limit) from public.chat_image_settings where singleton),
    'quota',case when uid is null then null else public.chat_image_quota_get(uid) end);
end;
$$;

create or replace function public.chat_image_begin(p_user_id uuid,p_request_id uuid,p_model_id uuid,p_count integer,p_fingerprint text,p_audit jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare q jsonb; old public.chat_image_requests; k text; value jsonb; start_day timestamptz;
begin
  if p_user_id is null or p_request_id is null or p_model_id is null or p_count is null or p_count not between 1 and 10
    or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' or p_audit is null or jsonb_typeof(p_audit)<>'object' then
    raise exception 'Invalid image request' using errcode='22023'; end if;
  for k,value in select * from jsonb_each(p_audit) loop
    if k not in ('member_name','username','provider_name','model_name','provider_id','model_key','size','quality','background') then
      raise exception 'Invalid audit field' using errcode='22023'; end if;
    if value <> 'null'::jsonb then
      if jsonb_typeof(value)<>'string' then raise exception 'Invalid audit value' using errcode='22023'; end if;
      if length(value#>>'{}') > (case k when 'member_name' then 200 when 'username' then 320 when 'provider_name' then 120 when 'model_name' then 120 when 'provider_id' then 36 when 'model_key' then 160 when 'size' then 40 when 'quality' then 80 else 11 end) then
        raise exception 'Invalid audit length' using errcode='22023'; end if;
      if k='provider_id' then perform (value#>>'{}')::uuid; end if;
      if k='background' and value#>>'{}' not in ('auto','opaque','transparent') then raise exception 'Invalid background' using errcode='22023'; end if;
      if k in ('size','quality') and value#>>'{}' !~ '^[A-Za-z0-9_.-]+$' then raise exception 'Invalid option' using errcode='22023'; end if;
    end if;
  end loop;
  perform public.chat_image_lock(p_user_id);
  q := public.chat_image_quota_get(p_user_id);
  select * into old from public.chat_image_requests where request_id=p_request_id;
  if found then
    if old.user_id<>p_user_id or old.model_id<>p_model_id or old.count<>p_count or old.fingerprint<>p_fingerprint then
      return jsonb_build_object('allowed',false,'code','request_conflict','quota',q); end if;
    return jsonb_build_object('allowed',true,'quota',q);
  end if;
  if (q->>'blacklisted')::boolean then return jsonb_build_object('allowed',false,'code','blacklisted','quota',q); end if;
  if not exists(select 1 from public.chat_models m join public.chat_providers p on p.id=m.provider_id
    where m.id=p_model_id and m.purpose='image' and m.enabled and m.deleted_at is null and p.enabled and p.deleted_at is null
    and (m.visibility='all' or exists(select 1 from public.chat_model_access a where a.model_id=m.id and a.user_id=p_user_id))) then
    return jsonb_build_object('allowed',false,'code','model_unavailable','quota',q); end if;
  if (q->'global'->>'remaining')::bigint < p_count then return jsonb_build_object('allowed',false,'code','global_quota','quota',q); end if;
  if (q->'user'->>'remaining')::bigint < p_count then return jsonb_build_object('allowed',false,'code','user_quota','quota',q); end if;
  start_day := (q->>'resets_at')::timestamptz - interval '1 day';
  insert into public.chat_image_requests(request_id,user_id,model_id,count,fingerprint,audit,day_start)
    values(p_request_id,p_user_id,p_model_id,p_count,p_fingerprint,p_audit,start_day);
  insert into public.chat_image_slots(request_id,slot,status,expires_at)
    select p_request_id,n,'queued',clock_timestamp()+interval '10 minutes' from generate_series(0,p_count-1) n;
  return jsonb_build_object('allowed',true,'quota',public.chat_image_quota_get(p_user_id));
end;
$$;

create or replace function public.chat_image_claim(p_user_id uuid,p_request_id uuid,p_slot integer,p_fingerprint text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare q jsonb;
begin
  if p_user_id is null or p_request_id is null or p_slot is null or p_slot not between 0 and 9 or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then raise exception 'Invalid claim' using errcode='22023'; end if;
  perform public.chat_image_lock(p_user_id);
  if not exists(select 1 from public.chat_image_requests where request_id=p_request_id and user_id=p_user_id and fingerprint=p_fingerprint) then
    return jsonb_build_object('allowed',false,'code','request_conflict','quota',public.chat_image_quota_get(p_user_id)); end if;
  if exists(select 1 from public.chat_blacklist where user_id=p_user_id) then
    return jsonb_build_object('allowed',false,'code','blacklisted','quota',public.chat_image_quota_get(p_user_id)); end if;
  update public.chat_image_slots s set status='running',claimed_at=clock_timestamp(),expires_at=clock_timestamp()+interval '10 minutes'
    where s.request_id=p_request_id and s.slot=p_slot and s.status='queued' and s.claimed_at is null
      and exists(select 1 from public.chat_image_requests r where r.request_id=s.request_id
        and r.day_start=(date_trunc('day',clock_timestamp() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai'));
  if not found then return jsonb_build_object('allowed',false,'code','slot_unavailable','quota',public.chat_image_quota_get(p_user_id)); end if;
  update public.chat_image_slots set expires_at=clock_timestamp()+interval '10 minutes'
    where request_id=p_request_id and status='queued' and claimed_at is null;
  return jsonb_build_object('allowed',true,'quota',public.chat_image_quota_get(p_user_id));
end;
$$;

create or replace function public.chat_image_dispatch(p_user_id uuid,p_request_id uuid,p_slot integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if p_user_id is null or p_request_id is null or p_slot is null or p_slot not between 0 and 9 then raise exception 'Invalid dispatch' using errcode='22023'; end if;
  perform public.chat_image_lock(p_user_id);
  update public.chat_image_slots s set status='dispatched',dispatched_at=clock_timestamp(),expires_at=clock_timestamp()+interval '10 minutes'
    where s.request_id=p_request_id and s.slot=p_slot and s.status='running'
      and exists(select 1 from public.chat_image_requests r where r.request_id=s.request_id and r.user_id=p_user_id);
  if not found then return jsonb_build_object('allowed',false,'code','slot_unavailable','quota',public.chat_image_quota_get(p_user_id)); end if;
  return jsonb_build_object('allowed',true,'quota',public.chat_image_quota_get(p_user_id));
end;
$$;

create or replace function public.chat_image_finish(p_user_id uuid,p_request_id uuid,p_slot integer,p_status text,p_generated integer,p_error_code text,p_archive_ok boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if p_user_id is null or p_request_id is null or p_slot is null or p_slot not between 0 and 9 or p_status is null
    or p_status not in ('succeeded','failed','uncertain') or p_generated is null
    or (p_status='succeeded' and p_generated<>1) or (p_status<>'succeeded' and p_generated<>0)
    or (p_error_code is not null and p_error_code !~ '^[A-Za-z0-9_.-]{1,80}$') then raise exception 'Invalid finish' using errcode='22023'; end if;
  perform public.chat_image_lock(p_user_id);
  update public.chat_image_slots s set status=p_status,generated=p_generated,error_code=p_error_code,
    archive_ok=p_archive_ok,finished_at=clock_timestamp()
    where s.request_id=p_request_id and s.slot=p_slot and s.status in ('running','dispatched')
    and (p_status<>'succeeded' or s.status='dispatched')
    and exists(select 1 from public.chat_image_requests r where r.request_id=s.request_id and r.user_id=p_user_id);
  if not found then
    -- Exact retries are harmless; a late or conflicting finish cannot overwrite uncertainty.
    if not exists(select 1 from public.chat_image_slots s join public.chat_image_requests r using(request_id)
      where s.request_id=p_request_id and s.slot=p_slot and r.user_id=p_user_id and s.status=p_status
      and s.generated=p_generated and s.error_code is not distinct from p_error_code and s.archive_ok is not distinct from p_archive_ok) then
      return jsonb_build_object('allowed',false,'code','slot_unavailable','quota',public.chat_image_quota_get(p_user_id)); end if;
  end if;
  return jsonb_build_object('allowed',true,'quota',public.chat_image_quota_get(p_user_id));
end;
$$;

create or replace function public.chat_image_cancel(p_user_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if p_user_id is null or p_request_id is null then raise exception 'Invalid cancellation' using errcode='22023'; end if;
  perform public.chat_image_lock(p_user_id);
  if not exists(select 1 from public.chat_image_requests where request_id=p_request_id and user_id=p_user_id) then
    return jsonb_build_object('code','request_not_found','quota',public.chat_image_quota_get(p_user_id)); end if;
  update public.chat_image_slots set status='cancelled',finished_at=clock_timestamp()
    where request_id=p_request_id and status='queued' and claimed_at is null;
  return jsonb_build_object('quota',public.chat_image_quota_get(p_user_id));
end;
$$;

create or replace function public.chat_image_status_get(p_user_id uuid,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare q jsonb; rows jsonb;
begin
  if p_user_id is null or p_request_id is null then raise exception 'Invalid status request' using errcode='22023'; end if;
  perform public.chat_image_lock(p_user_id);
  if not exists(select 1 from public.chat_image_requests where request_id=p_request_id and user_id=p_user_id) then
    return jsonb_build_object('allowed',false,'code','request_not_found','quota',public.chat_image_quota_get(p_user_id)); end if;
  select coalesce(jsonb_agg(jsonb_build_object('slot',slot,'status',status,'error_code',error_code,'expires_at',expires_at) order by slot),'[]'::jsonb)
    into rows from public.chat_image_slots where request_id=p_request_id;
  q:=public.chat_image_quota_get(p_user_id);
  return jsonb_build_object('allowed',true,'slots',rows,'quota',q);
end;
$$;

create or replace function public.chat_image_expire()
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare uid uuid;
begin
  -- Visit accounts in a stable order through the shared global -> user lock.
  for uid in select r.user_id from public.chat_image_requests r
    join public.chat_image_slots s using(request_id)
    where s.status in ('queued','running','dispatched') and s.expires_at<=clock_timestamp()
    group by r.user_id
    order by r.user_id
  loop
    perform public.chat_image_lock(uid);
  end loop;
  perform public.chat_image_lock(null);
end;
$$;

-- Supabase pg_cron reaps abandoned image reservations even when the member is offline.
do $$
declare v_job bigint;
begin
  if not exists (select 1 from pg_extension where extname='pg_cron') then
    if not exists (select 1 from pg_available_extensions where name='pg_cron') then
      raise warning 'Chat image expiry: pg_cron unavailable. REQUIRED: an external scheduler must execute select public.chat_image_expire(); every minute.';
      return;
    end if;
    begin
      create extension if not exists pg_cron;
    exception when others then
      raise warning 'Chat image expiry: cannot install pg_cron (%). REQUIRED: configure an external per-minute scheduler for select public.chat_image_expire();', SQLERRM;
      return;
    end;
  end if;
  begin
    for v_job in execute 'select jobid from cron.job where jobname = ''chat-image-expiry-1m''' loop
      execute 'select cron.unschedule($1)' using v_job;
    end loop;
    execute 'select cron.schedule($1,$2,$3)' using 'chat-image-expiry-1m', '* * * * *',
      'select public.chat_image_expire();';
  exception when others then
    raise warning 'Chat image expiry: pg_cron scheduling failed (%). REQUIRED: configure an external per-minute scheduler for select public.chat_image_expire();', SQLERRM;
  end;
end;
$$;

create or replace function public.chat_image_admin_resolve(p_actor_user_id uuid,p_request_id uuid,p_slot integer,p_generated integer,p_note text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare uid uuid;
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_request_id is null or p_slot is null or p_slot not between 0 and 9 or p_generated is null or p_generated not in (0,1)
    or p_note is null or length(btrim(p_note)) not between 1 and 500 then raise exception 'Invalid resolution' using errcode='22023'; end if;
  select user_id into uid from public.chat_image_requests where request_id=p_request_id;
  if uid is null then return jsonb_build_object('code','request_not_found'); end if;
  perform public.chat_image_lock(uid);
  update public.chat_image_slots set status=case when p_generated=1 then 'succeeded' else 'failed' end,generated=p_generated,
    resolved_by=p_actor_user_id,resolution_note=btrim(p_note),resolved_at=clock_timestamp()
    where request_id=p_request_id and slot=p_slot and status='uncertain' and resolved_at is null;
  if not found then return jsonb_build_object('code','slot_unavailable','quota',public.chat_image_quota_get(uid)); end if;
  return jsonb_build_object('quota',public.chat_image_quota_get(uid));
end;
$$;

create or replace function public.chat_image_admin_get(p_actor_user_id uuid,p_user_id uuid,p_page integer,p_page_size integer,p_from timestamptz,p_to timestamptz)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare lo timestamptz; hi timestamptz; n bigint; images bigint; rows jsonb; q jsonb;
begin
  perform public.chat_quota_assert_admin(p_actor_user_id);
  if p_page is null or p_page not between 1 and 1000000 or p_page_size is null or p_page_size not between 1 and 100 then raise exception 'Invalid pagination' using errcode='22023'; end if;
  lo:=coalesce(p_from,clock_timestamp()-interval '90 days'); hi:=coalesce(p_to,clock_timestamp());
  if lo < clock_timestamp()-interval '90 days 1 minute' or hi<=lo then raise exception 'Invalid reporting window' using errcode='22023'; end if;
  perform public.chat_image_lock(p_user_id);
  q:=public.chat_image_quota_get(coalesce(p_user_id,p_actor_user_id));
  select coalesce(sum(s.generated),0) into images from public.chat_image_requests r join public.chat_image_slots s using(request_id)
    where r.created_at>=clock_timestamp()-interval '90 days' and s.status='succeeded';
  select count(*) into n from public.chat_image_requests r join public.chat_image_slots s using(request_id)
    where r.created_at>=lo and r.created_at<hi and (p_user_id is null or r.user_id=p_user_id);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.request_id,x.slot),'[]'::jsonb) into rows from (
    select r.request_id,s.slot,r.user_id,r.model_id,r.audit,r.created_at,r.day_start,s.status,s.generated,s.error_code,s.archive_ok,
      s.claimed_at,s.dispatched_at,s.finished_at,s.resolved_by,s.resolution_note,s.resolved_at
    from public.chat_image_requests r join public.chat_image_slots s using(request_id)
    where r.created_at>=lo and r.created_at<hi and (p_user_id is null or r.user_id=p_user_id)
    order by r.created_at desc,r.request_id,s.slot limit p_page_size offset ((p_page::bigint-1)*p_page_size)
  ) x;
  return jsonb_build_object('total_images',images,'records',rows,'total',n,'page',p_page,'page_size',p_page_size,'quota',q,
    'settings',(select jsonb_build_object('global_daily_limit',global_daily_limit,'default_user_daily_limit',default_user_daily_limit) from public.chat_image_settings where singleton),
    'overrides',coalesce((select jsonb_agg(jsonb_build_object('user_id',user_id,'user_daily_limit',daily_limit) order by user_id) from public.chat_image_users where has_override),'[]'::jsonb));
end;
$$;

revoke all on function public.chat_image_lock(uuid),public.chat_image_expire(),public.chat_image_quota_get(uuid),public.chat_image_admin_save(uuid,jsonb),
  public.chat_image_begin(uuid,uuid,uuid,integer,text,jsonb),public.chat_image_claim(uuid,uuid,integer,text),
  public.chat_image_dispatch(uuid,uuid,integer),public.chat_image_finish(uuid,uuid,integer,text,integer,text,boolean),
  public.chat_image_cancel(uuid,uuid),public.chat_image_status_get(uuid,uuid),public.chat_image_expire(),
  public.chat_image_admin_get(uuid,uuid,integer,integer,timestamptz,timestamptz),
  public.chat_image_admin_resolve(uuid,uuid,integer,integer,text) from public,anon,authenticated;
grant execute on function public.chat_image_expire(),public.chat_image_quota_get(uuid),public.chat_image_admin_save(uuid,jsonb),
  public.chat_image_begin(uuid,uuid,uuid,integer,text,jsonb),public.chat_image_claim(uuid,uuid,integer,text),
  public.chat_image_dispatch(uuid,uuid,integer),public.chat_image_finish(uuid,uuid,integer,text,integer,text,boolean),
  public.chat_image_cancel(uuid,uuid),public.chat_image_status_get(uuid,uuid),public.chat_image_expire(),
  public.chat_image_admin_get(uuid,uuid,integer,integer,timestamptz,timestamptz),
  public.chat_image_admin_resolve(uuid,uuid,integer,integer,text) to service_role;
