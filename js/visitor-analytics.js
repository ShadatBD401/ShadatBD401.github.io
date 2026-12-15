/* Admin-only rendering for portfolio telemetry. */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
        '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[ch]));
    const formatTime = value => {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
    };
    const regionNames = typeof Intl.DisplayNames === 'function'
        ? new Intl.DisplayNames([navigator.language || 'en'], { type: 'region' }) : null;
    const countryName = code => {
        if (!code) return 'Unknown';
        try { return regionNames?.of(code) || code; } catch (_) { return code; }
    };
    const locationOf = row => [row.city, row.region, countryName(row.country_code)].filter(Boolean).join(', ') || 'Unknown';
    const clientOf = row => [row.browser, row.os, row.device_type].filter(Boolean).join(' · ') || 'Unknown';

    async function requestAnalytics() {
        const client = await window.initSupabase();
        const { data: { session } } = await client.auth.getSession();
        if (!session?.access_token) throw new Error('Your admin session has expired. Sign in again.');
        const response = await fetch(window.SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/portfolio-telemetry', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'apikey': window.SUPABASE_PUBLISHABLE_KEY,
                'Authorization': 'Bearer ' + session.access_token
            },
            body: JSON.stringify({ action: 'admin_list' })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Could not load analytics.');
        return Array.isArray(result.events) ? result.events : [];
    }

    function renderDaily(events) {
        const node = $('vaDailyChart');
        if (!node) return;
        const days = [];
        const today = new Date();
        for (let i = 13; i >= 0; i--) {
            const d = new Date(today);
            d.setHours(0,0,0,0);
            d.setDate(d.getDate() - i);
            const key = d.toLocaleDateString('en-CA');
            days.push({ key, label: d.toLocaleDateString(undefined,{month:'short',day:'numeric'}), count:0 });
        }
        const byDay = new Map(days.map(d => [d.key,d]));
        events.filter(e => e.event_type === 'visit').forEach(e => {
            const key = new Date(e.created_at).toLocaleDateString('en-CA');
            if (byDay.has(key)) byDay.get(key).count++;
        });
        const max = Math.max(1,...days.map(d=>d.count));
        node.innerHTML = days.map(d => `
            <div class="va-bar-item" title="${esc(d.label)}: ${d.count} views">
                <span class="va-bar-value">${d.count || ''}</span>
                <span class="va-bar" style="height:${Math.max(2,(d.count/max)*125)}px"></span>
                <span class="va-bar-label">${esc(d.label)}</span>
            </div>`).join('');
    }

    function renderCountries(events) {
        const node = $('vaCountryList');
        if (!node) return;
        const counts = new Map();
        events.filter(e => e.event_type === 'visit').forEach(e => {
            const name = countryName(e.country_code);
            counts.set(name,(counts.get(name)||0)+1);
        });
        const entries = [...counts.entries()].sort((a,b)=>b[1]-a[1]).slice(0,8);
        const max = Math.max(1,...entries.map(e=>e[1]));
        node.innerHTML = entries.length ? entries.map(([name,count]) => `
            <div class="va-list-row"><span>${esc(name)}</span><strong>${count}</strong>
                <div class="va-list-track"><span style="width:${(count/max)*100}%"></span></div>
            </div>`).join('') : '<p class="va-empty">No country metadata available yet.</p>';
    }

    function renderTables(events) {
        const logins = events.filter(e => e.event_type === 'login_attempt').slice(0,30);
        const visits = events.filter(e => e.event_type === 'visit').slice(0,30);
        $('vaLoginRows').innerHTML = logins.length ? logins.map(e => `
            <tr><td>${esc(formatTime(e.created_at))}</td><td>${esc(e.email || '—')}</td>
            <td><span class="va-status-pill ${e.succeeded ? 'success' : 'failed'}">${e.succeeded ? 'Success' : 'Failed'}</span></td>
            <td>${esc(e.ip_address || 'Unavailable')}</td><td>${esc(locationOf(e))}</td><td>${esc(clientOf(e))}</td></tr>`).join('') :
            '<tr><td colspan="6" class="va-empty">No login attempts recorded yet.</td></tr>';
        $('vaVisitorRows').innerHTML = visits.length ? visits.map(e => `
            <tr><td>${esc(formatTime(e.created_at))}</td><td>${esc(e.ip_address || 'Unavailable')}</td>
            <td>${esc(countryName(e.country_code))}</td><td>${esc(e.page_path || '—')}</td>
            <td>${esc(e.referrer || 'Direct')}</td><td>${esc(clientOf(e))}</td></tr>`).join('') :
            '<tr><td colspan="6" class="va-empty">No visitors recorded yet.</td></tr>';
    }

    async function loadVisitorAnalytics() {
        const status = $('vaStatus');
        if (status) { status.textContent = 'Loading analytics…'; status.classList.remove('is-error'); }
        try {
            const events = await requestAnalytics();
            const visits = events.filter(e => e.event_type === 'visit');
            const logins = events.filter(e => e.event_type === 'login_attempt');
            const todayKey = new Date().toLocaleDateString('en-CA');
            const uniqueToday = new Set(visits.filter(e => new Date(e.created_at).toLocaleDateString('en-CA') === todayKey).map(e => e.visitor_id || e.id));
            const countries = new Set(visits.map(e=>e.country_code).filter(Boolean));
            $('vaToday').textContent = uniqueToday.size.toLocaleString();
            $('vaViews').textContent = visits.length.toLocaleString();
            $('vaFailed').textContent = logins.filter(e=>e.succeeded === false).length.toLocaleString();
            $('vaCountries').textContent = countries.size.toLocaleString();
            renderDaily(events);
            renderCountries(events);
            renderTables(events);
            if (status) status.textContent = 'Analytics updated · ' + events.length + ' events returned (last 30 days).';
        } catch (error) {
            if (status) { status.textContent = error.message; status.classList.add('is-error'); }
            console.error('[visitor-analytics]',error);
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        $('vaRefreshBtn')?.addEventListener('click', loadVisitorAnalytics);
    });
    window.loadVisitorAnalytics = loadVisitorAnalytics;
})();
