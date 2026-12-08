-- =====================================================================
--  태성회계법인 정산 설명회 — 수퍼베이스(Postgres) 백엔드
--  수퍼베이스 대시보드 → SQL Editor → 이 파일 전체를 붙여넣고 [Run]
--  (여러 번 실행해도 됩니다. 데이터는 지워지지 않고 함수만 새로 바뀝니다)
--
--  · 개인정보가 담긴 표는 모두 app 스키마에 있고, 웹에서는 직접 읽을 수 없습니다.
--  · 웹 페이지는 public.api(p) 함수 하나만 부를 수 있고, 함수가 비밀키·비밀번호·본인 확인을 합니다.
--  · 맨 아래 [처음 한 번만] 부분에서 관리자 비밀키를 정해 주세요.
-- =====================================================================

set check_function_bodies = off;          -- 함수끼리 서로 부르는 순서와 상관없이 만들기
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;
revoke all on schema app from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on schema app from anon, authenticated'; end if;
end $$;

-- ---------------------------------------------------------------------
--  표 (Table Editor에서 직접 고치는 표: sessions, consult_days, projects, project_orgs)
-- ---------------------------------------------------------------------
create table if not exists app.config (key text primary key, value text not null default '');

create table if not exists app.sessions (            -- 회차관리
  id        text primary key,                        -- 회차ID (예: S001)
  name      text not null default '',                -- 회차명 (예: 1차 대전)
  at        timestamptz,                             -- 행사일시
  place     text not null default '',                -- 장소
  cap       int  not null default 0,                 -- 정원
  wait_cap  int  not null default 20,                -- 대기정원
  open_at   timestamptz,                             -- 접수시작
  close_at  timestamptz,                             -- 접수마감
  status    text not null default 'OPEN'             -- 운영상태 (OPEN / CLOSED)
);
comment on table app.sessions is '회차관리: 회차ID·회차명·행사일시·장소·정원·대기정원·접수시작·접수마감·운영상태(OPEN/CLOSED)';

create table if not exists app.applications (        -- 신청자 (참석 확정·취소)
  receipt_no text primary key,
  applied_at timestamptz not null default now(),
  session_id text not null,
  project_no text not null default '',
  name       text not null,
  phone      text not null,
  email      text not null default '',
  status     text not null default 'CONFIRMED',      -- CONFIRMED / CANCELED
  canceled_at timestamptz,
  consent    text not null default 'Y',
  consent_at timestamptz,
  org        text not null default '',               -- 연구개발기관명
  agency     text not null default ''                -- 전문기관
);
create index if not exists applications_phone on app.applications (phone);
create index if not exists applications_session on app.applications (session_id, status);

create table if not exists app.waitlist (            -- 대기자
  receipt_no text primary key,                       -- WAIT_S001_001
  applied_at timestamptz not null default now(),
  session_id text not null,
  seq        int  not null default 0,                -- 발급순번
  project_no text not null default '',
  agency     text not null default '',
  org        text not null default '',
  name       text not null,
  phone      text not null,
  email      text not null default '',
  status     text not null default 'WAITING',        -- WAITING / APPROVED / CANCELED
  canceled_at timestamptz,
  approved_at timestamptz,
  confirmed_no text not null default ''
);
create index if not exists waitlist_phone on app.waitlist (phone);
create index if not exists waitlist_session on app.waitlist (session_id, status);

create table if not exists app.projects (            -- 과제목록 (비어 있으면 과제번호 확인 생략)
  project_no text primary key,
  eligible   boolean not null default true,          -- 신청가능
  agency     text not null default ''                -- 전문기관
);
create table if not exists app.project_orgs (        -- 과제기관목록 (기관명 자동 제안)
  project_no text not null,
  org        text not null,
  primary key (project_no, org)
);
create table if not exists app.reg_log (             -- 관리이력
  id bigserial primary key,
  at timestamptz not null default now(),
  receipt_no text, type text, before text, after text, by text, memo text
);

create table if not exists app.consult_days (        -- 상담 일정
  id        text primary key,                        -- 일정ID (예: C1)
  name      text not null default '',                -- 일정명 (예: 대전)
  date      date not null,                           -- 날짜
  place     text not null default '',
  sessions  text not null default '',                -- 대상회차 (예: S001,S002)
  open_at   timestamptz,                             -- 신청시작
  use       boolean not null default true
);
comment on table app.consult_days is '1:1 맞춤 상담 일정: 일정ID·일정명·날짜·장소·대상회차(S001,S002)·신청시작·사용';

create table if not exists app.consultants (         -- 연구비 컨설턴트 (비밀번호는 암호화해서 저장)
  no        text primary key,
  name      text not null default '',
  pin_hash  text not null default '',
  use       boolean not null default true,
  sort      int not null default 0,
  fails     int not null default 0,
  locked_until timestamptz
);

-- 접수데스크·상담 기록 (JSON 문서): attend 참석기록 / approvals 승인 / walkins 현장신청 / consults 상담 / settings 데스크설정
create table if not exists app.docs (
  kind       text not null,
  id         text not null,
  data       jsonb not null,
  updated_at bigint not null,
  deleted    boolean not null default false,
  primary key (kind, id)
);
create index if not exists docs_kind_updated on app.docs (kind, updated_at);
create index if not exists docs_consult_day on app.docs ((data->>'day'), (data->>'slot')) where kind = 'consults';
create index if not exists docs_consult_person on app.docs ((data->>'personKey')) where kind = 'consults';

create table if not exists app.consult_images (id text primary key, data text not null, at timestamptz not null default now());

-- ---------------------------------------------------------------------
--  공통 도우미
-- ---------------------------------------------------------------------
create or replace function app.now_ms() returns bigint language sql volatile as
$$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;
create or replace function app.ts_ms(t timestamptz) returns bigint language sql immutable as
$$ select case when t is null then 0 else (extract(epoch from t) * 1000)::bigint end $$;
create or replace function app.ms_ts(ms bigint) returns timestamptz language sql immutable as
$$ select to_timestamp(ms / 1000.0) $$;
create or replace function app.txt(t timestamptz) returns text language sql stable as   -- 2026.12.01 09:00:00 (서울)
$$ select coalesce(to_char(t at time zone 'Asia/Seoul', 'YYYY.MM.DD HH24:MI:SS'), '') $$;
create or replace function app.ms_txt(ms bigint) returns text language sql stable as
$$ select app.txt(app.ms_ts(ms)) $$;
create or replace function app.norm_name(s text) returns text language sql immutable as
$$ select regexp_replace(coalesce(s, ''), '\s', '', 'g') $$;
create or replace function app.norm_phone(s text) returns text language sql immutable as $$
  select case when length(d) = 10 and left(d, 1) = '1' then '0' || d else d end
  from (select regexp_replace(coalesce(s, ''), '\D', '', 'g') d) x $$;
create or replace function app.pkey(n text, p text) returns text language sql immutable as
$$ select app.norm_name(n) || '|' || app.norm_phone(p) $$;
create or replace function app.day_ms(d date) returns bigint language sql immutable as       -- 그날 0시 (서울)
$$ select app.ts_ms((d::timestamp) at time zone 'Asia/Seoul') $$;
create or replace function app.slot_ms(d date, hm text) returns bigint language sql immutable as
$$ select app.ts_ms((d::timestamp + hm::time) at time zone 'Asia/Seoul') $$;
create or replace function app.seoul_date(t timestamptz) returns date language sql immutable as
$$ select (t at time zone 'Asia/Seoul')::date $$;
-- 신청자 페이지 이용 기간: D-5일 0시부터 조회·취소만, 전날 23:59:59까지 취소 가능, 당일은 조회만
create or replace function app.lock_ms(d date) returns bigint language sql immutable as $$ select app.day_ms(d) - 5 * 86400000 $$;
create or replace function app.webend_ms(d date) returns bigint language sql immutable as $$ select app.day_ms(d) - 1 $$;
create or replace function app.slots() returns text[] language sql immutable as $$
  select array['09:00','09:30','10:00','10:30','11:00','11:30','13:00','13:30','14:00','14:30','15:00','15:30','16:00','16:30'] $$;
