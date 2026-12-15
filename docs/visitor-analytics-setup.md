# Visitor analytics and admin security audit

The portfolio sends telemetry to a Supabase Edge Function. The function verifies administrator sessions with Supabase Auth and stores event records in the **private** GitHub repository `ShadatBD401/portfolio-private-data`. The browser never receives the GitHub token.

## Storage design

- Public portfolio: visitor tracking and the admin dashboard UI.
- Supabase: administrator authentication and server-side secret configuration only. This implementation does not write telemetry rows to a Supabase database table.
- Private GitHub repository: daily JSON event files at `events/YYYY-MM-DD.json`.
- Google Drive: not used by this telemetry feature.

## Recorded information

- Visits: random first-party visitor ID, page path, referrer, timestamp, IP address when provided by the hosting edge, approximate country/region/city when provided by edge headers, browser, OS and device type.
- Admin login attempts: submitted email address, timestamp, IP/device metadata and success/failure.
- Passwords, cookies, camera images and form contents are never collected.

The country/region/city fields are approximate and may be unavailable depending on the hosting/network path. IP addresses and email addresses are personal data. Publish a privacy notice that explains the purpose, access, retention and contact process, and review applicable local privacy requirements.

## GitHub repository setup

Create or use the private repository:

`https://github.com/ShadatBD401/portfolio-private-data`

Keep its visibility **Private**. Do not enable GitHub Pages for this repository. Do not commit access tokens, encryption keys, credentials or exported raw logs to the public portfolio repository.

The Edge Function expects these Supabase Edge Function secrets:

- `SUPABASE_URL`: Supabase project URL.
- `SUPABASE_ANON_KEY`: Supabase anon key (or `SUPABASE_PUBLISHABLE_KEY` if the project uses the newer publishable key). This is used only to verify a supplied Supabase Auth access token.
- `ADMIN_EMAILS`: comma-separated administrator email allowlist.
- `ALLOWED_ORIGINS`: `https://shadatbd401.github.io` (add a development origin only while testing).
- `GITHUB_TOKEN`: a fine-grained GitHub token with **Contents: Read and write** permission restricted to `ShadatBD401/portfolio-private-data`. Do not paste this token into chat, source files, or the public repository.
- `GITHUB_DATA_REPO`: `ShadatBD401/portfolio-private-data`.
- `GITHUB_BRANCH`: `main` (optional; defaults to `main`).

Do not configure or expose `SUPABASE_SERVICE_ROLE_KEY` for this telemetry function; it is not required by this implementation.

### Configure the GitHub token

1. In GitHub, open Settings → Developer settings → Personal access tokens → Fine-grained tokens.
2. Create a token with repository access limited to `portfolio-private-data`.
3. Grant **Contents: Read and write**. No organization-wide or public-repository access is needed.
4. Add the token as the Supabase Edge Function secret named `GITHUB_TOKEN`.

### Deploy

From the repository root, with the Supabase CLI linked to the correct project:

```bash
supabase secrets set SUPABASE_URL=https://YOUR_PROJECT.supabase.co
supabase secrets set SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
supabase secrets set ADMIN_EMAILS=admin@example.com
supabase secrets set ALLOWED_ORIGINS=https://shadatbd401.github.io
supabase secrets set GITHUB_TOKEN=YOUR_FINE_GRAINED_TOKEN
supabase secrets set GITHUB_DATA_REPO=ShadatBD401/portfolio-private-data
supabase functions deploy portfolio-telemetry --no-verify-jwt
```

Replace the example values locally. Never commit the command history or token-containing files to Git.

The function config sets `verify_jwt = false` because public visits and failed-login audit events are intentionally unauthenticated. It separately verifies the real Supabase access token and administrator allowlist before returning analytics or accepting a claimed successful login.

## Data layout

The function creates one JSON array per UTC day:

```text
portfolio-private-data/
└── events/
    ├── 2026-12-15.json
    └── ...
```

Each event receives a random ID and timestamp. Daily files are updated through GitHub's Contents API with SHA-conflict retries. A daily file is capped at 5,000 events and approximately 850 KB to avoid unbounded file growth. The dashboard reads up to 30 daily files and displays at most 3,000 recent events.

## Important GitHub retention limitation

A GitHub commit is versioned. Deleting an old daily JSON file from the current branch does **not** erase earlier copies from Git history, forks, caches or backups. Therefore this design does not claim that deleting a file provides permanent 30- or 90-day erasure. If guaranteed expiration of raw IP/email data is a strict requirement, GitHub should not be the sole store for those raw records; use a datastore with enforceable TTL/deletion or store only non-identifying aggregates in GitHub. Keep the private repository access tightly restricted.

The in-function abuse throttle is best-effort and per Edge Function runtime instance; configure provider-level rate limiting/WAF rules for stronger protection.

## Verification checklist

1. Confirm the private data repository is private and the fine-grained token is restricted to it.
2. Deploy the Edge Function and set the secrets above.
3. Visit the public portfolio; confirm a daily JSON file appears in the private repository.
4. Attempt an admin login with a test email; confirm a failed attempt is logged without a password.
5. Sign in with the allowlisted admin account; confirm successful login is accepted only with a valid Supabase session.
6. Open **Visitor Analytics** and refresh; confirm recent events load.
7. Confirm the GitHub token is absent from browser devtools, JavaScript bundles and the public repository.

No camera access or Google Drive photo upload is part of this feature. Any future camera workflow must be separately disclosed and require an explicit user action and consent.
