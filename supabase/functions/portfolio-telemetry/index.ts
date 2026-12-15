import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAILS = (Deno.env.get("ADMIN_EMAILS") || "")
  .split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "https://shadatbd401.github.io")
  .split(",").map((origin) => origin.trim()).filter(Boolean);

const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function corsHeaders(origin: string | null) {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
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
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const candidate = req.headers.get("cf-connecting-ip") || forwarded || req.headers.get("x-real-ip") || "";
  return candidate.slice(0, 64);
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return json({ error: "Origin not allowed" }, 403, origin);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
  const action = clean(body.action, 32);

  if (action === "admin_list") {
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Authentication required" }, 401, origin);
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user?.email || !ADMIN_EMAILS.includes(user.email.toLowerCase())) {
      return json({ error: "Not authorized to view analytics" }, 403, origin);
    }
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await db.from("portfolio_telemetry")
      .select("id,created_at,event_type,visitor_id,email,succeeded,ip_address,country_code,region,city,page_path,referrer,browser,os,device_type")
      .gte("created_at", since).order("created_at", { ascending: false }).limit(3000);
    if (error) return json({ error: "Could not query analytics" }, 500, origin);
    return json({ events: data || [] }, 200, origin);
  }

  if (action !== "visit" && action !== "login_attempt") {
    return json({ error: "Unsupported action" }, 400, origin);
  }

  const email = action === "login_attempt" ? clean(body.email, 320).toLowerCase() : null;
  if (action === "login_attempt" && (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return json({ error: "A valid email is required" }, 400, origin);
  }

  // A claimed successful login must be backed by the actual Supabase session.
  if (action === "login_attempt" && body.succeeded === true) {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Authenticated session required for successful login audit" }, 401, origin);
    const { data: { user }, error } = await db.auth.getUser(token);
    if (error || !user?.email || user.email.toLowerCase() !== email ||
        !ADMIN_EMAILS.includes(user.email.toLowerCase())) {
      return json({ error: "Successful login audit could not be verified" }, 403, origin);
    }
  }

  const ip = getIp(req);
  if (action === "login_attempt" && ip) {
    const windowStart = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { count, error: rateError } = await db.from("portfolio_telemetry")
      .select("id", { count: "exact", head: true })
      .eq("event_type", "login_attempt").eq("ip_address", ip).gte("created_at", windowStart);
    if (rateError) {
      console.warn("[portfolio-telemetry] Rate-limit lookup failed:", rateError.message);
    } else if ((count || 0) >= 30) {
      return json({ error: "Too many login audit events from this network. Try again later." }, 429, origin);
    }
  }

  const country = clean(req.headers.get("cf-ipcountry") || req.headers.get("x-vercel-ip-country"), 2).toUpperCase();
  const region = clean(req.headers.get("cf-region") || req.headers.get("x-vercel-ip-country-region"), 100);
  const city = clean(req.headers.get("cf-ipcity") || req.headers.get("x-vercel-ip-city"), 100);
  const userAgent = clean(req.headers.get("user-agent"), 500);

  const row = {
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
    user_agent: userAgent || null,
    browser: clean(body.browser, 40) || null,
    os: clean(body.os, 40) || null,
    device_type: clean(body.device_type, 24) || null,
  };

  const { error } = await db.from("portfolio_telemetry").insert(row);
  if (error) {
    console.error("[portfolio-telemetry] Insert failed:", error.message);
    return json({ error: "Could not record event" }, 500, origin);
  }

  // Opportunistic retention enforcement: keep at most 90 days when new events arrive.
  const retentionCutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const { error: cleanupError } = await db.from("portfolio_telemetry")
    .delete().lt("created_at", retentionCutoff);
  if (cleanupError) console.warn("[portfolio-telemetry] Retention cleanup failed:", cleanupError.message);

  return json({ ok: true }, 202, origin);
});