create or replace function app.err(code text) returns jsonb language sql immutable as $$ select jsonb_build_object('ok', false, 'error', code) $$;
-- '2026-12-01 09:00', '2026. 12. 1 오후 2:00', '2026.12.01 09:00:00' → timestamptz (서울)
create or replace function app.parse_dt(s text) returns timestamptz language plpgsql immutable as $$
declare m text[]; t text[]; h int := 0; mi int := 0; sec int := 0; rest text;
begin
  s := trim(coalesce(s, ''));
  if s = '' then return null; end if;
  m := regexp_match(s, '(\d{4})\D+(\d{1,2})\D+(\d{1,2})');
  if m is null then return null; end if;
  rest := regexp_replace(s, '^.*?\d{4}\D+\d{1,2}\D+\d{1,2}', '');
  t := regexp_match(rest, '(\d{1,2}):(\d{2})(?::(\d{2}))?');
  if t is not null then h := t[1]::int; mi := t[2]::int; sec := coalesce(t[3], '0')::int; end if;
  if rest ~* '(오후|pm)' and h < 12 then h := h + 12; end if;
  if rest ~* '(오전|am)' and h = 12 then h := 0; end if;
  return make_timestamptz(m[1]::int, m[2]::int, m[3]::int, h, mi, sec, 'Asia/Seoul');
end $$;

-- 문서 저장/읽기
create or replace function app.doc_put(k text, i text, d jsonb, del boolean default false) returns bigint language plpgsql as $$
declare n bigint := app.now_ms();
begin
  d := d - 'updatedAt' - 'deleted';
  insert into app.docs (kind, id, data, updated_at, deleted) values (k, i, d, n, del)
  on conflict (kind, id) do update set data = excluded.data, updated_at = greatest(excluded.updated_at, app.docs.updated_at + 1), deleted = excluded.deleted;
  return n;
end $$;
create or replace function app.doc_get(k text, i text) returns jsonb language sql stable as $$
  select data || jsonb_build_object('updatedAt', updated_at, 'deleted', deleted) from app.docs where kind = k and id = i $$;
create or replace function app.pull_kind(k text, since bigint) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(data || jsonb_build_object('updatedAt', updated_at, 'deleted', deleted) order by updated_at), '[]'::jsonb)
  from app.docs where kind = k and updated_at > since $$;

-- ---------------------------------------------------------------------
--  인증: 관리자 비밀키 / 연구비 컨설턴트 번호+비밀번호
-- ---------------------------------------------------------------------
create or replace function app.set_admin_key(k text) returns text language plpgsql as $$
begin
  if length(coalesce(k, '')) < 12 then raise exception '관리자 비밀키는 12자 이상으로 정해 주세요.'; end if;
  insert into app.config values ('admin_key', extensions.crypt(k, extensions.gen_salt('bf', 8)))
  on conflict (key) do update set value = excluded.value;
  return '관리자 비밀키를 저장했습니다.';
end $$;
create or replace function app.is_admin(p jsonb) returns boolean language plpgsql stable as $$
declare h text;
begin
  if coalesce(p->>'key', '') = '' then return false; end if;
  select value into h from app.config where key = 'admin_key';
  return h is not null and h <> '' and extensions.crypt(p->>'key', h) = h;
end $$;
-- 연구비 컨설턴트 로그인 (5번 틀리면 10분 잠금)
create or replace function app.expert_auth(p jsonb) returns app.consultants language plpgsql as $$
declare e app.consultants;
begin
  if coalesce(p->>'expert', '') = '' or coalesce(p->>'pin', '') = '' then return null; end if;
  select * into e from app.consultants where no = p->>'expert' and use;
  if e.no is null or e.pin_hash = '' then return null; end if;
  if e.locked_until is not null and e.locked_until > now() then return null; end if;
  if extensions.crypt(p->>'pin', e.pin_hash) = e.pin_hash then
    if e.fails > 0 then update app.consultants set fails = 0, locked_until = null where no = e.no; end if;
    return e;
  end if;
  update app.consultants set fails = fails + 1, locked_until = case when fails + 1 >= 5 then now() + interval '10 minutes' end where no = e.no;
  return null;
end $$;

-- ---------------------------------------------------------------------
--  설명회 신청 (회차 · 신청 · 대기 · 취소)
-- ---------------------------------------------------------------------
create or replace function app.r_sessions(now_ms bigint) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(o order by o->>'id'), '[]'::jsonb) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'at', app.ts_ms(s.at), 'atText', app.txt(s.at), 'place', s.place, 'cap', s.cap,
      'waitCap', s.wait_cap, 'openAt', app.ts_ms(s.open_at), 'closeAt', app.ts_ms(s.close_at), 'status', upper(s.status),
      'applied', c.applied, 'waiting', c.waiting, 'left', greatest(0, s.cap - c.applied),
      'lockAt', case when s.at is null then 0 else app.lock_ms(app.seoul_date(s.at)) end,
      'phase', case
        when upper(s.status) <> 'OPEN' then 'closed'
        when s.open_at is not null and now_ms < app.ts_ms(s.open_at) then 'before'
        when s.close_at is not null and now_ms > app.ts_ms(s.close_at) then 'closed'
        when s.at is not null and now_ms >= app.lock_ms(app.seoul_date(s.at)) then 'locked'
        when s.cap - c.applied > 0 and c.waiting = 0 then 'open'
        when c.waiting < s.wait_cap then 'wait' else 'full' end) o
    from app.sessions s,
    lateral (select (select count(*) from app.applications a where a.session_id = s.id and a.status = 'CONFIRMED')::int applied,
                    (select count(*) from app.waitlist w where w.session_id = s.id and w.status = 'WAITING')::int waiting) c
  ) x $$;
create or replace function app.r_session(sid text, now_ms bigint) returns jsonb language sql stable as $$
  select e from jsonb_array_elements(app.r_sessions(now_ms)) e where e->>'id' = upper(sid) $$;

create or replace function app.r_log(no text, typ text, bef text, aft text, who text, memo text) returns void language sql as $$
  insert into app.reg_log (receipt_no, type, before, after, by, memo) values (no, typ, bef, aft, who, coalesce(memo, '')) $$;

create or replace function app.r_next_no(sid text) returns int language sql stable as $$
  select coalesce(max((regexp_match(receipt_no, sid || '_(\d+)$', 'i'))[1]::int), 0) + 1 from app.applications $$;
create or replace function app.r_receipt(sid text, at_ms bigint) returns text language sql stable as $$
  select 'Tsrnd_' || to_char(app.ms_ts(case when at_ms > 0 then at_ms else app.now_ms() end) at time zone 'Asia/Seoul', 'YYYYMM') || '_' || sid || '_' || lpad(app.r_next_no(sid)::text, 3, '0') $$;

create or replace function app.r_project(no text) returns jsonb language plpgsql stable as $$
declare n text := upper(regexp_replace(coalesce(no, ''), '\s', '', 'g')); pr app.projects; orgs jsonb;
begin
  if n = '' then return app.err('input'); end if;
  select coalesce(jsonb_agg(org), '[]') into orgs from app.project_orgs where upper(regexp_replace(project_no, '\s', '', 'g')) = n;
  if not exists (select 1 from app.projects) then return jsonb_build_object('ok', true, 'eligible', true, 'unchecked', true, 'orgs', orgs); end if;
  select * into pr from app.projects where upper(regexp_replace(project_no, '\s', '', 'g')) = n;
  if pr.project_no is null or not pr.eligible then return jsonb_build_object('ok', true, 'eligible', false); end if;
  return jsonb_build_object('ok', true, 'eligible', true, 'agency', pr.agency, 'orgs', orgs);
end $$;

