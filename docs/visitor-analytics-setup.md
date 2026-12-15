# Visitor analytics and admin security audit

This feature adds a separate **Visitor Analytics** page to `admin.html`.

## What it records

- Page visits: a random first-party visitor ID, page path, referrer, timestamp, IP address, and browser/device metadata.
- Approximate location: country/region/city only when the hosting edge supplies those headers. These fields may be unavailable.
- Admin login attempts: attempted email, timestamp, IP and browser/device metadata, plus success/failure.
- The telemetry endpoint rate-limits login-audit submissions to 30 per IP per 15 minutes; this does not block or change Supabase authentication itself.
- The submitted password is **never** sent to the telemetry endpoint or stored. Passwords, cookies, camera images, and form contents are not collected.

The public site's footer contains a short notice describing this telemetry. Review local privacy requirements before enabling it and publish a fuller privacy policy describing purpose, retention, contact and user rights.

## Deployment prerequisites

The repository is a static GitHub Pages site. The browser code alone cannot safely write private analytics data or determine a trustworthy client IP. Deploy the Supabase Edge Function and migration below before expecting data in the dashboard.

### 1. Apply the database migration

In the Supabase SQL Editor for project `feimrdohogrraspqpzmk`, run:

`supabase/migrations/202612150001_portfolio_telemetry.sql`

The table has RLS enabled and denies direct access to anonymous and authenticated browser roles. Only the Edge Function's service-role client can write or read it.

### 2. Configure Edge Function secrets

Set these secrets in Supabase (Dashboard → Edge Functions → Secrets, or with the Supabase CLI):

- `SUPABASE_URL`: the project's URL.
- `SUPABASE_SERVICE_ROLE_KEY`: the project's service-role key. **Never put this value in GitHub or browser JavaScript.**
- `ADMIN_EMAILS`: comma-separated email addresses permitted to read analytics; include the email used by the portfolio administrator.
- `ALLOWED_ORIGINS`: `https://shadatbd401.github.io` (add a local development origin only while testing).

### 3. Deploy the function

From the repository root with the Supabase CLI authenticated and linked to the project:

```bash
supabase functions deploy portfolio-telemetry --no-verify-jwt
```

The repository config also sets `verify_jwt = false` because visitor and failed-login events are intentionally unauthenticated. The function separately verifies a real Supabase access token and the `ADMIN_EMAILS` allowlist for every analytics read.

### 4. Verify

1. Visit the public portfolio in a new browser session.
2. Sign in to `admin.html`.
3. Open **Visitor Analytics** in the sidebar and press Refresh.
4. Test one failed admin login with a test address, then one successful login.
5. Confirm that only the email and outcome are stored; no password column exists.
6. Confirm country/location fields are populated only if the edge request provides geolocation headers.

## Retention

The dashboard displays the most recent 30 days (up to 3,000 events). The Edge Function opportunistically deletes records older than 90 days whenever a new event is recorded. If the site receives no new events, old rows remain until the next event. For strict scheduled deletion even during inactivity, configure a Supabase Cron job to run this SQL daily:

```sql
delete from public.portfolio_telemetry
where created_at < now() - interval '90 days';
```

Do not store camera captures or upload visitor images. If identity verification is ever needed for a legitimate workflow, use a separate, clearly explained, explicit opt-in process and a documented retention schedule.
