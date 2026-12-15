/* Privacy-conscious visitor and admin-auth telemetry.
   Sends metadata only. Passwords, form contents, cookies and camera data are never collected. */
(function () {
    'use strict';

    const endpoint = () => {
        if (!window.SUPABASE_URL || !window.SUPABASE_PUBLISHABLE_KEY) return null;
        return window.SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/portfolio-telemetry';
    };

    const visitorId = () => {
        const key = 'sh_portfolio_visitor_id';
        try {
            let id = localStorage.getItem(key);
            if (!id) {
                id = (window.crypto && crypto.randomUUID)
                    ? crypto.randomUUID()
                    : 'v-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
                localStorage.setItem(key, id);
            }
            return id;
        } catch (_) {
            return 'session-' + Date.now().toString(36);
        }
    };

    function browserInfo(ua) {
        const value = ua || navigator.userAgent || '';
        let browser = 'Unknown';
        if (/Edg\//.test(value)) browser = 'Edge';
        else if (/OPR\//.test(value)) browser = 'Opera';
        else if (/Firefox\//.test(value)) browser = 'Firefox';
        else if (/Chrome\//.test(value) && !/Chromium/.test(value)) browser = 'Chrome';
        else if (/Safari\//.test(value) && !/Chrome\//.test(value)) browser = 'Safari';

        let os = 'Unknown';
        if (/Windows NT/.test(value)) os = 'Windows';
        else if (/Android/.test(value)) os = 'Android';
        else if (/iPhone|iPad|iPod/.test(value)) os = 'iOS';
        else if (/Mac OS X/.test(value)) os = 'macOS';
        else if (/Linux/.test(value)) os = 'Linux';

        const deviceType = /iPad|Tablet/i.test(value) ? 'Tablet'
            : /Mobi|Android|iPhone/i.test(value) ? 'Mobile' : 'Desktop';
        return { browser, os, device_type: deviceType };
    }

    async function send(payload, accessToken) {
        const url = endpoint();
        if (!url) return;
        const headers = {
            'Content-Type': 'application/json',
            'apikey': window.SUPABASE_PUBLISHABLE_KEY
        };
        if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
        try {
            const response = await fetch(url, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
                keepalive: true
            });
            if (!response.ok) {
                const detail = await response.text().catch(() => '');
                console.warn('[telemetry] Request rejected:', response.status, detail.slice(0, 160));
            }
        } catch (error) {
            console.warn('[telemetry] Could not send event:', error.message);
        }
    }

    function trackVisit() {
        // Do not count visits to the private administration interface as portfolio traffic.
        if (document.body?.classList.contains('admin-body')) return;
        const path = location.pathname || '/';
        const key = 'sh_telemetry_page:' + path;
        try {
            const lastRecorded = Number(sessionStorage.getItem(key) || 0);
            if (Date.now() - lastRecorded < 30_000) return; // Ignore rapid reloads, not genuine return visits.
            sessionStorage.setItem(key, String(Date.now()));
        } catch (_) { /* private browsing: best-effort tracking */ }

        send({
            action: 'visit',
            visitor_id: visitorId(),
            page_path: path.slice(0, 500),
            referrer: document.referrer.slice(0, 1000),
            ...browserInfo()
        });
    }

    async function logLoginAttempt(email, succeeded, accessToken) {
        const normalizedEmail = String(email || '').trim().slice(0, 320);
        if (!normalizedEmail) return;
        await send({
            action: 'login_attempt',
            email: normalizedEmail,
            succeeded: Boolean(succeeded),
            page_path: location.pathname || '/admin.html',
            ...browserInfo()
        }, accessToken);
    }

    window.PortfolioTelemetry = { logLoginAttempt };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', trackVisit, { once: true });
    } else {
        trackVisit();
    }
})();
