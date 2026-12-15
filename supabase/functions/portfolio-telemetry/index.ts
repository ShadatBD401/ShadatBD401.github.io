import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const AUTH_KEY = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const ADMIN_EMAILS = (Deno.env.get("ADMIN_EMAILS") || "").split(",").map(v => v.trim().toLowerCase()).filter(Boolean);
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "https://shadatbd401.github.io").split(",").map(v => v.trim()).filter(Boolean);
const GITHUB_TOKEN = Deno.env.get("GITHUB_TOKEN") || "";
const DATA_REPO = Deno.env.get("GITHUB_DATA_REPO") || "ShadatBD401/portfolio-private-data";
const DATA_BRANCH = Deno.env.get("GITHUB_BRANCH") || "main";
const auth = SUPABASE_URL && AUTH_KEY ? createClient(SUPABASE_URL, AUTH_KEY, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const buckets = new Map<string, number[]>();

const headers = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.includes(origin) ? origin : (ALLOWED_ORIGINS[0] || "null"),
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
function reply(body: Record<string, unknown>, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
const clean = (v: unknown, n: number) => typeof v === "string" ? v.trim().slice(0, n) : "";
function ipOf(req: Request) {
  return (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "").slice(0, 64);
}
function rate(key: string, max: number, ms: number) {
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter(t => now - t < ms);
  if (hits.length >= max) { buckets.set(key, hits); return false; }
  hits.push(now); buckets.set(key, hits);
  if (buckets.size > 4000) for (const [k, v] of buckets) if (!v.length || now - v[v.length - 1] > ms) buckets.delete(k);
  return true;
}
const ghHeaders = () => ({ "Accept": "application/vnd.github+json", "Authorization": `Bearer ${GITHUB_TOKEN}`, "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" });
function b64encode(s: string) {
  const bytes = new TextEncoder().encode(s); let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(s: string) {
  const bytes = Uint8Array.from(atob(s.replace(/\s/g, "")), c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
function dayPath(d: Date) {
  return `events/${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,"0")}-${String(d.getUTCDate()).padStart(2,"0")}.json`;
}
async function getDay(path: string): Promise<{sha: string, events: Record<string, unknown>[]} | null> {
  const url = `https://api.github.com/repos/${DATA_REPO}/contents/${path}?ref=${encodeURIComponent(DATA_BRANCH)}`;
  const r = await fetch(url, { headers: ghHeaders() });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub read ${r.status}`);
  const f = await r.json();
  if (!f.sha || typeof f.content !== "string") throw new Error("Unexpected GitHub content response");
  const data = JSON.parse(b64decode(f.content));
  if (!Array.isArray(data)) throw new Error("Daily data file is not an array");
  return { sha: f.sha, events: data };
}
async function storeEvent(event: Record<string, unknown>) {
  const path = dayPath(new Date(String(event.created_at)));
  for (let n = 0; n < 4; n++) {
    const old = await getDay(path);
    const events = old?.events || [];
    if (events.length >= 5000) throw new Error("Daily event limit reached");
    events.push(event);
    const content = JSON.stringify(events, null, 2) + "\n";
    if (new TextEncoder().encode(content).length > 850000) throw new Error("Daily file size limit reached");
    const r = await fetch(`https://api.github.com/repos/${DATA_REPO}/contents/${path}`, {
      method: "PUT", headers: ghHeaders(),
      body: JSON.stringify({ message: `Record portfolio telemetry ${path.slice(7,17)}`, content: b64encode(content), branch: DATA_BRANCH, ...(old?.sha ? { sha: old.sha } : {}) })
    });
    if (r.ok) return;
    if (r.status !== 409 && r.status !== 422) throw new Error(`GitHub write ${r.status}`);
  }
  throw new Error("Concurrent write conflict; retry later");
}
async function adminUser(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || !auth) return null;
  const { data: { user }, error } = await auth.auth.getUser(token);
  return !error && user?.email && ADMIN_EMAILS.includes(user.email.toLowerCase()) ? user : null;
}
async function listEvents() {
  const result: Record<string, unknown>[] = [];
  const now = new Date();
  for (let i = 0; i < 30; i++) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const data = await getDay(dayPath(day));
    if (data) result.push(...data.events);
  }
  return result.sort((a,b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0,3000);
}

Deno.serve(async req => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return reply({ error: "Origin not allowed" }, 403, origin);
  if (!SUPABASE_URL || !AUTH_KEY || !GITHUB_TOKEN) return reply({ error: "Telemetry backend is not configured" }, 503, origin);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Invalid JSON" }, 400, origin); }
  const action = clean(body.action, 32);

  if (action === "admin_list") {
    if (!await adminUser(req)) return reply({ error: "Not authorized" }, 403, origin);
    try { return reply({ events: await listEvents() }, 200, origin); }
    catch (e) { console.error("[telemetry] GitHub read failed", e); return reply({ error: "Could not load private analytics" }, 502, origin); }
  }
  if (action !== "visit" && action !== "login_attempt") return reply({ error: "Unsupported action" }, 400, origin);

  const ip = ipOf(req);
  const key = `${action}:${ip || "unknown"}`;
  if (action === "login_attempt" && !rate(key, 30, 900000)) return reply({ error: "Too many login audit events" }, 429, origin);
  if (action === "visit" && !rate(key, 120, 60000)) return reply({ error: "Visit event limit reached" }, 429, origin);

  const email = action === "login_attempt" ? clean(body.email, 320).toLowerCase() : null;
  if (action === "login_attempt" && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return reply({ error: "Valid email required" }, 400, origin);
  if (action === "login_attempt" && body.succeeded === true) {
    const user = await adminUser(req);
    if (!user?.email || user.email.toLowerCase() !== email) return reply({ error: "Successful login could not be verified" }, 403, origin);
  }

  const row = {
    id: crypto.randomUUID(), created_at: new Date().toISOString(), event_type: action,
    visitor_id: action === "visit" ? clean(body.visitor_id, 80) || null : null,
    email, succeeded: action === "login_attempt" ? body.succeeded === true : null,
    ip_address: ip || null,
    country_code: clean(req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country"), 2).toUpperCase() || null,
    region: clean(req.headers.get("cf-region") || req.headers.get("x-vercel-ip-country-region"), 100) || null,
    city: clean(req.headers.get("cf-ipcity") || req.headers.get("x-vercel-ip-city"), 100) || null,
    page_path: clean(body.page_path, 500) || null, referrer: clean(body.referrer, 1000) || null,
    user_agent: clean(req.headers.get("user-agent"), 500) || null,
    browser: clean(body.browser, 40) || null, os: clean(body.os, 40) || null,
    device_type: clean(body.device_type, 24) || null
  };
  try { await storeEvent(row); return reply({ ok: true }, 202, origin); }
  catch (e) { console.error("[telemetry] GitHub write failed", e); return reply({ error: "Could not store event" }, 502, origin); }
});