create or replace function app.r_apply(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare nm text := app.norm_name(p->>'name'); ph text := app.norm_phone(p->>'phone'); em text := trim(coalesce(p->>'email', ''));
  pj text := trim(coalesce(p->>'projectNo', '')); org text := trim(coalesce(p->>'org', '')); ag text := trim(coalesce(p->>'agency', ''));
  s jsonb; prj jsonb; no text; sq int; dup record; ord int;
begin
  if nm = '' or length(ph) < 10 or em !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or pj = '' or org = '' or ag = '' then return app.err('input'); end if;
  if not coalesce((p->>'consent')::boolean, false) then return app.err('consent'); end if;
  prj := app.r_project(pj);
  if (prj->>'ok')::boolean and not (prj->>'eligible')::boolean then return app.err('project'); end if;
  s := app.r_session(coalesce(p->>'session', ''), now_ms);
  if s is null then return app.err('session'); end if;
  if s->>'phase' = 'before' then return jsonb_build_object('ok', false, 'error', 'notOpen', 'openAt', s->'openAt', 'now', now_ms); end if;
  if s->>'phase' in ('closed', 'locked') then return app.err(s->>'phase'); end if;
  select session_id, 'confirmed' kind into dup from app.applications where phone = ph and status = 'CONFIRMED' limit 1;
  if dup.session_id is null then select session_id, 'waiting' kind into dup from app.waitlist where phone = ph and status = 'WAITING' limit 1; end if;
  if dup.session_id is not null then return jsonb_build_object('ok', false, 'error', 'dup', 'session', dup.session_id, 'kind', dup.kind); end if;
  if s->>'phase' = 'open' then
    no := app.r_receipt(s->>'id', (s->>'at')::bigint);
    insert into app.applications (receipt_no, applied_at, session_id, project_no, name, phone, email, status, consent, consent_at, org, agency)
    values (no, app.ms_ts(now_ms), s->>'id', pj, nm, ph, em, 'CONFIRMED', 'Y', app.ms_ts(now_ms), org, ag);
    perform app.r_log(no, 'APPLY', '', (s->>'id') || ' / CONFIRMED', '신청자', '');
    return jsonb_build_object('ok', true, 'kind', 'confirmed', 'receiptNo', no, 'session', s->>'id', 'at', app.ms_txt(now_ms));
  end if;
  if s->>'phase' = 'wait' then
    select coalesce(max(seq), 0) + 1 into sq from app.waitlist where session_id = s->>'id';
    no := 'WAIT_' || (s->>'id') || '_' || lpad(sq::text, 3, '0');
    select count(*) + 1 into ord from app.waitlist where session_id = s->>'id' and status = 'WAITING';
    insert into app.waitlist (receipt_no, applied_at, session_id, seq, project_no, agency, org, name, phone, email, status)
    values (no, app.ms_ts(now_ms), s->>'id', sq, pj, ag, org, nm, ph, em, 'WAITING');
    perform app.r_log(no, 'WAITLIST_APPLY', '', (s->>'id') || ' / WAITING', '신청자', '');
    return jsonb_build_object('ok', true, 'kind', 'waiting', 'receiptNo', no, 'session', s->>'id', 'order', ord, 'at', app.ms_txt(now_ms));
  end if;
  return app.err('full');
end $$;

-- 내 신청 목록 (성명+휴대폰)
create or replace function app.r_mine(nm text, ph text, now_ms bigint) returns jsonb language sql stable as $$
  with s as (select * from app.sessions),
  l as (
    select 'confirmed' kind, a.receipt_no, a.session_id, a.status, 0 seq, 0 ord, app.txt(a.applied_at) at, app.txt(a.canceled_at) canceled_at,
           '' confirmed_no, a.org, a.project_no, a.email
    from app.applications a where app.norm_name(a.name) = nm and a.phone = ph
    union all
    select 'waiting', w.receipt_no, w.session_id, w.status, w.seq,
           case when w.status = 'WAITING' then (select count(*) from app.waitlist x where x.session_id = w.session_id and x.status = 'WAITING' and x.seq < w.seq) + 1 else 0 end,
           app.txt(w.applied_at), app.txt(w.canceled_at), w.confirmed_no, w.org, w.project_no, w.email
    from app.waitlist w where app.norm_name(w.name) = nm and w.phone = ph)
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('kind', l.kind, 'receiptNo', l.receipt_no, 'session', l.session_id, 'status', l.status,
      'seq', case when l.kind = 'waiting' then l.seq end, 'order', case when l.kind = 'waiting' then l.ord end,
      'at', l.at, 'canceledAt', l.canceled_at, 'confirmedNo', case when l.kind = 'waiting' then l.confirmed_no end,
      'org', l.org, 'projectNo', l.project_no, 'email', l.email,
      'sessionName', coalesce(s.name, l.session_id), 'sessionAt', app.ts_ms(s.at), 'place', coalesce(s.place, ''),
      'active', l.status in ('CONFIRMED', 'WAITING'),
      'deadline', case when s.at is null then 0 else app.webend_ms(app.seoul_date(s.at)) end,
      'cancelable', l.status in ('CONFIRMED', 'WAITING') and (s.at is null or now_ms <= app.webend_ms(app.seoul_date(s.at)))))
    order by (l.status in ('CONFIRMED', 'WAITING')) desc, l.at desc), '[]'::jsonb)
  from l left join s on s.id = l.session_id $$;

-- 설명회 취소 → 남은 유효 신청이 없으면 1:1 맞춤 상담도 취소
create or replace function app.r_do_cancel(no text, p_kind text, who text, memo text, now_ms bigint) returns void language plpgsql as $$
declare nm text; ph text; sid text; st text; r jsonb;
begin
  if p_kind = 'confirmed' then
    update app.applications set status = 'CANCELED', canceled_at = app.ms_ts(now_ms) where receipt_no = no returning app.norm_name(name), phone, session_id into nm, ph, sid;
    perform app.r_log(no, case when who = '신청자' then 'SELF_CANCEL' else 'CANCEL' end, sid || ' / CONFIRMED', sid || ' / CANCELED', who, memo);
  else
    update app.waitlist set status = 'CANCELED', canceled_at = app.ms_ts(now_ms) where receipt_no = no returning app.norm_name(name), phone, session_id into nm, ph, sid;
    perform app.r_log(no, case when who = '신청자' then 'WAITLIST_SELF_CANCELED' else 'WAITLIST_ADMIN_CANCELED' end, sid || ' / WAITING', sid || ' / CANCELED', who, memo);
  end if;
  if not exists (select 1 from app.applications where app.norm_name(name) = nm and phone = ph and status = 'CONFIRMED')
     and not exists (select 1 from app.waitlist where app.norm_name(name) = nm and phone = ph and status = 'WAITING') then
    for r in select data from app.docs where kind = 'consults' and not deleted and data->>'personKey' = nm || '|' || ph and data->>'status' = 'active' loop
      perform app.doc_put('consults', r->>'id', r || jsonb_build_object('status', 'canceled', 'canceledAt', now_ms, 'canceledAtText', app.ms_txt(now_ms),
        'cancelBy', 'auto', 'cancelReason', '설명회 신청 취소'));
    end loop;
  end if;
end $$;

create or replace function app.r_find(no text) returns jsonb language sql stable as $$
  select coalesce(
    (select jsonb_build_object('kind', 'confirmed', 'receiptNo', receipt_no, 'session', session_id, 'status', status) from app.applications where receipt_no = no),
    (select jsonb_build_object('kind', 'waiting', 'receiptNo', receipt_no, 'session', session_id, 'status', status) from app.waitlist where receipt_no = no)) $$;

create or replace function app.r_admin_list(now_ms bigint) returns jsonb language sql stable as $$
  select jsonb_build_object('ok', true, 'now', now_ms, 'sessions', app.r_sessions(now_ms), 'days', app.c_days_all(),
    'apps', (select coalesce(jsonb_agg(jsonb_build_object('접수번호', receipt_no, '신청일시', app.txt(applied_at), '회차ID', session_id, '과제번호', project_no,
        '성명', name, '휴대폰번호', phone, '이메일주소', email, '상태', status, '취소일시', app.txt(canceled_at), '개인정보동의', consent,
        '동의일시', app.txt(consent_at), '연구개발기관명', org, '전문기관', agency) order by applied_at), '[]') from app.applications),
    'waits', (select coalesce(jsonb_agg(jsonb_build_object('대기접수번호', receipt_no, '접수일시', app.txt(applied_at), '회차ID', session_id, '발급순번', seq::text,
        '과제번호', project_no, '전문기관', agency, '연구개발기관명', org, '성명', name, '휴대폰번호', phone, '이메일주소', email, '상태', status,
        '취소일시', app.txt(canceled_at), '승인일시', app.txt(approved_at), '확정접수번호', confirmed_no) order by session_id, seq), '[]') from app.waitlist)) $$;

