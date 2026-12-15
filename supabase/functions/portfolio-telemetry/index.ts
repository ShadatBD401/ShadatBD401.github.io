import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const ADMIN_EMAILS = (Deno.env.get("ADMIN_EMAILS") || "")
  .split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "https://shadatbd401.github.io")
  .split(",").map((origin) => origin.trim()).filter(Boolean);
const GITHUB_TOKEN = Deno.env.get("GITHUB_TOKEN") || "";
const GITHUB_DATA_REPO = Deno.env.get("GITHUB_DATA_REPO") || "ShadatBD401/portfolio-private-data";
const GITHUB_BRANCH = Deno.env.get("GITHUB_BRANCH") || "main";
const MAX_DAILY_EVENTS = 5000;
const MAX_DAILY_FILE_BYTES = 850_000;

const authClient = SUPABASE_URL && SUPABASE_ANON_KEY
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

// Best-effort per-isolate abuse throttling. This is not a substitute for an edge/WAF rate limit.
const buckets = new Map<string, number[]>();

function corsHeaders(origin: string | null) {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : (ALLOWED_ORIGINS[0] || "null");
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function json(body: Record<string, unknown>, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function getIp(req: Request) {
  const candidate = req.headers.get("cf-connecting-ip")
    || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || req.headers.get("x-real-ip") || "";
  return candidate.slice(0, 64);
}
function allowRate(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const recent = (buckets.get(key) || []).filter((stamp) => now - stamp < windowMs);
  if (recent.length >= limit) { buckets.set(key, recent); return false; }
  recent.push(now);
  buckets.set(key, recent);
  if (buckets.size > 5000) {
    for (const [k, stamps] of buckets) {
      if (!stamps.length || now - stamps[stamps.length - 1] > windowMs) buckets.delete(k);
    }
  }
  return true;
}
function encodeBase64(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}
function decodeBase64(value: string) {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
function githubHeaders() {
  return {
    "Accept": "application/vnd.github+json",
    "Authorization": `Bearer ${GITHUB_TOKEN}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
}
function dailyPath(date: Date) {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  return `events/${yyyy}-${mm}-${dd}.json`;
}
async function readDailyFile(path: string): Promise<{ sha: string; events: Record<string, unknown>[] } | null> {
  const url = `https://api.github.com/repos/${GITHUB_DATA_REPO}/contents/${path}?ref=${encodeURIComponent(GITHUB_BRANCH)}`;
  const response = await fetch(url, { headers: githubHeaders() });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub read failed (${response.status})`);
  const file = await response.json();
  if (file.type !== "file" || typeof file.content !== "string" || !file.sha) {
    throw new Error("Unexpected GitHub file response");
  }
  const parsed = JSON.parse(decodeBase64(file.content));
  if (!Array.isArray(parsed)) throw new Error("Daily analytics file is not a JSON array");
  return { sha: file.sha, events: parsed };
}
async function appendEvent(event: Record<string, unknown>) {
  if (!GITHUB_TOKEN) throw new Error("GitHub storage is not configured");
  const path = dailyPath(new Date(String(event.created_at)));
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await readDailyFile(path);
    const events = existing?.events || [];
    if (events.length >= MAX_DAILY_EVENTS) throw new Error("Daily event limit reached");
    events.push(event);
    const content = JSON.stringify(events, null, 2) + "\n";
    if (new TextEncoder().encode(content).length > MAX_DAILY_FILE_BYTES) {
      throw new Error("Daily analytics file size limit reached");
    }
    const url = `https://api.github.com/repos/${GITHUB_DATA_REPO}/contents/${path}`;
    const response = await fetch(url, {
      method: "PUT",
      headers: githubHeaders(),
      body: JSON.stringify({
        message: `Record portfolio telemetry for ${path.slice(7, 17)}`,
        content: encodeBase64(content),
        branch: GITHUB_BRANCH,
        ...(existing?.sha ? { sha: existing.sha } : {}),
      }),
    });
    if (response.ok) return;
    if (response.status !== 409 && response.status !== 422) {
      const detail = await response.text();
      console.error("[portfolio-telemetry] GitHub write failed:", response.status, detail.slice(0, 300));
      throw new Error(`GitHub write failed (${response.status})`);
    }
  }
  throw new Error("Could not append event after concurrent update retries");
}
async function readRecentEvents(days: number) {
  const all: Record<string, unknown>[] = [];
  const today = new Date();
  for (let offset = 0; offset < days; offset++) {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset));
    const stored = await readDailyFile(dailyPath(day));
    if (stored) all.push(...stored.events);
  }
  return all.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 3000);
}
async function authenticatedAdmin(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || !authClient) return null;
  const { data: { user }, error } = await authClient.auth.getUser(token);
  if (error || !user?.email || !ADMIN_EMAILS.includes(user.email.toLowerCase())) return null;
  return user;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return json({ error: "Origin not allowed" }, 403, origin);

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !GITHUB_TOKEN) {
    return json({ error: "Telemetry backend is not fully configured" }, 503, origin);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
  const action = clean(body.action, 32);

  if (action === "admin_list") {
    if (!await authenticatedAdmin(req)) return json({ error: "Not authorized to view analytics" }, 403, origin);
    try {
      const events = await readRecentEvents(30);
      return json({ events }, 200, origin);
    } catch (error) {
      console.error("[portfolio-telemetry] GitHub read error:", error);
      return json({ error: "Could not load analytics from private GitHub storage" }, 502, origin);
    }
  }

  if (action !== "visit" && action !== "login_attempt") {
    return json({ error: "Unsupported action" }, 400, origin);
  }
  const ip = getIp(req);
  const rateKey = `${action}:${ip || "unknown"}`;
  if (action === "login_attempt" && !allowRate(rateKey, 30, 15 * 60 * 1000)) {
    return json({ error: "Too many login audit events. Try again later." }, 429, origin);
  }
  if (action === "visit" && !allowRate(rateKey, 120, 60 * 1000)) {
    return json({ error: "Visit event limit reached" }, 429, origin);
  }

  const email = action === "login_attempt" ? clean(body.email, 320).toLowerCase() : null;
  if (action === "login_attempt" && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return json({ error: "A valid email is required" }, 400, origin);
  }
  if (action === "login_attempt" && body.succeeded === true) {
    const user = await authenticatedAdmin(req);
    if (!user?.email || user.email.toLowerCase() !== email) {
      return json({ error: "Successful login audit could not be verified" }, 403, origin);
    }
  }

  const country = clean(req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country"), 2).toUpperCase();
  const region = clean(req.headers.get("cf-region") || req.headers.get("x-vercel-ip-country-region"), 100);
  const city = clean(req.headers.get("cf-ipcity") || req.headers.get("x-vercel-ip-city"), 100);
  const row = {
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    event_type: action,
    visitor_id: action === "visit" ? clean(body.visitor_id, 80) || null : null,
    email,
    succeeded: action === "login_attempt" ? body.succeeded === true : null,
    ip_address: ip || null,
    country_code: country || null,
    region: region || null,
    city: city || null,
    page_path: clean(body.page_path, 500) || null,
    referrer: clean(body.referrer, 1000) || null,
    user_agent: clean(req.headers.get("user-agent"), 500) || null,
    browser: clean(body.browser, 40) || null,
    os: clean(body.os, 40) || null,
    device_type: clean(body.device_type, 24) || null,
  };

  try {
    await appendEvent(row);
    return json({ ok: true }, 202, origin);
  } catch (error) {
    console.error("[portfolio-telemetry] Store error:", error);
    return json({ error: "Could not store telemetry event" }, 502, origin);
  }
});
