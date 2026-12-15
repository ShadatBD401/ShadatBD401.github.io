# Visitor analytics and admin security audit

The public portfolio sends telemetry to a Supabase Edge Function. The function verifies administrator sessions with Supabase Auth and writes records to the **private** GitHub repository `ShadatBD401/portfolio-private-data`. The browser never receives the GitHub token.

## Storage responsibilities

- Public portfolio: visitor tracking and admin dashboard UI.
- Supabase: administrator authentication and server-side secret configuration only. This implementation does not write telemetry rows to a Supabase database table.
- Private GitHub repository: daily JSON event files at `events/YYYY-MM-DD.json`.
- Google Drive: not used by this feature.

## Recorded data

Visits may include a random first-party visitor ID, page path, referrer, timestamp, IP address when provided by the hosting edge, approximate country/region/city when provided by edge headers, browser, OS and device type. Admin login audit records include the submitted email, timestamp, IP/device metadata and success/failure.

Passwords, cookies, camera images and form contents are never collected. IP addresses and email addresses are personal data; publish a privacy notice explaining purpose, access and retention. Location fields are approximate and may be unavailable.

## Configure the private repository and Supabase secrets

Keep https://github.com/ShadatBD401/portfolio-private-data **Private**. Do not enable GitHub Pages for it.

Create a fine-grained GitHub token restricted to this one repository, with **Contents: Read and write** permission. Store it only as the Supabase Edge Function secret `GITHUB_TOKEN`. Never put it in browser JavaScript, Git history, or chat.

Required Edge Function secrets:

- `SUPABASE_URL`: Supabase project URL.
- `SUPABASE_ANON_KEY`: Supabase anon key, or use `SUPABASE_PUBLISHABLE_KEY` for projects using the newer publishable key.
- `ADMIN_EMAILS`: comma-separated admin email allowlist.
- `ALLOWED_ORIGINS`: `https://shadatbd401.github.io`.
- `GITHUB_TOKEN`: fine-grained token restricted to `portfolio-private-data`.
- `GITHUB_DATA_REPO`: `ShadatBD401/portfolio-private-data`.
- `GITHUB_BRANCH`: `main` (optional).

The telemetry function does not need `SUPABASE_SERVICE_ROLE_KEY` or a Supabase telemetry table.

### Deploy

From the repository root, linked to the correct Supabase project:

```bash
supabase secrets set SUPABASE_URL=https://YOUR_PROJECT.supabase.co
supabase secrets set SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
supabase secrets set ADMIN_EMAILS=admin@example.com
supabase secrets set ALLOWED_ORIGINS=https://shadatbd401.github.io
supabase secrets set GITHUB_TOKEN=YOUR_FINE_GRAINED_TOKEN
supabase secrets set GITHUB_DATA_REPO=ShadatBD401/portfolio-private-data
supabase functions deploy portfolio-telemetry --no-verify-jwt
```

Replace placeholders locally. Never commit token-containing files or command history.

The function disables gateway JWT enforcement because public visits and failed-login events are unauthenticated. It independently verifies a real Supabase Auth access token and the admin email allowlist before returning analytics or accepting a claimed successful login.

## Data layout and limits

```text
portfolio-private-data/
└── events/
    ├── 2026-12-15.json
    └── ...
```

Each UTC daily file is a JSON array. Files are updated using GitHub's Contents API with SHA-conflict retries. Each daily file is capped at 5,000 events and approximately 850 KB. The dashboard reads the last 30 UTC days and returns at most 3,000 events.

## Retention limitation — important

GitHub commits are versioned. Deleting a daily file from the current branch does **not** erase earlier copies from Git history, forks, caches or backups. This implementation therefore does not claim guaranteed 30- or 90-day permanent erasure. If guaranteed expiration of raw IP/email data is mandatory, GitHub should not be the only store for those raw records; use a datastore with enforceable TTL/deletion or keep only non-identifying aggregates in GitHub.

The in-function abuse throttle is best-effort and per Edge Function runtime instance. Add provider-level rate limiting/WAF rules for stronger protection.

## Verify after deployment

1. Confirm the data repository is private and the token is restricted to it.
2. Set secrets and deploy the Edge Function.
3. Visit the portfolio and confirm a daily JSON file appears in the private repository.
4. Test a failed login and confirm only the email and outcome are recorded, never the password.
5. Sign in with the allowlisted admin account and confirm success is accepted only with a valid Supabase session.
6. Open **Visitor Analytics** and refresh.
7. Confirm the GitHub token is absent from browser devtools and the public repository.

No camera access or Google Drive photo upload is implemented. Any future camera feature must be separately disclosed and require explicit consent.