create or replace function app.r_admin_approve(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare x jsonb := app.r_find(coalesce(p->>'receiptNo', '')); s jsonb; w app.waitlist; no text;
begin
  if x is null or x->>'kind' <> 'waiting' or x->>'status' <> 'WAITING' then return app.err('notFound'); end if;
  s := app.r_session(x->>'session', now_ms);
  if coalesce((s->>'left')::int, 0) <= 0 and not coalesce((p->>'force')::boolean, false) then return app.err('toFull'); end if;
  select * into w from app.waitlist where receipt_no = x->>'receiptNo';
  no := app.r_receipt(w.session_id, coalesce((s->>'at')::bigint, 0));
  insert into app.applications (receipt_no, applied_at, session_id, project_no, name, phone, email, status, consent, consent_at, org, agency)
  values (no, app.ms_ts(now_ms), w.session_id, w.project_no, w.name, w.phone, w.email, 'CONFIRMED', 'Y', w.applied_at, w.org, w.agency);
  update app.waitlist set status = 'APPROVED', approved_at = app.ms_ts(now_ms), confirmed_no = no where receipt_no = w.receipt_no;
  perform app.r_log(w.receipt_no, 'WAITLIST_APPROVED', w.session_id || ' / WAITING', no || ' / CONFIRMED', '관리자', p->>'memo');
  return jsonb_build_object('ok', true, 'receiptNo', no);
end $$;

create or replace function app.r_admin_change(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare x jsonb := app.r_find(coalesce(p->>'receiptNo', '')); t jsonb := app.r_session(coalesce(p->>'toSession', ''), now_ms);
begin
  if x is null or x->>'kind' <> 'confirmed' or x->>'status' <> 'CONFIRMED' or t is null then return app.err('notFound'); end if;
  if (t->>'left')::int <= 0 and not coalesce((p->>'force')::boolean, false) then return app.err('toFull'); end if;
  update app.applications set session_id = t->>'id' where receipt_no = x->>'receiptNo';
  perform app.r_log(x->>'receiptNo', 'SESSION_CHANGE', x->>'session', t->>'id', '관리자', p->>'memo');
  return jsonb_build_object('ok', true);
end $$;

-- 회차 관리 (관리자): 추가·수정, 신청 내역이 없는 회차만 삭제
create or replace function app.r_admin_session(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare v_id text := upper(trim(coalesce(p->>'id', ''))); v_at timestamptz; v_open timestamptz; v_close timestamptz; n int;
begin
  if v_id !~ '^[A-Z0-9_-]{1,20}$' then return app.err('id'); end if;
  if p->>'action' = 'r_admin_session_del' then
    select (select count(*) from app.applications where session_id = v_id) + (select count(*) from app.waitlist where session_id = v_id) into n;
    if n > 0 then return jsonb_build_object('ok', false, 'error', 'inUse', 'count', n); end if;
    delete from app.sessions where id = v_id;
    return jsonb_build_object('ok', true);
  end if;
  v_at := app.parse_dt(p->>'at'); v_open := app.parse_dt(p->>'openAt'); v_close := app.parse_dt(p->>'closeAt');
  if trim(coalesce(p->>'name', '')) = '' or v_at is null then return app.err('input'); end if;
  if coalesce(p->>'cap', '') !~ '^\d{1,5}$' or coalesce(p->>'waitCap', '0') !~ '^\d{1,5}$' then return app.err('cap'); end if;
  if v_open is not null and v_close is not null and v_close <= v_open then return app.err('period'); end if;
  insert into app.sessions (id, name, at, place, cap, wait_cap, open_at, close_at, status)
  values (v_id, trim(p->>'name'), v_at, trim(coalesce(p->>'place', '')), (p->>'cap')::int, coalesce(nullif(p->>'waitCap', ''), '0')::int,
          v_open, v_close, case when upper(coalesce(p->>'status', 'OPEN')) = 'CLOSED' then 'CLOSED' else 'OPEN' end)
  on conflict (id) do update set name = excluded.name, at = excluded.at, place = excluded.place, cap = excluded.cap, wait_cap = excluded.wait_cap,
    open_at = excluded.open_at, close_at = excluded.close_at, status = excluded.status;
  perform app.r_log(v_id, 'SESSION_SAVE', '', trim(p->>'name') || ' / 정원 ' || (p->>'cap') || ' / 대기 ' || coalesce(nullif(p->>'waitCap', ''), '0'), '관리자', '');
  return jsonb_build_object('ok', true);
end $$;

-- 1:1 맞춤 상담 일정 관리 (관리자): 추가·수정, 상담 신청이 없는 일정만 삭제
create or replace function app.c_days_all() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'date', to_char(date, 'YYYY-MM-DD'), 'place', place, 'sessions', sessions,
    'openAt', app.ts_ms(open_at), 'use', use,
    'count', (select count(*) from app.docs d where d.kind = 'consults' and not d.deleted and d.data->>'day' = c.id and app.c_holds(d.data)))
    order by date, id), '[]') from app.consult_days c $$;
create or replace function app.c_admin_day(p jsonb) returns jsonb language plpgsql as $$
declare v_id text := upper(trim(coalesce(p->>'id', ''))); v_date date; n int; v_sess text;
begin
  if v_id !~ '^[A-Z0-9_-]{1,20}$' then return app.err('id'); end if;
  if p->>'action' = 'c_admin_day_del' then
    select count(*) into n from app.docs where kind = 'consults' and not deleted and data->>'day' = v_id;
    if n > 0 then return jsonb_build_object('ok', false, 'error', 'inUse', 'count', n); end if;
    delete from app.consult_days where id = v_id;
    return jsonb_build_object('ok', true, 'days', app.c_days_all());
  end if;
  begin v_date := (p->>'date')::date; exception when others then return app.err('input'); end;
  v_sess := (select string_agg(x, ',' order by x) from unnest(regexp_split_to_array(upper(coalesce(p->>'sessions', '')), '[^A-Z0-9_-]+')) x where x <> '');
  if v_date is null or coalesce(v_sess, '') = '' then return app.err('input'); end if;
  insert into app.consult_days (id, name, date, place, sessions, open_at, use)
  values (v_id, trim(coalesce(p->>'name', '')), v_date, trim(coalesce(p->>'place', '')), v_sess, app.parse_dt(p->>'openAt'), coalesce((p->>'use')::boolean, true))
  on conflict (id) do update set name = excluded.name, date = excluded.date, place = excluded.place, sessions = excluded.sessions,
    open_at = excluded.open_at, use = excluded.use;
  return jsonb_build_object('ok', true, 'days', app.c_days_all());
end $$;

-- 예전 구글 시트 명단 가져오기 (관리자): kind = apps | waits | projects | project_orgs | sessions, rows = [{열이름: 값}]
create or replace function app.r_admin_import(p jsonb) returns jsonb language plpgsql as $$
declare k text := p->>'kind'; r jsonb; n int := 0; skip int := 0;
  g text;
begin
  if coalesce((p->>'replace')::boolean, false) then
    if k = 'apps' then delete from app.applications; elsif k = 'waits' then delete from app.waitlist;
    elsif k = 'projects' then delete from app.projects; elsif k = 'project_orgs' then delete from app.project_orgs; end if;
  end if;
  for r in select * from jsonb_array_elements(coalesce(p->'rows', '[]')) loop
    if k = 'apps' then
      if coalesce(r->>'접수번호', '') = '' then skip := skip + 1; continue; end if;
      insert into app.applications (receipt_no, applied_at, session_id, project_no, name, phone, email, status, canceled_at, consent, consent_at, org, agency)
      values (trim(r->>'접수번호'), coalesce(app.parse_dt(r->>'신청일시'), now()), upper(trim(coalesce(r->>'회차ID', r->>'회차', ''))), trim(coalesce(r->>'과제번호', '')),
              app.norm_name(r->>'성명'), app.norm_phone(r->>'휴대폰번호'), trim(coalesce(r->>'이메일주소', r->>'이메일', '')),
              upper(coalesce(nullif(trim(r->>'상태'), ''), 'CONFIRMED')), app.parse_dt(r->>'취소일시'), coalesce(nullif(r->>'개인정보동의', ''), 'Y'),
              app.parse_dt(r->>'동의일시'), trim(coalesce(r->>'연구개발기관명', r->>'기관', '')), trim(coalesce(r->>'전문기관', '')))
      on conflict (receipt_no) do update set applied_at = excluded.applied_at, session_id = excluded.session_id, project_no = excluded.project_no,
        name = excluded.name, phone = excluded.phone, email = excluded.email, status = excluded.status, canceled_at = excluded.canceled_at,
        org = excluded.org, agency = excluded.agency;
    elsif k = 'waits' then
      if coalesce(r->>'대기접수번호', '') = '' then skip := skip + 1; continue; end if;
      insert into app.waitlist (receipt_no, applied_at, session_id, seq, project_no, agency, org, name, phone, email, status, canceled_at, approved_at, confirmed_no)
      values (trim(r->>'대기접수번호'), coalesce(app.parse_dt(r->>'접수일시'), now()), upper(trim(coalesce(r->>'회차ID', ''))),
              coalesce(nullif(regexp_replace(coalesce(r->>'발급순번', ''), '\D', '', 'g'), '')::int, 0), trim(coalesce(r->>'과제번호', '')),
              trim(coalesce(r->>'전문기관', '')), trim(coalesce(r->>'연구개발기관명', '')), app.norm_name(r->>'성명'), app.norm_phone(r->>'휴대폰번호'),
              trim(coalesce(r->>'이메일주소', '')), upper(coalesce(nullif(trim(r->>'상태'), ''), 'WAITING')), app.parse_dt(r->>'취소일시'),
              app.parse_dt(r->>'승인일시'), trim(coalesce(r->>'확정접수번호', '')))
      on conflict (receipt_no) do update set applied_at = excluded.applied_at, session_id = excluded.session_id, seq = excluded.seq, project_no = excluded.project_no,
        agency = excluded.agency, org = excluded.org, name = excluded.name, phone = excluded.phone, email = excluded.email, status = excluded.status,
        canceled_at = excluded.canceled_at, approved_at = excluded.approved_at, confirmed_no = excluded.confirmed_no;
    elsif k = 'projects' then
      g := trim(coalesce(r->>'과제번호', ''));
      if g = '' then skip := skip + 1; continue; end if;
      insert into app.projects values (g, not (coalesce(r->>'신청가능', 'Y') ~* '^n'), trim(coalesce(r->>'전문기관', '')))
      on conflict (project_no) do update set eligible = excluded.eligible, agency = excluded.agency;
    elsif k = 'project_orgs' then
      if coalesce(r->>'과제번호', '') = '' or coalesce(r->>'연구개발기관명', '') = '' then skip := skip + 1; continue; end if;
      insert into app.project_orgs values (trim(r->>'과제번호'), trim(r->>'연구개발기관명')) on conflict do nothing;
    elsif k = 'sessions' then
      if coalesce(r->>'회차ID', '') = '' then skip := skip + 1; continue; end if;
      insert into app.sessions values (upper(trim(r->>'회차ID')), coalesce(r->>'회차명', ''), app.parse_dt(r->>'행사일시'), coalesce(r->>'장소', ''),
        coalesce(nullif(regexp_replace(coalesce(r->>'정원', ''), '\D', '', 'g'), '')::int, 0),
        coalesce(nullif(regexp_replace(coalesce(r->>'대기정원', ''), '\D', '', 'g'), '')::int, 20),
        app.parse_dt(r->>'접수시작'), app.parse_dt(r->>'접수마감'), upper(coalesce(nullif(trim(r->>'운영상태'), ''), 'OPEN')))
      on conflict (id) do update set name = excluded.name, at = excluded.at, place = excluded.place, cap = excluded.cap, wait_cap = excluded.wait_cap,
        open_at = excluded.open_at, close_at = excluded.close_at, status = excluded.status;
    else
      return app.err('kind');
    end if;
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'count', n, 'skipped', skip);
end $$;

