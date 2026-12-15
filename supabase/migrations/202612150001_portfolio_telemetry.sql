-- Portfolio visitor analytics and admin login audit events.
-- No passwords, cookies, camera images, or form contents are stored.
create table if not exists public.portfolio_telemetry (
    id uuid primary key default gen_random_uuid(),
    created_at timestamptz not null default now(),
    event_type text not null check (event_type in ('visit', 'login_attempt')),
    visitor_id text,
    email text,
    succeeded boolean,
    ip_address text,
    country_code text,
    region text,
    city text,
    page_path text,
    referrer text,
    user_agent text,
    browser text,
    os text,
    device_type text
);

create index if not exists portfolio_telemetry_created_at_idx
    on public.portfolio_telemetry (created_at desc);
create index if not exists portfolio_telemetry_event_created_idx
    on public.portfolio_telemetry (event_type, created_at desc);
create index if not exists portfolio_telemetry_email_idx
    on public.portfolio_telemetry (email, created_at desc)
    where email is not null;

alter table public.portfolio_telemetry enable row level security;
revoke all on table public.portfolio_telemetry from anon, authenticated;
grant all on table public.portfolio_telemetry to service_role;