-- ---------------------------------------------------------------------
--  1:1 맞춤 상담
-- ---------------------------------------------------------------------
create or replace function app.c_days() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', coalesce(nullif(name, ''), id), 'date', to_char(date, 'YYYY-MM-DD'), 'place', place,
    'sessions', (select coalesce(jsonb_agg(x), '[]') from unnest(regexp_split_to_array(upper(sessions), '[^S0-9]+')) x where x <> ''),
    'openAt', app.ts_ms(open_at), 'lockAt', app.lock_ms(date), 'webEnd', app.webend_ms(date)) order by date, id), '[]') from app.consult_days where use $$;
create or replace function app.c_day(i text) returns jsonb language sql stable as $$
  select e from jsonb_array_elements(app.c_days()) e where e->>'id' = i $$;
create or replace function app.c_experts() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object('no', no, 'name', coalesce(nullif(name, ''), '컨설턴트 ' || no)) order by sort, length(no), no), '[]')
  from app.consultants where use $$;
create or replace function app.c_holds(r jsonb) returns boolean language sql immutable as $$ select r->>'status' in ('active', 'done') $$;
create or replace function app.c_get(i text) returns jsonb language sql stable as $$
  select data from app.docs where kind = 'consults' and id = i and not deleted $$;
create or replace function app.c_save(r jsonb) returns void language sql as $$ select app.doc_put('consults', r->>'id', r) $$;
create or replace function app.c_public(r jsonb) returns jsonb language sql immutable as $$
  select case when r is null then null else jsonb_build_object('id', r->'id', 'day', r->'day', 'slot', r->'slot', 'companions', coalesce(r->'companions', '0'),
    'question', coalesce(r->>'question', ''), 'hasImage', coalesce((r->>'hasImage')::boolean, false), 'status', r->'status',
    'createdAtText', r->'createdAtText', 'cancelReason', coalesce(r->>'cancelReason', '')) end $$;

-- 상담 신청 자격: 설명회 참석 확정 또는 데스크 참석 기록
create or replace function app.c_person(n text, ph text) returns jsonb language sql stable as $$
  with src as (
    select a.org, a.receipt_no, a.project_no, a.session_id s, 1 o from app.applications a
    where a.status = 'CONFIRMED' and app.norm_name(a.name) = n and a.phone = ph
    union all
    select d.data->>'org', d.data->>'receiptNo', d.data->>'projectNo', d.data->>'session', 2 from app.docs d
    where d.kind = 'attend' and not d.deleted and app.norm_name(d.data->>'name') = n and app.norm_phone(d.data->>'phone') = ph)
  select case when count(*) = 0 then null else jsonb_build_object('name', n,
    'org', coalesce((array_agg(org order by o) filter (where coalesce(org, '') <> ''))[1], ''),
    'receiptNo', coalesce((array_agg(receipt_no order by o) filter (where coalesce(receipt_no, '') <> ''))[1], ''),
    'projectNo', coalesce((array_agg(project_no order by o) filter (where coalesce(project_no, '') <> ''))[1], ''),
    'sessions', jsonb_agg(distinct s)) end from src $$;
create or replace function app.c_who(p jsonb) returns jsonb language plpgsql stable as $$
declare n text := app.norm_name(p->>'name'); ph text := app.norm_phone(p->>'phone'); pe jsonb;
begin
  if n = '' or length(ph) < 10 then return jsonb_build_object('error', 'input'); end if;
  pe := app.c_person(n, ph);
  if pe is null then return jsonb_build_object('error', 'notEligible'); end if;
  return jsonb_build_object('person', pe, 'key', n || '|' || ph,
    'days', (select coalesce(jsonb_agg(d->'id'), '[]') from jsonb_array_elements(app.c_days()) d where (d->'sessions') ?| array(select jsonb_array_elements_text(pe->'sessions'))));
end $$;

create or replace function app.c_check_slot(d jsonb, slot text, now_ms bigint) returns text language sql stable as $$
  select case when d is null then 'day' when not (slot = any(app.slots())) then 'slot'
    when app.slot_ms((d->>'date')::date, slot) <= now_ms then 'past' else '' end $$;

-- 비어 있는 연구비 컨설턴트 중 그날 상담이 가장 적은 사람
create or replace function app.c_pick(dy text, sl text, excl text) returns jsonb language sql stable as $$
  select jsonb_build_object('no', e->>'no', 'name', e->>'name') from jsonb_array_elements(app.c_experts()) with ordinality x(e, ord)
  where not exists (select 1 from app.docs d where d.kind = 'consults' and not d.deleted and d.id <> coalesce(excl, '') and app.c_holds(d.data)
                    and d.data->>'day' = dy and d.data->>'slot' = sl and d.data->>'expert' = e->>'no')
  order by (select count(*) from app.docs d where d.kind = 'consults' and not d.deleted and d.id <> coalesce(excl, '') and app.c_holds(d.data)
            and d.data->>'day' = dy and d.data->>'expert' = e->>'no'), ord
  limit 1 $$;

create or replace function app.c_create(o jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare ex jsonb := app.c_pick(o->>'day', o->>'slot', null); r jsonb;
begin
  if ex is null then return app.err('full'); end if;
  r := jsonb_build_object('id', 'C' || now_ms || substr(md5(random()::text), 1, 4), 'day', o->>'day', 'slot', o->>'slot',
    'expert', ex->>'no', 'expertName', ex->>'name', 'name', app.norm_name(o->>'name'), 'phone', app.norm_phone(o->>'phone'),
    'personKey', app.pkey(o->>'name', o->>'phone'), 'org', coalesce(o->>'org', ''), 'receiptNo', coalesce(o->>'receiptNo', ''),
    'projectNo', coalesce(o->>'projectNo', ''), 'companions', least(20, greatest(0, coalesce(nullif(regexp_replace(coalesce(o->>'companions', '0'), '[^0-9]', '', 'g'), '')::int, 0))),
    'question', left(coalesce(o->>'question', ''), 2000), 'questionAt', case when coalesce(o->>'question', '') <> '' then app.ms_txt(now_ms) else '' end,
    'status', 'active', 'source', o->>'source', 'createdAt', now_ms, 'createdAtText', app.ms_txt(now_ms), 'by', coalesce(o->>'by', ''));
  perform app.c_save(r);
  return jsonb_build_object('ok', true, 'booking', r);
end $$;

create or replace function app.c_board(dy text, now_ms bigint) returns jsonb language sql stable as $$
  select jsonb_build_object('ok', true, 'now', now_ms, 'days', app.c_days(), 'cap', jsonb_array_length(app.c_experts()), 'slots', to_jsonb(app.slots()),
    'taken', coalesce((select jsonb_object_agg(q2.dk, q2.slots) from (
        select q.dk, jsonb_object_agg(q.sk, q.n) as slots from (
          select data->>'day' as dk, data->>'slot' as sk, count(*) as n from app.docs
          where kind = 'consults' and not deleted and app.c_holds(data) and (dy is null or dy = '' or data->>'day' = dy) group by 1, 2) q
        group by q.dk) q2), '{}'::jsonb)) $$;

create or replace function app.c_me(p jsonb, now_ms bigint) returns jsonb language plpgsql stable as $$
declare w jsonb := app.c_who(p); bk jsonb; lc jsonb; d jsonb;
begin
  if w ? 'error' then return app.err(w->>'error'); end if;
  select data into bk from app.docs where kind = 'consults' and not deleted and data->>'personKey' = w->>'key' and app.c_holds(data) order by updated_at desc limit 1;
  if bk is null then
    select data into lc from app.docs where kind = 'consults' and not deleted and data->>'personKey' = w->>'key' and data->>'status' = 'canceled'
      and coalesce(data->>'cancelBy', '') <> 'self' order by (data->>'canceledAt')::bigint desc nulls last limit 1;
  else d := app.c_day(bk->>'day'); end if;
  return jsonb_build_object('ok', true, 'now', now_ms, 'name', w->'person'->'name', 'org', w->'person'->'org', 'days', w->'days', 'canMove', false,
    'dayRule', case when d is null then null else jsonb_build_object('lockAt', d->'lockAt', 'webEnd', d->'webEnd') end,
    'booking', app.c_public(bk), 'lastCanceled', app.c_public(lc));
end $$;

create or replace function app.c_book(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare w jsonb := app.c_who(p); d jsonb := app.c_day(coalesce(p->>'day', '')); bad text; mine jsonb; res jsonb;
begin
  if w ? 'error' then return app.err(w->>'error'); end if;
  if d is null or not ((w->'days') ? (d->>'id')) then return app.err('notEligibleDay'); end if;
  if (d->>'openAt')::bigint > 0 and now_ms < (d->>'openAt')::bigint then return jsonb_build_object('ok', false, 'error', 'notOpen', 'openAt', d->'openAt', 'now', now_ms); end if;
  if now_ms >= (d->>'lockAt')::bigint then return app.err(case when now_ms > (d->>'webEnd')::bigint then 'desk' else 'locked' end); end if;
  bad := app.c_check_slot(d, p->>'slot', now_ms);
  if bad <> '' then return app.err(bad); end if;
  select data into mine from app.docs where kind = 'consults' and not deleted and data->>'personKey' = w->>'key' and app.c_holds(data) limit 1;
  if mine is not null then return jsonb_build_object('ok', false, 'error', 'already', 'booking', app.c_public(mine)); end if;
  res := app.c_create(jsonb_build_object('day', d->>'id', 'slot', p->>'slot', 'name', w->'person'->>'name', 'phone', p->>'phone', 'org', w->'person'->>'org',
    'receiptNo', w->'person'->>'receiptNo', 'projectNo', w->'person'->>'projectNo', 'companions', p->'companions', 'source', 'web'), now_ms);
  if not (res->>'ok')::boolean then return res; end if;
  return jsonb_build_object('ok', true, 'booking', app.c_public(res->'booking'));
end $$;

-- 신청자 본인 기록 찾기 (활성 상담만)
create or replace function app.c_mine(p jsonb) returns jsonb language plpgsql stable as $$
declare w jsonb := app.c_who(p); r jsonb;
begin
  if w ? 'error' then return jsonb_build_object('error', w->>'error'); end if;
  r := app.c_get(coalesce(p->>'id', ''));
  if r is null or r->>'personKey' <> w->>'key' or r->>'status' <> 'active' then return jsonb_build_object('error', 'notFound'); end if;
  if app.now_ms() > coalesce((app.c_day(r->>'day')->>'webEnd')::bigint, 9e15::bigint) then return jsonb_build_object('error', 'desk'); end if;
  return r;
end $$;

create or replace function app.c_question(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare r jsonb := app.c_mine(p);
begin
  if r ? 'error' then return app.err(r->>'error'); end if;
  r := r || jsonb_build_object('question', left(coalesce(p->>'question', ''), 2000), 'questionAt', app.ms_txt(now_ms));
  if p ? 'companions' then r := r || jsonb_build_object('companions', least(20, greatest(0, coalesce(nullif(regexp_replace(p->>'companions', '[^0-9]', '', 'g'), '')::int, 0)))); end if;
  perform app.c_save(r);
  return jsonb_build_object('ok', true, 'booking', app.c_public(r));
end $$;

create or replace function app.c_cancel(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare r jsonb := app.c_mine(p);
begin
  if r ? 'error' then return app.err(r->>'error'); end if;
  perform app.c_save(r || jsonb_build_object('status', 'canceled', 'canceledAt', now_ms, 'canceledAtText', app.ms_txt(now_ms), 'cancelBy', 'self', 'cancelReason', '신청자 취소'));
  return jsonb_build_object('ok', true);
end $$;

create or replace function app.c_image_put(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare r jsonb := app.c_mine(p); dt text := coalesce(p->>'data', '');
begin
  if r ? 'error' then return app.err(r->>'error'); end if;
  if dt !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' then return app.err('image'); end if;
  if length(dt) > 1400000 then return app.err('imageSize'); end if;
  insert into app.consult_images values (r->>'id', dt, now()) on conflict (id) do update set data = excluded.data, at = excluded.at;
  r := r || jsonb_build_object('hasImage', true, 'imageAt', app.ms_txt(now_ms));
  perform app.c_save(r);
  return jsonb_build_object('ok', true, 'booking', app.c_public(r));
end $$;
create or replace function app.c_image_del(p jsonb) returns jsonb language plpgsql as $$
declare r jsonb := app.c_mine(p);
begin
  if r ? 'error' then return app.err(r->>'error'); end if;
  delete from app.consult_images where id = r->>'id';
  r := r || jsonb_build_object('hasImage', false, 'imageAt', '');
  perform app.c_save(r);
  return jsonb_build_object('ok', true, 'booking', app.c_public(r));
end $$;

-- 같은 상담을 다른 빈 시간으로 (가능하면 같은 연구비 컨설턴트)
create or replace function app.c_move(r jsonb, sl text, now_ms bigint, who text) returns jsonb language plpgsql as $$
declare d jsonb := app.c_day(r->>'day'); bad text; ex jsonb;
begin
  if r->>'slot' = sl then return app.err('same'); end if;
  bad := app.c_check_slot(d, sl, now_ms);
  if bad <> '' then return app.err(bad); end if;
  select jsonb_build_object('no', e->>'no', 'name', e->>'name') into ex from jsonb_array_elements(app.c_experts()) e
  where e->>'no' = r->>'expert' and not exists (select 1 from app.docs x where x.kind = 'consults' and not x.deleted and x.id <> r->>'id' and app.c_holds(x.data)
      and x.data->>'day' = r->>'day' and x.data->>'slot' = sl and x.data->>'expert' = e->>'no');
  if ex is null then ex := app.c_pick(r->>'day', sl, r->>'id'); end if;
  if ex is null then return app.err('full'); end if;
  r := r || jsonb_build_object('history', coalesce(r->'history', '[]') || jsonb_build_array(jsonb_build_object('from', r->>'slot', 'fromExpert', r->>'expertName',
         'to', sl, 'toExpert', ex->>'name', 'at', app.ms_txt(now_ms), 'by', who)), 'slot', sl, 'expert', ex->>'no', 'expertName', ex->>'name');
  perform app.c_save(r);
  return jsonb_build_object('ok', true, 'booking', r);
end $$;

-- 관리자 / 연구비 컨설턴트 공용 인증 결과: {role:'admin'} | {role:'expert', no, name}
create or replace function app.c_auth(p jsonb) returns jsonb language plpgsql as $$
declare e app.consultants;
begin
  if app.is_admin(p) then return jsonb_build_object('role', 'admin'); end if;
  e := app.expert_auth(p);
  if e.no is null then return null; end if;
  return jsonb_build_object('role', 'expert', 'no', e.no, 'name', coalesce(nullif(e.name, ''), '컨설턴트 ' || e.no));
end $$;
create or replace function app.c_by(a jsonb) returns text language sql immutable as $$
  select case when a->>'role' = 'admin' then '관리자' else '컨설턴트 ' || (a->>'name') end $$;
-- 상담 기록 하나를 고칠 권한 (연구비 컨설턴트는 자기 상담만)
create or replace function app.c_staff_rec(a jsonb, i text) returns jsonb language sql stable as $$
  select r from (select app.c_get(i) r) x where r is not null and (a->>'role' = 'admin' or r->>'expert' = a->>'no') $$;

create or replace function app.c_staff(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare a jsonb; act text := p->>'action'; r jsonb; d jsonb; bad text; mine jsonb; pe jsonb; img text; res jsonb;
begin
  a := app.c_auth(p);
  if a is null then return app.err('auth'); end if;
  if act = 'c_staff_login' then
    return jsonb_build_object('ok', true, 'role', a->>'role', 'me', case when a->>'role' = 'expert' then jsonb_build_object('no', a->>'no', 'name', a->>'name') end,
      'experts', app.c_experts(), 'days', app.c_days(), 'slots', to_jsonb(app.slots()));
  elsif act = 'c_staff_list' then
    return jsonb_build_object('ok', true, 'now', now_ms, 'experts', app.c_experts(),
      'list', (select coalesce(jsonb_agg(data order by data->>'slot', data->>'expert'), '[]') from app.docs where kind = 'consults' and not deleted
               and (coalesce(p->>'day', '') = '' or data->>'day' = p->>'day') and (a->>'role' = 'admin' or data->>'expert' = a->>'no')));
  elsif act = 'c_staff_pin' then                          -- 연구비 컨설턴트 본인 비밀번호 변경
    if a->>'role' <> 'expert' then return app.err('auth'); end if;
    if coalesce(p->>'newPin', '') !~ '^\d{4,12}$' then return app.err('pin'); end if;
    update app.consultants set pin_hash = extensions.crypt(p->>'newPin', extensions.gen_salt('bf', 8)) where no = a->>'no';
    return jsonb_build_object('ok', true);
  end if;

  if act = 'c_staff_book' then                            -- 현장 상담 접수 (관리자)
    if a->>'role' <> 'admin' then return app.err('auth'); end if;
    d := app.c_day(coalesce(p->>'day', ''));
    bad := app.c_check_slot(d, p->>'slot', now_ms);
    if bad <> '' then return app.err(bad); end if;
    if app.norm_name(p->>'name') = '' or length(app.norm_phone(p->>'phone')) < 10 then return app.err('input'); end if;
    select data into mine from app.docs where kind = 'consults' and not deleted and data->>'personKey' = app.pkey(p->>'name', p->>'phone') and app.c_holds(data) limit 1;
    if mine is not null then return jsonb_build_object('ok', false, 'error', 'already', 'booking', mine); end if;
    pe := coalesce(app.c_person(app.norm_name(p->>'name'), app.norm_phone(p->>'phone')), '{}');
    return app.c_create(jsonb_build_object('day', d->>'id', 'slot', p->>'slot', 'name', p->>'name', 'phone', p->>'phone',
      'org', coalesce(nullif(p->>'org', ''), pe->>'org', ''), 'receiptNo', coalesce(pe->>'receiptNo', ''),
      'projectNo', coalesce(nullif(p->>'projectNo', ''), pe->>'projectNo', ''), 'companions', p->'companions', 'question', p->>'question',
      'source', 'onsite', 'by', '관리자'), now_ms);
  end if;

  r := app.c_staff_rec(a, coalesce(p->>'id', ''));
  if r is null then return app.err(case when app.c_get(coalesce(p->>'id', '')) is null then 'notFound' else 'auth' end); end if;

  if act = 'c_staff_image' then
    select data into img from app.consult_images where id = r->>'id';
    if img is null then return app.err('noImage'); end if;
    return jsonb_build_object('ok', true, 'data', img);
  elsif act = 'c_staff_note' then
    r := r || jsonb_build_object('note', left(coalesce(p->>'note', ''), 8000), 'noteAt', app.ms_txt(now_ms), 'noteBy', app.c_by(a));
  elsif act = 'c_staff_done' then
    if coalesce((p->>'undo')::boolean, false) then
      if r->>'status' <> 'done' then return app.err('notFound'); end if;
      r := r || jsonb_build_object('status', 'active', 'doneAt', '', 'doneAtText', '', 'doneBy', '');
    else
      if r->>'status' <> 'active' then return app.err('notFound'); end if;
      r := r || jsonb_build_object('status', 'done', 'doneAt', now_ms, 'doneAtText', app.ms_txt(now_ms), 'doneBy', app.c_by(a));
    end if;
  elsif act = 'c_staff_noshow' then
    if coalesce((p->>'undo')::boolean, false) then
      if r->>'status' <> 'noshow' then return app.err('notFound'); end if;
      if exists (select 1 from app.docs x where x.kind = 'consults' and not x.deleted and x.id <> r->>'id' and app.c_holds(x.data)
                 and x.data->>'day' = r->>'day' and x.data->>'slot' = r->>'slot' and x.data->>'expert' = r->>'expert') then return app.err('taken'); end if;
      if exists (select 1 from app.docs x where x.kind = 'consults' and not x.deleted and x.id <> r->>'id' and app.c_holds(x.data)
                 and x.data->>'personKey' = r->>'personKey') then return app.err('already'); end if;
      r := r || jsonb_build_object('status', 'active', 'noshowAt', '', 'noshowAtText', '', 'noshowBy', '');
    else
      if r->>'status' <> 'active' then return app.err('notFound'); end if;
      r := r || jsonb_build_object('status', 'noshow', 'noshowAt', now_ms, 'noshowAtText', app.ms_txt(now_ms), 'noshowBy', app.c_by(a));
    end if;
  elsif act = 'c_staff_cancel' then
    if r->>'status' <> 'active' then return app.err('notFound'); end if;
    r := r || jsonb_build_object('status', 'canceled', 'canceledAt', now_ms, 'canceledAtText', app.ms_txt(now_ms), 'cancelBy', app.c_by(a),
      'cancelReason', coalesce(nullif(p->>'reason', ''), '노쇼'));
    perform app.c_save(r);
    return jsonb_build_object('ok', true);
  elsif act = 'c_staff_move' then
    if a->>'role' <> 'admin' then return app.err('auth'); end if;
    if r->>'status' <> 'active' then return app.err('notFound'); end if;
    return app.c_move(r, coalesce(p->>'slot', ''), now_ms, '관리자');
  else
    return app.err('action');
  end if;
  perform app.c_save(r);
  return jsonb_build_object('ok', true, 'booking', r);
end $$;

-- 연구비 컨설턴트 관리 (관리자)
create or replace function app.c_admin_experts(p jsonb) returns jsonb language plpgsql as $$
declare v_no text := trim(coalesce(p->>'no', ''));
begin
  if p->>'action' = 'c_admin_expert_save' then
    if v_no !~ '^\d{1,3}$' then return app.err('no'); end if;
    if coalesce(p->>'pin', '') <> '' and p->>'pin' !~ '^\d{4,12}$' then return app.err('pin'); end if;
    insert into app.consultants (no, name, use, sort) values (v_no, coalesce(p->>'name', ''), coalesce((p->>'use')::boolean, true), v_no::int)
    on conflict (no) do update set name = coalesce(p->>'name', app.consultants.name), use = coalesce((p->>'use')::boolean, app.consultants.use);
    if coalesce(p->>'pin', '') <> '' then
      update app.consultants set pin_hash = extensions.crypt(p->>'pin', extensions.gen_salt('bf', 8)), fails = 0, locked_until = null where consultants.no = v_no;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'experts', (select coalesce(jsonb_agg(jsonb_build_object('no', c.no, 'name', c.name, 'use', c.use, 'hasPin', c.pin_hash <> '',
    'locked', c.locked_until is not null and c.locked_until > now()) order by c.sort, length(c.no), c.no), '[]') from app.consultants c));
end $$;

-- ---------------------------------------------------------------------
--  접수데스크 (pull · checkin · approval · walkin · settings · resetAll · cert)
-- ---------------------------------------------------------------------
create or replace function app.reset_at() returns bigint language sql stable as $$
  select coalesce((select value::bigint from app.config where key = 'reset_at'), 0) $$;

create or replace function app.desk_pull(p jsonb, now_ms bigint) returns jsonb language plpgsql stable as $$
declare since bigint := coalesce(nullif(p->>'since', '')::bigint, 0); o jsonb; s jsonb;
begin
  o := jsonb_build_object('ok', true, 'now', now_ms, 'attend', app.pull_kind('attend', since), 'approvals', app.pull_kind('approvals', since),
    'walkins', app.pull_kind('walkins', since), 'consults', app.pull_kind('consults', since), 'resetAt', app.reset_at());
  select data || jsonb_build_object('updatedAt', updated_at) into s from app.docs where kind = 'settings' and id = 'settings' and updated_at > since;
  if s is not null then o := o || jsonb_build_object('settings', s); end if;
  if coalesce(p->>'full', '') in ('1', 'true') then
    o := o || jsonb_build_object('consultDays', app.c_days(), 'sessions', app.r_sessions(now_ms),
      'applicants', (select coalesce(jsonb_agg(jsonb_build_object('receiptNo', receipt_no, 'name', name, 'sessionText', session_id, 'projectNo', project_no,
          'org', org, 'specOrg', agency, 'phone', phone, 'email', email, 'status', status) order by applied_at), '[]') from app.applications),
      'waitlist', (select coalesce(jsonb_agg(jsonb_build_object('receiptNo', receipt_no, 'name', name, 'sessionText', session_id, 'projectNo', project_no,
          'org', org, 'specOrg', agency, 'phone', phone, 'email', email, 'status', status, 'seq', seq::text) order by session_id, seq), '[]') from app.waitlist));
  end if;
  return o;
end $$;

create or replace function app.desk_post(p jsonb, now_ms bigint) returns jsonb language plpgsql as $$
declare act text := p->>'action'; ex jsonb; rec jsonb := p->'rec';
begin
  if coalesce(nullif(p->>'ts', '')::bigint, 0) > 0 and act not in ('settings', 'resetAll') and (p->>'ts')::bigint < app.reset_at() then
    return jsonb_build_object('ok', true, 'dropped', true);
  end if;
  if act = 'checkin' then                     -- 같은 회차·같은 사람은 먼저 들어온 1건만 인정
    ex := app.doc_get('attend', rec->>'id');
    if ex is not null and not (ex->>'deleted')::boolean and coalesce(ex->>'checkinISO', '') <> coalesce(rec->>'checkinISO', '') then
      return jsonb_build_object('ok', false, 'exists', ex);
    end if;
    perform app.doc_put('attend', rec->>'id', rec);
  elsif act = 'deleteAttend' then
    ex := app.doc_get('attend', p->>'id');
    if ex is not null then perform app.doc_put('attend', p->>'id', ex, true); end if;
  elsif act = 'approval' then                 -- 이미 처리된 건을 늦게 온 '대기' 요청이 덮어쓰지 않게
    ex := app.doc_get('approvals', rec->>'id');
    if ex is not null and rec->>'status' = 'pending' and ex->>'status' <> 'pending' then return jsonb_build_object('ok', true, 'kept', ex->>'status'); end if;
    perform app.doc_put('approvals', rec->>'id', rec);
  elsif act = 'walkin' then
    perform app.doc_put('walkins', rec->>'receiptNo', rec);
  elsif act = 'settings' then
    perform app.doc_put('settings', 'settings', p->'data');
  elsif act = 'resetAll' then
    delete from app.docs where kind in ('attend', 'approvals', 'walkins');
    insert into app.config values ('reset_at', now_ms::text) on conflict (key) do update set value = excluded.value;
    return jsonb_build_object('ok', true, 'resetAt', now_ms);
  else
    return app.err('action');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 참석자 휴대폰 확인증: 기록 번호와 그 기록에만 있는 열쇠가 맞을 때만 서명·직인
create or replace function app.cert(p jsonb) returns jsonb language sql stable as $$
  select case when length(coalesce(p->>'tk', '')) < 12 then app.err('cert') else coalesce((
    select jsonb_build_object('ok', true, 'sig', coalesce(d.data->>'sig', ''),
      'stamp', coalesce((select data->>'stamp' from app.docs where kind = 'settings' and id = 'settings'), ''))
    from app.docs d where d.kind = 'attend' and d.id = p->>'id' and not d.deleted and d.data->>'tk' = p->>'tk'), app.err('cert')) end $$;

-- ---------------------------------------------------------------------
--  웹에서 부르는 단 하나의 함수
-- ---------------------------------------------------------------------
create or replace function public.api(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, public, extensions as $$
declare act text := coalesce(p->>'action', ''); now_ms bigint := app.now_ms(); n text; ph text; x jsonb;
begin
  -- 읽기 전용
  if act = 'r_board' then
    return jsonb_build_object('ok', true, 'now', now_ms, 'cancelDaysBefore', 1, 'lockDaysBefore', 5, 'sessions', app.r_sessions(now_ms));
  elsif act = 'c_board' then return app.c_board(p->>'day', now_ms);
  elsif act = 'r_project' then return app.r_project(p->>'projectNo');
  elsif act = 'cert' then return app.cert(p);
  elsif act = 'c_me' then return app.c_me(p, now_ms);
  elsif act = 'r_my' then
    n := app.norm_name(p->>'name'); ph := app.norm_phone(p->>'phone');
    if n = '' or length(ph) < 10 then return app.err('input'); end if;
    select data into x from app.docs where kind = 'consults' and not deleted and data->>'personKey' = n || '|' || ph and data->>'status' = 'active' limit 1;
    return jsonb_build_object('ok', true, 'now', now_ms, 'list', app.r_mine(n, ph, now_ms), 'consult', app.c_public(x));
  end if;

  -- 쓰기: 도착한 순서대로 한 건씩 (선착순)
  perform pg_advisory_xact_lock(7243001);
  now_ms := app.now_ms();
  if act = 'r_apply' then return app.r_apply(p, now_ms);
  elsif act = 'r_cancel' then
    n := app.norm_name(p->>'name'); ph := app.norm_phone(p->>'phone');
    select e into x from jsonb_array_elements(app.r_mine(n, ph, now_ms)) e where e->>'receiptNo' = p->>'receiptNo' and (e->>'active')::boolean;
    if x is null then return app.err('notFound'); end if;
    if not (x->>'cancelable')::boolean then return app.err('deadline'); end if;
    perform app.r_do_cancel(x->>'receiptNo', x->>'kind', '신청자', '본인 취소', now_ms);
    return jsonb_build_object('ok', true);
  elsif act = 'c_book' then return app.c_book(p, now_ms);
  elsif act = 'c_question' then return app.c_question(p, now_ms);
  elsif act = 'c_cancel' then return app.c_cancel(p, now_ms);
  elsif act = 'c_move' then return app.err('desk');           -- 당일 시간 변경은 접수데스크에서
  elsif act = 'c_image_put' then return app.c_image_put(p, now_ms);
  elsif act = 'c_image_del' then return app.c_image_del(p);
  elsif act like 'c\_staff\_%' then return app.c_staff(p, now_ms);
  end if;

  -- 관리자 전용
  if not app.is_admin(p) then return app.err(case when act in ('pull', 'checkin', 'deleteAttend', 'approval', 'walkin', 'settings', 'resetAll') then 'key' else 'auth' end); end if;
  if act = 'pull' then return app.desk_pull(p, now_ms);
  elsif act in ('checkin', 'deleteAttend', 'approval', 'walkin', 'settings', 'resetAll') then return app.desk_post(p, now_ms);
  elsif act = 'r_admin_list' then return app.r_admin_list(now_ms);
  elsif act = 'r_admin_approve' then return app.r_admin_approve(p, now_ms);
  elsif act = 'r_admin_change' then return app.r_admin_change(p, now_ms);
  elsif act = 'r_admin_cancel' then
    x := app.r_find(coalesce(p->>'receiptNo', ''));
    if x is null or x->>'status' not in ('CONFIRMED', 'WAITING') then return app.err('notFound'); end if;
    perform app.r_do_cancel(x->>'receiptNo', x->>'kind', '관리자', coalesce(nullif(p->>'memo', ''), '관리자 취소'), now_ms);
    return jsonb_build_object('ok', true);
  elsif act = 'r_admin_import' then return app.r_admin_import(p);
  elsif act in ('c_admin_experts', 'c_admin_expert_save') then return app.c_admin_experts(p);
  elsif act in ('r_admin_session_save', 'r_admin_session_del') then return app.r_admin_session(p, now_ms);
  elsif act in ('c_admin_day_save', 'c_admin_day_del') then return app.c_admin_day(p);
  end if;
  return app.err('action');
end $$;

revoke all on function public.api(jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.api(jsonb) to anon, authenticated';
    execute 'revoke all on all functions in schema app from anon, authenticated';
    execute 'revoke all on all tables in schema app from anon, authenticated';
  end if;
end $$;
revoke all on all functions in schema app from public;

-- ---------------------------------------------------------------------
--  기본 연구비 컨설턴트 8명 (비밀번호는 관리데스크 → 1:1 맞춤 상담 → [컨설턴트 관리]에서 정함)
-- ---------------------------------------------------------------------
insert into app.consultants (no, name, sort)
select g::text, '컨설턴트 ' || g, g from generate_series(1, 8) g on conflict do nothing;

-- =====================================================================
--  [처음 한 번만] 관리자 비밀키 정하기 — 아래 줄의 따옴표 안을 바꿔서 이 줄만 실행하세요.
--  (접수데스크를 처음 열 때 이 비밀키를 입력합니다. 12자 이상, 영문·숫자 섞어서)
--
--  select app.set_admin_key('여기에_관리자_비밀키');
-- =====================================================================
