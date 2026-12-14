/* ============================================================
   NETWORK TOOLS — all client-side
   ============================================================ */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const esc = s => (window.Utils && Utils.esc) ? Utils.esc(String(s)) : String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // ── Shared helpers ──────────────────────────────────────
    function setMsg(el, text, type) {
        if (!el) return;
        el.textContent = text || '';
        el.className = 'tool-msg' + (type ? ' ' + type : '');
    }

    function busy(btn, isBusy, busyHtml) {
        if (!btn) return;
        if (isBusy) {
            btn.dataset.html = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> Working…';
            if (busyHtml) btn.innerHTML = busyHtml;
        } else {
            btn.disabled = false;
            if (btn.dataset.html) { btn.innerHTML = btn.dataset.html; delete btn.dataset.html; }
        }
    }

    function kv(el, rows) {
        if (!el) return;
        el.innerHTML = rows
            .filter(r => r && r[1] !== undefined && r[1] !== null && r[1] !== '')
            .map(r => `<div class="kv-item${r[2] ? ' wide' : ''}"><dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd></div>`)
            .join('');
    }

    function copyText(text, label) {
        if (!text) return;
        if (window.Utils && Utils.copyToClipboard) return Utils.copyToClipboard(text);
        navigator.clipboard.writeText(text).catch(() => {});
    }

    function httpError(res) {
        return new Error('HTTP ' + res.status);
    }

    async function fetchWithTimeout(url, opts, ms) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), ms || 12000);
        try {
            return await fetch(url, Object.assign({ cache: 'no-store' }, opts, { signal: ctrl.signal }));
        } finally {
            clearTimeout(timer);
        }
    }

    async function fetchJSON(url, ms) {
        const res = await fetchWithTimeout(url, { headers: { 'Accept': 'application/json' } }, ms);
        if (!res.ok) throw httpError(res);
        return res.json();
    }

    function hostOnly(raw) {
        let v = String(raw || '').trim();
        if (!v) return '';
        v = v.replace(/^[a-z]+:\/\//i, '').split('/')[0].split('?')[0].split('#')[0];
        try { v = new URL('https://' + v).hostname; } catch (e) { /* keep */ }
        return v.replace(/^\[|\]$/g, '');
    }

    function fmt(n, d) {
        return Number(n).toFixed(d === undefined ? 1 : d);
    }

    // ── Recently used tools ─────────────────────────────────
    const RECENT_KEY = 'sh_recent_tools';
    const RECENT_MAX = 6;
    let refreshRecents = () => {};

    function readRecent() {
        try {
            const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
            return Array.isArray(raw) ? raw.filter(x => typeof x === 'string') : [];
        } catch (e) { return []; }
    }

    function recordRecent(id) {
        if (!id) return;
        const next = [id, ...readRecent().filter(x => x !== id)].slice(0, RECENT_MAX);
        try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch (e) { /* storage full/private */ }
        refreshRecents();
    }

    // ── Sidebar router ──────────────────────────────────────
    const showTool = (function initRouter() {
        const links = Array.from(document.querySelectorAll('.tools-nav-link'));
        const views = Array.from(document.querySelectorAll('.tool-view'));
        if (!links.length || !views.length) return null;

        const hashId = () => location.hash.replace(/^#\/?/, '');

        function show(id, opts) {
            const target = views.some(v => v.id === id) ? id : views[0].id;
            views.forEach(v => v.classList.toggle('active', v.id === target));
            links.forEach(l => l.classList.toggle('active', l.dataset.tool === target));
            // "#/tool" never matches an element id, so the browser won't jump to it
            if (location.hash !== '#/' + target) history.replaceState(null, '', '#/' + target);
            if (opts && opts.record) recordRecent(target);
            const activeLink = links.find(l => l.dataset.tool === target);
            const navScroller = activeLink && activeLink.closest('.tools-nav');
            if (navScroller) {
                const left = activeLink.offsetLeft - navScroller.clientWidth / 2 + activeLink.clientWidth / 2;
                navScroller.scrollTo({ left: Math.max(0, left), behavior: 'auto' });
            }
            window.scrollTo({ top: 0, behavior: 'auto' });
        }

        links.forEach(l => l.addEventListener('click', e => {
            e.preventDefault();
            show(l.dataset.tool, { record: true });
        }));
        window.addEventListener('hashchange', () => show(hashId(), { record: true }));
        show(hashId() || 'speed');
        return show;
    })();

    // ── Mobile icon rail ────────────────────────────────────
    (function initMobileRail() {
        const sidebar = $('toolsSidebar'), toggle = $('toolsNavToggle');
        if (!sidebar || !toggle) return;
        const setOpen = (open) => {
            sidebar.classList.toggle('open', open);
            toggle.setAttribute('aria-expanded', String(open));
            toggle.innerHTML = open ? '<i class="fas fa-xmark"></i>' : '<i class="fas fa-bars"></i>';
        };
        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            setOpen(!sidebar.classList.contains('open'));
        });
        sidebar.querySelectorAll('.tools-nav-link').forEach(link => {
            link.addEventListener('click', () => setOpen(false));
        });
        document.addEventListener('click', (e) => {
            if (sidebar.classList.contains('open') && !sidebar.contains(e.target)) setOpen(false);
        });
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sidebar.classList.contains('open')) setOpen(false);
        });
    })();

    // ── Tool search + recently used ─────────────────────────
    (function initToolDiscovery() {
        const input = $('toolSearch'), clearBtn = $('toolSearchClear'), results = $('toolSearchResults');
        const recentWrap = $('toolsRecent'), recentChips = $('toolsRecentChips'), recentClear = $('toolsRecentClear');
        if (!input || !results || !showTool) return;

        const index = new Map();
        let group = 'Tools';
        Array.from(document.querySelectorAll('.tools-nav > *')).forEach(node => {
            if (node.classList.contains('tools-nav-group')) {
                group = node.textContent.trim();
            } else if (node.classList.contains('tools-nav-link') && node.dataset.tool) {
                const iconEl = node.querySelector('i');
                index.set(node.dataset.tool, {
                    id: node.dataset.tool,
                    name: node.textContent.replace(/\s+/g, ' ').trim(),
                    group,
                    icon: iconEl ? iconEl.className : 'fas fa-square'
                });
            }
        });
        if (!index.size) return;

        let highlighted = -1;

        function matches() {
            const needle = input.value.trim().toLowerCase();
            if (!needle) return [];
            return Array.from(index.values())
                .filter(t => (t.name + ' ' + t.group).toLowerCase().includes(needle))
                .slice(0, 8);
        }

        function closeResults() {
            results.hidden = true;
            input.setAttribute('aria-expanded', 'false');
            highlighted = -1;
        }

        function renderResults() {
            clearBtn.hidden = !input.value;
            if (!input.value.trim()) { closeResults(); return; }
            const found = matches();
            results.innerHTML = found.length
                ? found.map((t, i) => `
                    <button type="button" class="tools-search-result" role="option" data-tool="${esc(t.id)}" aria-selected="${i === highlighted}">
                        <i class="${esc(t.icon)}" aria-hidden="true"></i>
                        <span>${esc(t.name)}</span>
                        <span class="tools-result-group">${esc(t.group)}</span>
                    </button>`).join('')
                : `<div class="tools-search-empty">No tools match &ldquo;${esc(input.value.trim())}&rdquo;. Try &ldquo;dns&rdquo;, &ldquo;hash&rdquo; or &ldquo;convert&rdquo;.</div>`;
            results.hidden = false;
            input.setAttribute('aria-expanded', 'true');
        }

        function pick(id) {
            if (!id || !index.has(id)) return;
            showTool(id, { record: true });
            input.value = '';
            clearBtn.hidden = true;
            closeResults();
            input.blur();
        }

        function moveHighlight(delta) {
            const buttons = Array.from(results.querySelectorAll('.tools-search-result'));
            if (!buttons.length) return;
            highlighted = (highlighted + delta + buttons.length) % buttons.length;
            buttons.forEach((b, i) => {
                const on = i === highlighted;
                b.classList.toggle('is-highlighted', on);
                b.setAttribute('aria-selected', String(on));
            });
            buttons[highlighted]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }

        input.addEventListener('input', () => { highlighted = -1; renderResults(); });
        input.addEventListener('focus', () => { if (input.value.trim()) renderResults(); });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); moveHighlight(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); moveHighlight(-1); }
            else if (e.key === 'Enter') {
                const buttons = results.querySelectorAll('.tools-search-result');
                if (buttons.length) {
                    e.preventDefault();
                    pick(buttons[Math.max(0, highlighted)].dataset.tool);
                }
            } else if (e.key === 'Escape') {
                input.value = '';
                clearBtn.hidden = true;
                closeResults();
                input.blur();
            }
        });
        // Keep focus in the field while clicking a result
        results.addEventListener('mousedown', (e) => {
            const btn = e.target.closest('.tools-search-result');
            if (btn) { e.preventDefault(); pick(btn.dataset.tool); }
        });
        clearBtn.addEventListener('click', () => {
            input.value = '';
            clearBtn.hidden = true;
            closeResults();
            input.focus();
        });
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.tools-search')) closeResults();
        });
        // "/" jumps to the search field
        document.addEventListener('keydown', (e) => {
            if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
            const el = document.activeElement;
            const tag = el ? el.tagName.toLowerCase() : '';
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || (el && el.isContentEditable)) return;
            e.preventDefault();
            input.focus();
            input.select();
        });

        function renderRecents() {
            const ids = readRecent().filter(id => index.has(id));
            recentWrap.hidden = ids.length === 0;
            recentChips.innerHTML = ids.map(id => {
                const t = index.get(id);
                return `<button type="button" class="tools-recent-chip" data-tool="${esc(t.id)}" title="${esc(t.group)} · ${esc(t.name)}">
                    <i class="${esc(t.icon)}" aria-hidden="true"></i><span>${esc(t.name)}</span>
                </button>`;
            }).join('');
        }
        refreshRecents = renderRecents;
        renderRecents();

        recentChips.addEventListener('click', (e) => {
            const chip = e.target.closest('.tools-recent-chip');
            if (chip) pick(chip.dataset.tool);
        });
        recentClear?.addEventListener('click', () => {
            try { localStorage.removeItem(RECENT_KEY); } catch (e) { /* ignore */ }
            renderRecents();
            if (window.Utils && Utils.showToast) Utils.showToast('Recently used tools cleared', 'info');
        });
    })();

    // ── Speed test ──────────────────────────────────────────
    (function initSpeed() {
        const start = $('speedStart'), stop = $('speedStop'), copy = $('speedCopy');
        if (!start) return;

        const valEl = $('speedValue'), phaseEl = $('speedPhase'), barEl = $('speedBar');
        const arcEl = $('speedArc'), arcGlowEl = $('speedArcGlow');
        const miniArcEl = $('speedMiniArc'), miniArcGlowEl = $('speedMiniArcGlow');
        const dotDlEl = $('speedDotDl'), dotUpEl = $('speedDotUp');
        const handDlEl = $('speedHandDl'), handUpEl = $('speedHandUp');
        const ticksEl = $('speedTicks'), miniTicksEl = $('speedTicksMini');
        const gaugeBox = document.querySelector('.speed-gauge');
        const statEls = { ping: $('statPing'), jitter: $('statJitter'), down: $('statDown'), up: $('statUp') };
        const msgEl = $('speedMsg');
        const DOWN_URL = 'https://speed.cloudflare.com/__down?bytes=';
        const UP_URL = 'https://speed.cloudflare.com/__up';
        let running = false;
        let ctrl = null;
        let lastResult = '';
        let racing = false;
        let lastShake = -1;
        let activeHand = 'none';

        const GCX = 160, GCY = 160, GAUGE_START = 135, GAUGE_SWEEP = 270;
        const DL_R = 119, MINI_CX = 160, MINI_CY = 268, MINI_R = 25, UP_R = 24;

        function gaugePoint(pct, radius, cx = GCX, cy = GCY) {
            const angle = (GAUGE_START + pct * GAUGE_SWEEP) * Math.PI / 180;
            return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
        }

        function arcBlock(p0, p1, radius) {
            const a = gaugePoint(p0, radius), b = gaugePoint(p1, radius);
            return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${radius} ${radius} 0 0 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
        }

        function buildGaugeTicks() {
            if (!ticksEl) return;
            const NS = 'http://www.w3.org/2000/svg';
            const frag = document.createDocumentFragment();
            const add = (tag, attrs) => {
                const el = document.createElementNS(NS, tag);
                Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
                frag.appendChild(el);
                return el;
            };
            for (let i = 0; i < 72; i++) {
                const ang = i / 72 * Math.PI * 2;
                const major = i % 6 === 0;
                const r1 = major ? 138 : 140, r2 = major ? 149 : 147;
                add('line', {
                    x1: (GCX + r1 * Math.cos(ang)).toFixed(2), y1: (GCY + r1 * Math.sin(ang)).toFixed(2),
                    x2: (GCX + r2 * Math.cos(ang)).toFixed(2), y2: (GCY + r2 * Math.sin(ang)).toFixed(2),
                    'stroke-width': major ? '1.4' : '0.8', opacity: major ? '0.8' : '0.45',
                    class: 'speed-ringtick'
                });
            }
            for (let i = 0; i < 7; i++) {
                const p0 = 0.055 + i * 0.034;
                add('path', { d: arcBlock(p0, p0 + 0.022, 110), class: 'speed-block-blue' });
            }
            for (let i = 0; i < 8; i++) {
                const p0 = 0.70 + i * 0.034;
                add('path', { d: arcBlock(p0, p0 + 0.022, 110), class: 'speed-block-red' });
            }
            for (let i = 0; i <= 48; i++) {
                const pct = i / 48;
                const major = i % 4 === 0;
                const inner = gaugePoint(pct, major ? 96 : 99);
                const outer = gaugePoint(pct, major ? 105 : 103);
                add('line', {
                    x1: inner.x.toFixed(2), y1: inner.y.toFixed(2),
                    x2: outer.x.toFixed(2), y2: outer.y.toFixed(2),
                    'stroke-width': major ? '1.7' : '0.9', opacity: major ? '0.85' : '0.4',
                    class: 'speed-tickline'
                });
            }
            for (let n = 0; n <= 12; n++) {
                const val = (n + 1) * 10;
                const p = gaugePoint(n / 12, 84);
                const text = document.createElementNS(NS, 'text');
                text.setAttribute('x', p.x.toFixed(2));
                text.setAttribute('y', p.y.toFixed(2));
                text.setAttribute('class', 'speed-ticklabel' + (val >= 100 ? ' hot' : ''));
                text.textContent = String(val);
                frag.appendChild(text);
            }
            ticksEl.replaceChildren(frag);

            if (miniTicksEl) {
                const mfrag = document.createDocumentFragment();
                for (let n = 0; n <= 5; n++) {
                    const p = gaugePoint(n / 5, 17.5, MINI_CX, MINI_CY);
                    const text = document.createElementNS(NS, 'text');
                    text.setAttribute('x', p.x.toFixed(2));
                    text.setAttribute('y', p.y.toFixed(2));
                    text.setAttribute('class', 'speed-mini-label');
                    text.textContent = String(10 + n * 20);
                    mfrag.appendChild(text);
                }
                miniTicksEl.replaceChildren(mfrag);
            }
        }

        const gauge = { dl: { pct: 0, target: 0 }, up: { pct: 0, target: 0 } };
        let gaugeRaf = 0, gaugeLast = 0;

        function setShake(amp) {
            if (!gaugeBox) return;
            amp = Math.max(0, amp);
            if (Math.abs(amp - lastShake) < 0.01) return;
            lastShake = amp;
            gaugeBox.style.setProperty('--speed-shake', amp.toFixed(2));
            gaugeBox.classList.toggle('is-racing', amp > 0.08);
        }

        function renderGauge() {
            const dl = gauge.dl.pct, up = gauge.up.pct;
            const offsetDl = String(100 - dl * 100);
            const dlVis = dl > 0.0005 ? '' : 'hidden';
            if (arcEl) { arcEl.style.strokeDashoffset = offsetDl; arcEl.style.visibility = dlVis; }
            if (arcGlowEl) { arcGlowEl.style.strokeDashoffset = offsetDl; arcGlowEl.style.visibility = dlVis; }
            const p = gaugePoint(dl, DL_R);
            if (dotDlEl) {
                dotDlEl.style.left = (p.x / 320 * 100).toFixed(3) + '%';
                dotDlEl.style.top = (p.y / 320 * 100).toFixed(3) + '%';
            }
            if (handDlEl) handDlEl.setAttribute('transform', `rotate(${(dl * GAUGE_SWEEP).toFixed(2)} ${GCX} ${GCY})`);

            const offsetUp = String(100 - up * 100);
            const upVis = up > 0.0005 ? '' : 'hidden';
            if (miniArcEl) { miniArcEl.style.strokeDashoffset = offsetUp; miniArcEl.style.visibility = upVis; }
            if (miniArcGlowEl) { miniArcGlowEl.style.strokeDashoffset = offsetUp; miniArcGlowEl.style.visibility = upVis; }
            const q = gaugePoint(up, UP_R, MINI_CX, MINI_CY);
            if (dotUpEl) {
                dotUpEl.style.left = (q.x / 320 * 100).toFixed(3) + '%';
                dotUpEl.style.top = (q.y / 320 * 100).toFixed(3) + '%';
            }
            if (handUpEl) handUpEl.setAttribute('transform', `rotate(${(up * GAUGE_SWEEP).toFixed(2)} ${MINI_CX} ${MINI_CY})`);

            const activePct = activeHand === 'up' ? up : activeHand === 'dl' ? dl : 0;
            const amp = racing && activePct > 0.06 ? Math.min(1.6, (activePct - 0.04) * 2.2) : 0;
            setShake(amp);
        }

        function animateGauge(now) {
            gaugeRaf = 0;
            const dt = gaugeLast ? Math.min(64, now - gaugeLast) : 16.67;
            gaugeLast = now;
            const k = 1 - Math.pow(1 - 0.16, dt / 16.67);
            let moving = false;
            ['dl', 'up'].forEach(hand => {
                const st = gauge[hand];
                const diff = st.target - st.pct;
                if (Math.abs(diff) < 0.0004) {
                    st.pct = st.target;
                } else {
                    st.pct += diff * k;
                    moving = true;
                }
            });
            renderGauge();
            if (moving) gaugeRaf = requestAnimationFrame(animateGauge);
        }

        function setHandSpeed(hand, mbps, immediate = false) {
            const v = Math.max(0, Number(mbps) || 0);
            if (valEl) valEl.textContent = v >= 100 ? Math.round(v) : fmt(v);
            const pct = Math.max(0, Math.min(1, Math.log10(1 + v) / 3));
            const st = gauge[hand];
            st.target = pct;
            if (immediate) {
                if (gaugeRaf) { cancelAnimationFrame(gaugeRaf); gaugeRaf = 0; }
                st.pct = pct;
                gaugeLast = 0;
                renderGauge();
                return;
            }
            if (!gaugeRaf) {
                gaugeLast = 0;
                gaugeRaf = requestAnimationFrame(animateGauge);
            }
        }

        function resetHand(hand) {
            const st = gauge[hand];
            st.pct = 0;
            st.target = 0;
        }

        function resetGauge() {
            if (gaugeRaf) { cancelAnimationFrame(gaugeRaf); gaugeRaf = 0; }
            resetHand('dl');
            resetHand('up');
            if (valEl) valEl.textContent = '0';
            renderGauge();
        }

        function stat(name, text, cls) {
            const el = statEls[name];
            if (!el) return;
            el.textContent = text;
            const box = el.closest('.speed-stat');
            if (!box) return;
            box.classList.remove('active', 'done');
            if (cls) box.classList.add(cls);
        }

        function resetStats() {
            ['ping', 'jitter', 'down', 'up'].forEach(n => stat(n, '–'));
        }

        const HAND_BY_PHASE = { Ready: 'none', Latency: 'dl', Download: 'dl', Upload: 'up', Done: 'done', Stopped: 'done', Error: 'done' };
        function setPhase(text) {
            if (phaseEl) phaseEl.textContent = text;
            const hand = HAND_BY_PHASE[text] || 'none';
            if (gaugeBox) gaugeBox.dataset.hand = hand;
            activeHand = hand === 'up' ? 'up' : hand === 'dl' ? 'dl' : 'none';
        }
        function setBar(pct) { if (barEl) barEl.style.width = Math.max(0, Math.min(100, pct)) + '%'; }

        async function measureLatency() {
            setPhase('Latency');
            stat('ping', '…', 'active');
            const samples = [];
            for (let i = 0; i < 5; i++) {
                const t0 = performance.now();
                const res = await fetch(DOWN_URL + '0&t=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
                await res.arrayBuffer();
                samples.push(performance.now() - t0);
                setBar(2 + (i + 1) * 1.6);
            }
            const ping = samples.reduce((a, b) => a + b, 0) / samples.length;
            let jitter = 0;
            for (let i = 1; i < samples.length; i++) jitter += Math.abs(samples[i] - samples[i - 1]);
            jitter = jitter / (samples.length - 1);
            stat('ping', fmt(ping) + ' ms', 'done');
            stat('jitter', fmt(jitter) + ' ms', 'done');
            return { ping, jitter };
        }

        async function measureDownload() {
            setPhase('Download');
            stat('down', '…', 'active');
            const t0 = performance.now();
            const res = await fetch(DOWN_URL + '25000000&t=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
            if (!res.ok) throw httpError(res);

            let received = 0;
            if (res.body && res.body.getReader) {
                const reader = res.body.getReader();
                for (;;) {
                    const chunk = await reader.read();
                    if (chunk.done) break;
                    received += chunk.value ? chunk.value.length : 0;
                    const secs = (performance.now() - t0) / 1000;
                    if (secs > 0.15) {
                        const mbps = (received * 8) / secs / 1e6;
                        setHandSpeed('dl', mbps);
                        setBar(10 + Math.min(55, (received / 25000000) * 55));
                    }
                }
            } else {
                const buf = await res.arrayBuffer();
                received = buf.byteLength;
            }
            const secs = Math.max((performance.now() - t0) / 1000, 0.001);
            const mbps = (received * 8) / secs / 1e6;
            setHandSpeed('dl', mbps, true);
            setBar(65);
            stat('down', fmt(mbps, mbps >= 100 ? 0 : 1) + ' Mbps', 'done');
            return mbps;
        }

        function uploadWithProgress(payload, onProgress) {
            return new Promise((resolve, reject) => {
                const xhr = new XMLHttpRequest();
                let settled = false;
                const finish = (fn, value) => {
                    if (settled) return;
                    settled = true;
                    if (ctrl && ctrl.signal) ctrl.signal.removeEventListener('abort', onAbort);
                    fn(value);
                };
                const onAbort = () => { try { xhr.abort(); } catch (e) {} };
                if (ctrl && ctrl.signal) {
                    if (ctrl.signal.aborted) return reject(new DOMException('Aborted', 'AbortError'));
                    ctrl.signal.addEventListener('abort', onAbort, { once: true });
                }
                xhr.open('POST', UP_URL + '?t=' + Date.now(), true);
                xhr.upload.onprogress = e => {
                    if (e && e.loaded > 0 && onProgress) onProgress(e.loaded);
                };
                xhr.onload = () => {
                    if (xhr.status >= 200 && xhr.status < 300) finish(resolve, xhr.response);
                    else finish(reject, httpError({ status: xhr.status }));
                };
                xhr.onerror = () => finish(reject, new Error('Upload request failed'));
                xhr.onabort = () => finish(reject, new DOMException('Aborted', 'AbortError'));
                xhr.ontimeout = () => finish(reject, new Error('Upload timed out'));
                xhr.send(payload);
            });
        }

        async function measureUpload() {
            setPhase('Upload');
            stat('up', '…', 'active');
            resetHand('up');
            if (valEl) valEl.textContent = '0';
            renderGauge();
            const bytes = 10 * 1024 * 1024;
            const payload = new Uint8Array(bytes);
            crypto.getRandomValues(payload.subarray(0, 65536));
            const t0 = performance.now();
            let mbps;
            try {
                await uploadWithProgress(payload, loaded => {
                    const secs = (performance.now() - t0) / 1000;
                    if (secs > 0.12) {
                        setHandSpeed('up', (loaded * 8) / secs / 1e6);
                        setBar(65 + Math.min(34, (loaded / bytes) * 34));
                    }
                });
                const secs = Math.max((performance.now() - t0) / 1000, 0.001);
                mbps = (bytes * 8) / secs / 1e6;
            } catch (err) {
                if (err && err.name === 'AbortError') throw err;
                const t1 = performance.now();
                const res = await fetch(UP_URL + '?t=' + Date.now(), {
                    method: 'POST',
                    body: payload,
                    cache: 'no-store',
                    signal: ctrl.signal
                });
                await res.arrayBuffer().catch(() => {});
                const secs = Math.max((performance.now() - t1) / 1000, 0.001);
                mbps = (bytes * 8) / secs / 1e6;
            }
            setHandSpeed('up', mbps);
            setBar(100);
            stat('up', fmt(mbps) + ' Mbps', 'done');
            return mbps;
        }

        async function run() {
            if (running) return;
            running = true;
            ctrl = new AbortController();
            lastResult = '';
            resetStats();
            resetGauge();
            racing = true;
            setBar(0);
            start.disabled = true;
            stop.disabled = false;
            setMsg(msgEl, 'Testing against Cloudflare edge…');
            const t0 = performance.now();

            try {
                const { ping, jitter } = await measureLatency();
                const down = await measureDownload();
                const up = await measureUpload();
                const secs = ((performance.now() - t0) / 1000).toFixed(1);
                setPhase('Done');
                setMsg(msgEl, `Complete in ${secs}s · ${fmt(ping)} ms ping · ${fmt(down)} ↓ · ${fmt(up)} ↑ Mbps`, 'ok');
                lastResult = [
                    'Shadat Hossain — Network Tools speed test',
                    `Ping: ${fmt(ping)} ms`,
                    `Jitter: ${fmt(jitter)} ms`,
                    `Download: ${fmt(down)} Mbps`,
                    `Upload: ${fmt(up)} Mbps`,
                    `Tested: ${new Date().toISOString()}`
                ].join('\n');
            } catch (err) {
                if (err && err.name === 'AbortError') {
                    setPhase('Stopped');
                    setMsg(msgEl, 'Test stopped.', '');
                } else {
                    console.error(err);
                    setPhase('Error');
                    setMsg(msgEl, 'Speed test failed: ' + (err.message || err), 'err');
                }
            } finally {
                running = false;
                racing = false;
                setShake(0);
                start.disabled = false;
                stop.disabled = true;
                if (barEl && !lastResult) setBar(0);
            }
        }

        buildGaugeTicks();
        renderGauge();
        start.addEventListener('click', run);
        stop.addEventListener('click', () => { if (ctrl) ctrl.abort(); });
        copy.addEventListener('click', () => {
            if (!lastResult) return setMsg(msgEl, 'Run a test first.', 'err');
            copyText(lastResult);
        });
    })();

    // ── Public IP ───────────────────────────────────────────
    (function initPublicIp() {
        const valEl = $('ipValue'), details = $('ipDetails');
        if (!valEl) return;
        const refresh = $('ipRefresh'), copyBtn = $('ipCopy'), msg = $('ipMsg');
        let current = '';

        async function load() {
            busy(refresh, true);
            valEl.textContent = '…';
            details.innerHTML = '';
            setMsg(msg, '');
            try {
                const d = await fetchJSON('https://ipwho.is/', 12000);
                if (!d || d.success === false) throw new Error(d && d.message ? d.message : 'Lookup failed');
                current = d.ip || '';
                valEl.textContent = current || 'Unknown';
                const tz = d.timezone || {};
                kv(details, [
                    ['Type', d.type || ''],
                    ['ISP', d.connection && d.connection.isp],
                    ['Organization', d.connection && d.connection.org],
                    ['ASN', d.connection && d.connection.asn],
                    ['City', d.city],
                    ['Region', d.region],
                    ['Country', d.country],
                    ['Timezone', tz.id ? tz.id + (tz.utc ? ' (' + tz.utc + ')' : '') : ''],
                    ['Coordinates', (d.latitude != null && d.longitude != null) ? d.latitude + ', ' + d.longitude : '']
                ]);
            } catch (err) {
                try {
                    const d = await fetchJSON('https://api.ipify.org?format=json', 10000);
                    current = d.ip || '';
                    valEl.textContent = current || 'Unknown';
                    setMsg(msg, 'Provider details unavailable — showing IP only.', 'err');
                } catch (e2) {
                    valEl.textContent = '—';
                    setMsg(msg, 'Could not detect your IP: ' + (err.message || err), 'err');
                }
            } finally {
                busy(refresh, false);
            }
        }

        if (refresh) refresh.addEventListener('click', load);
        if (copyBtn) copyBtn.addEventListener('click', () => copyText(current));
        load();
    })();

    // ── Subnet calculator ───────────────────────────────────
    (function initSubnet() {
        const input = $('subnetInput'), btn = $('subnetBtn'), out = $('subnetOut'), msg = $('subnetMsg');
        if (!input) return;

        const ipToLong = ip => {
            const p = ip.split('.');
            if (p.length !== 4) return null;
            let n = 0;
            for (const part of p) {
                if (!/^\d{1,3}$/.test(part)) return null;
                const v = Number(part);
                if (v > 255) return null;
                n = n * 256 + v;
            }
            return n;
        };
        const longToIp = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
        const maskFromPrefix = p => (p === 0 ? 0 : (0xFFFFFFFF << (32 - p)) >>> 0);
        const prefixFromMask = m => {
            let p = 0;
            for (let i = 31; i >= 0; i--) {
                if ((m >>> i) & 1) p++;
                else break;
            }
            return p;
        };

        function calc() {
            const raw = input.value.trim();
            if (!raw) return setMsg(msg, 'Enter an IPv4 address with a prefix or mask.', 'err');

            let ipPart, maskPart;
            const slash = raw.match(/^([\d.]+)\/(\d{1,2})$/);
            if (slash) {
                ipPart = slash[1];
                maskPart = slash[2];
            } else {
                const two = raw.split(/\s+/);
                if (two.length === 2) { ipPart = two[0]; maskPart = two[1]; }
                else return setMsg(msg, 'Use 192.168.1.10/24 or 192.168.1.10 255.255.255.0', 'err');
            }

            const ipInt = ipToLong(ipPart);
            if (ipInt === null) return setMsg(msg, 'That is not a valid IPv4 address.', 'err');

            let prefix;
            if (/^\d{1,2}$/.test(maskPart)) {
                prefix = Number(maskPart);
                if (prefix > 32) return setMsg(msg, 'Prefix must be 0–32.', 'err');
            } else {
                const m = ipToLong(maskPart);
                if (m === null) return setMsg(msg, 'That is not a valid subnet mask.', 'err');
                prefix = prefixFromMask(m);
                if (maskFromPrefix(prefix) !== m) return setMsg(msg, 'Subnet mask is not contiguous.', 'err');
            }

            const mask = maskFromPrefix(prefix);
            const wildcard = (~mask) >>> 0;
            const network = (ipInt & mask) >>> 0;
            const broadcast = (network | wildcard) >>> 0;
            const total = Math.pow(2, 32 - prefix);
            const usable = prefix >= 31 ? total : total - 2;
            const first = prefix >= 31 ? network : network + 1;
            const last = prefix >= 31 ? broadcast : broadcast - 1;

            let cls;
            const firstOctet = (ipInt >>> 24) & 255;
            if (firstOctet < 128) cls = firstOctet === 127 ? 'A (loopback range)' : 'A';
            else if (firstOctet < 192) cls = 'B';
            else if (firstOctet < 224) cls = 'C';
            else if (firstOctet < 240) cls = 'D (multicast)';
            else cls = 'E (reserved)';

            const isIn = (net, bits) => ((ipInt & maskFromPrefix(bits)) >>> 0) === ipToLong(net);
            let scope = 'Public';
            if (isIn('10.0.0.0', 8) || isIn('172.16.0.0', 12) || isIn('192.168.0.0', 16)) scope = 'Private (RFC 1918)';
            else if (isIn('127.0.0.0', 8)) scope = 'Loopback';
            else if (isIn('169.254.0.0', 16)) scope = 'Link-local (APIPA)';
            else if (isIn('100.64.0.0', 10)) scope = 'CGNAT (RFC 6598)';
            else if (firstOctet >= 224) scope = 'Multicast / Reserved';
            else if (isIn('0.0.0.0', 8)) scope = 'This network';

            kv(out, [
                ['Address', ipPart],
                ['CIDR', longToIp(ipInt) + '/' + prefix],
                ['Network', longToIp(network) + '/' + prefix],
                ['Broadcast', prefix >= 31 ? '—' : longToIp(broadcast)],
                ['First host', longToIp(first)],
                ['Last host', longToIp(last)],
                ['Usable hosts', usable.toLocaleString()],
                ['Subnet mask', longToIp(mask)],
                ['Wildcard mask', longToIp(wildcard)],
                ['Prefix', '/' + prefix],
                ['Class', cls],
                ['Scope', scope]
            ]);
            setMsg(msg, 'Calculated.', 'ok');
        }

        btn.addEventListener('click', calc);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') calc(); });
    })();

    // ── DNS lookup ──────────────────────────────────────────
    (function initDns() {
        const input = $('dnsInput'), type = $('dnsType'), btn = $('dnsBtn'), out = $('dnsOut'), msg = $('dnsMsg');
        if (!input) return;
        const TYPE_NAMES = { 1: 'A', 2: 'NS', 5: 'CNAME', 6: 'SOA', 12: 'PTR', 15: 'MX', 16: 'TXT', 28: 'AAAA', 257: 'CAA' };

        async function lookup() {
            let name = input.value.trim();
            if (!name) return setMsg(msg, 'Enter a domain or IP.', 'err');
            const qtype = type.value;
            if (qtype === 'PTR' && /^\d{1,3}(\.\d{1,3}){3}$/.test(name)) {
                name = name.split('.').reverse().join('.') + '.in-addr.arpa';
            }

            busy(btn, true);
            out.innerHTML = '';
            setMsg(msg, 'Querying Google DNS over HTTPS…');
            try {
                const url = `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${qtype}`;
                const d = await fetchJSON(url, 12000);
                const answers = Array.isArray(d.Answer) ? d.Answer : [];
                if (!answers.length) {
                    const codes = { 0: 'No records of this type', 3: 'NXDOMAIN — domain does not exist', 2: 'Server failure' };
                    setMsg(msg, codes[d.Status] || ('No answer (status ' + d.Status + ')'), 'err');
                    return;
                }
                out.innerHTML = '<table class="dns-table"><thead><tr><th>Name</th><th>TTL</th><th>Type</th><th>Data</th></tr></thead><tbody>' +
                    answers.map(a => `<tr><td>${esc(a.name || '')}</td><td>${esc(a.TTL || '')}</td><td class="type">${esc(TYPE_NAMES[a.type] || a.type)}</td><td>${esc(a.data || '')}</td></tr>`).join('') +
                    '</tbody></table>';
                setMsg(msg, answers.length + ' record' + (answers.length === 1 ? '' : 's') + ' found.', 'ok');
            } catch (err) {
                setMsg(msg, 'Lookup failed: ' + (err.message || err), 'err');
            } finally {
                busy(btn, false);
            }
        }

        btn.addEventListener('click', lookup);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') lookup(); });
    })();

    // ── WHOIS / RDAP ────────────────────────────────────────
    (function initWhois() {
        const input = $('whoisInput'), btn = $('whoisBtn'), out = $('whoisOut'), msg = $('whoisMsg');
        if (!input) return;
        const isIp = s => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) || s.includes(':');

        function vcardName(entity) {
            const v = entity && entity.vcardArray && entity.vcardArray[1];
            if (!Array.isArray(v)) return '';
            const fn = v.find(x => x[0] === 'fn');
            return fn ? String(fn[3]).replace(/\\,/g, ',') : '';
        }
        function eventMap(events) {
            const map = {};
            (events || []).forEach(e => {
                const a = (e.eventAction || '').toLowerCase();
                if (a === 'registration') map.registered = e.eventDate;
                else if (a === 'expiration') map.expires = e.eventDate;
                else if (a === 'last changed' || a === 'last update of rdap database') map.updated = e.eventDate;
            });
            return map;
        }
        const date = d => { try { return new Date(d).toISOString().slice(0, 10); } catch (e) { return d || ''; } };

        async function go() {
            let q = input.value.trim().replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
            if (!q) return setMsg(msg, 'Enter a domain or IP address.', 'err');

            busy(btn, true);
            out.innerHTML = '';
            setMsg(msg, 'Querying RDAP…');
            try {
                const res = await fetchWithTimeout(`https://rdap.org/${isIp(q) ? 'ip' : 'domain'}/${encodeURIComponent(q)}`, { headers: { Accept: 'application/rdap+json' } }, 15000);
                if (res.status === 404) {
                    setMsg(msg, 'No RDAP record found — the domain may be available.', '');
                    return;
                }
                if (!res.ok) throw httpError(res);
                const d = await res.json();

                if (isIp(q)) {
                    const org = (d.entities || []).map(vcardName).filter(Boolean)[0] || '';
                    kv(out, [
                        ['Handle', d.handle],
                        ['Name', d.name],
                        ['Range', d.startAddress && d.endAddress ? d.startAddress + ' – ' + d.endAddress : ''],
                        ['Type', d.type],
                        ['Country', d.country],
                        ['Organization', org],
                        ['Status', (d.status || []).join(', ')],
                        ['Last changed', date(d.events && d.events[0] && d.events[0].eventDate)]
                    ]);
                } else {
                    const registrar = (d.entities || []).find(e => (e.roles || []).includes('registrar')) || (d.entities || [])[0];
                    const ev = eventMap(d.events);
                    kv(out, [
                        ['Domain', d.unicodeName || d.ldhName || q],
                        ['Registrar', vcardName(registrar)],
                        ['Registered', date(ev.registered)],
                        ['Expires', date(ev.expires)],
                        ['Updated', date(ev.updated)],
                        ['Status', (d.status || []).join(', ')],
                        ['Name servers', (d.nameservers || []).map(n => n.ldhName).filter(Boolean).slice(0, 6).join(', '), true],
                        ['DNSSEC', d.secureDNS && d.secureDNS.delegationSigned ? 'Signed' : 'Unsigned']
                    ]);
                }
                setMsg(msg, 'RDAP record loaded.', 'ok');
            } catch (err) {
                console.error(err);
                setMsg(msg, 'RDAP lookup failed (CORS, rate-limit or unknown host). ' + (err.message || ''), 'err');
            } finally {
                busy(btn, false);
            }
        }

        btn.addEventListener('click', go);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    })();

    // ── Domain to IP ────────────────────────────────────────
    (function initDomainIp() {
        const input = $('domainIpInput'), btn = $('domainIpBtn'), out = $('domainIpOut'), msg = $('domainIpMsg');
        if (!input) return;

        async function resolve() {
            const host = hostOnly(input.value);
            if (!host) return setMsg(msg, 'Enter a domain name.', 'err');
            busy(btn, true);
            out.innerHTML = '';
            setMsg(msg, 'Resolving via Google DoH…');
            try {
                const q = t => fetchJSON(`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${t}`, 12000);
                const [a, aaaa] = await Promise.all([q('A'), q('AAAA')]);
                const v4 = (a.Answer || []).filter(r => r.type === 1).map(r => r.data);
                const v6 = (aaaa.Answer || []).filter(r => r.type === 28).map(r => r.data);
                if (!v4.length && !v6.length) {
                    setMsg(msg, 'No A or AAAA records found for ' + host + '.', 'err');
                    return;
                }
                kv(out, [
                    ['Hostname', host],
                    ['IPv4', v4.join(', ') || 'None', !v6.length],
                    ['IPv6', v6.join(', ') || 'None', !v4.length]
                ]);
                setMsg(msg, (v4.length + v6.length) + ' address(es) found.', 'ok');
            } catch (err) {
                setMsg(msg, 'Resolution failed: ' + (err.message || err), 'err');
            } finally {
                busy(btn, false);
            }
        }

        btn.addEventListener('click', resolve);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') resolve(); });
    })();

    // ── Domain availability ─────────────────────────────────
    (function initAvailability() {
        const input = $('availInput'), btn = $('availBtn'), out = $('availOut'), msg = $('availMsg');
        if (!input) return;
        const EXTS = ['com', 'net', 'org', 'io', 'co', 'dev', 'app', 'info'];
        let running = false;

        function chip(domain, state) {
            const label = { free: 'Free', taken: 'Taken', unknown: 'Unknown' }[state];
            const el = document.createElement('span');
            el.className = 'avail-chip ' + state;
            el.textContent = domain + ' — ' + label;
            out.appendChild(el);
        }

        async function check(domain) {
            try {
                const res = await fetchWithTimeout('https://rdap.org/domain/' + encodeURIComponent(domain), { method: 'GET' }, 10000);
                if (res.status === 404) return 'free';
                if (res.ok) return 'taken';
                return 'unknown';
            } catch (e) {
                return 'unknown';
            }
        }

        async function go() {
            if (running) return;
            let raw = input.value.trim().toLowerCase().replace(/^[a-z]+:\/\//i, '').replace(/^(www\.)/, '').replace(/\/.*$/, '');
            if (!raw) return setMsg(msg, 'Enter a name or domain.', 'err');

            const domains = raw.includes('.')
                ? [raw]
                : EXTS.map(ext => raw.replace(/[^a-z0-9-]/g, '') + '.' + ext);

            if (!domains[0] || domains[0].startsWith('.')) return setMsg(msg, 'Invalid domain name.', 'err');

            running = true;
            out.innerHTML = '';
            busy(btn, true);
            setMsg(msg, 'Checking ' + domains.length + ' domain(s) via RDAP…');
            let free = 0, taken = 0;

            try {
                for (const domain of domains) {
                    const state = await check(domain);
                    if (state === 'free') free++;
                    if (state === 'taken') taken++;
                    chip(domain, state);
                    setMsg(msg, 'Checked ' + (free + taken) + ' of ' + domains.length + '…');
                    await new Promise(r => setTimeout(r, 120));
                }
                setMsg(msg, `${free} available · ${taken} taken · ${domains.length - free - taken} unknown. RDAP is indicative, not a purchase guarantee.`, 'ok');
            } finally {
                running = false;
                busy(btn, false);
            }
        }

        btn.addEventListener('click', go);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    })();

    // ── HTTPS ping ──────────────────────────────────────────
    (function initPing() {
        const input = $('pingInput'), countSel = $('pingCount'), btn = $('pingBtn'), stats = $('pingStats'), log = $('pingLog'), msg = $('pingMsg');
        if (!input) return;
        let running = false;

        function baseUrl(raw) {
            let v = raw.trim();
            if (!v) return null;
            if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
            try {
                const u = new URL(v);
                if (!u.hostname) return null;
                return u;
            } catch (e) { return null; }
        }

        async function onePing(base) {
            const u = new URL(base.toString());
            u.searchParams.set('sh_ping', Date.now() + '-' + Math.random().toString(36).slice(2, 7));
            u.hash = '';
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 5000);
            const t0 = performance.now();
            try {
                await fetch(u.toString(), { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal, redirect: 'follow' });
                return performance.now() - t0;
            } finally {
                clearTimeout(timer);
            }
        }

        async function go() {
            if (running) return;
            const base = baseUrl(input.value);
            if (!base) return setMsg(msg, 'Enter a host like dns.google or https://example.com', 'err');
            const count = Number(countSel.value) || 10;

            running = true;
            busy(btn, true);
            stats.innerHTML = '';
            log.hidden = false;
            log.textContent = 'PING ' + base.hostname + ' (HTTPS, ' + count + ' requests)\n';
            setMsg(msg, 'Running…');

            const rtts = [];
            let lost = 0;
            for (let i = 1; i <= count; i++) {
                try {
                    const ms = await onePing(base);
                    rtts.push(ms);
                    log.innerHTML += `<span class="ok">seq ${i}: ${fmt(ms)} ms</span>\n`;
                } catch (err) {
                    lost++;
                    log.innerHTML += `<span class="bad">seq ${i}: timeout / unreachable</span>\n`;
                }
                log.scrollTop = log.scrollHeight;
                await new Promise(r => setTimeout(r, 150));
            }

            const ok = rtts.length;
            if (ok) {
                const min = Math.min(...rtts), max = Math.max(...rtts);
                const avg = rtts.reduce((a, b) => a + b, 0) / ok;
                let jitter = 0;
                for (let i = 1; i < rtts.length; i++) jitter += Math.abs(rtts[i] - rtts[i - 1]);
                jitter = rtts.length > 1 ? jitter / (rtts.length - 1) : 0;
                const stat = (label, value) => `<div class="speed-stat"><b>${esc(value)}</b><small>${esc(label)}</small></div>`;
                stats.innerHTML =
                    stat('Sent', String(count)) + stat('Received', String(ok)) +
                    stat('Loss', Math.round((lost / count) * 100) + '%') +
                    stat('Min / Avg / Max', fmt(min) + ' / ' + fmt(avg) + ' / ' + fmt(max)) +
                    stat('Jitter', fmt(jitter) + ' ms');
                log.innerHTML += `\n--- ${base.hostname} stats ---\n` +
                    `${count} sent, ${ok} received, ${Math.round((lost / count) * 100)}% loss\n` +
                    `rtt min/avg/max = ${fmt(min)}/${fmt(avg)}/${fmt(max)} ms, jitter ${fmt(jitter)} ms\n`;
                setMsg(msg, 'Done. Requests are HTTPS (no-cors), so timing includes TLS and HTTP, not ICMP.', 'ok');
            } else {
                stats.innerHTML = `<div class="speed-stat"><b>${lost}</b><small>Lost</small></div>`;
                setMsg(msg, 'No replies. The host may block requests, offer no HTTPS, or CORS/network policy blocked it.', 'err');
            }

            running = false;
            busy(btn, false);
        }

        btn.addEventListener('click', go);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    })();

    // ── Password generator ──────────────────────────────────
    (function initPassword() {
        const out = $('pwValue'), copyBtn = $('pwCopy'), meter = $('pwMeter'), strength = $('pwStrength');
        if (!out) return;
        const generate = $('pwGenerate'), lenInput = $('pwLength'), lenVal = $('pwLenVal');
        const sets = {
            upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
            lower: 'abcdefghijklmnopqrstuvwxyz',
            digits: '0123456789',
            symbols: '!@#$%^&*()-_=+[]{};:,.?/'
        };
        const AMBIGUOUS = /[O0Il1o|`]/g;
        const boxes = {
            upper: $('pwUpper'), lower: $('pwLower'), digits: $('pwDigits'),
            symbols: $('pwSymbols'), noAmbiguous: $('pwNoAmbiguous')
        };

        function randInt(max) {
            const buf = new Uint32Array(1);
            const limit = Math.floor(4294967296 / max) * max;
            let v;
            do { crypto.getRandomValues(buf); v = buf[0]; } while (v >= limit);
            return v % max;
        }

        function make() {
            const length = Math.max(8, Math.min(64, Number(lenInput.value) || 20));
            const noAmbiguous = boxes.noAmbiguous.checked;
            const pools = [];
            const names = ['upper', 'lower', 'digits', 'symbols'];
            names.forEach(name => {
                if (!boxes[name].checked) return;
                let pool = sets[name];
                if (noAmbiguous) pool = pool.replace(AMBIGUOUS, '');
                if (pool) pools.push(pool);
            });

            if (!pools.length) {
                out.value = '';
                meter.style.width = '0%';
                strength.textContent = 'Select at least one character set.';
                return;
            }

            const all = pools.join('');
            const chars = [];
            pools.forEach(pool => { if (chars.length < length) chars.push(pool[randInt(pool.length)]); });
            while (chars.length < length) chars.push(all[randInt(all.length)]);
            for (let i = chars.length - 1; i > 0; i--) {
                const j = randInt(i + 1);
                [chars[i], chars[j]] = [chars[j], chars[i]];
            }

            out.value = chars.join('');
            const entropy = length * Math.log2(all.length);
            let label, color, pct;
            if (entropy < 36) { label = 'Weak'; color = 'var(--accent-danger)'; }
            else if (entropy < 60) { label = 'Fair'; color = 'var(--accent-warning)'; }
            else if (entropy < 80) { label = 'Good'; color = 'var(--accent-primary)'; }
            else if (entropy < 110) { label = 'Strong'; color = 'var(--accent-success)'; }
            else { label = 'Very strong'; color = 'var(--accent-success)'; }
            pct = Math.max(6, Math.min(100, (entropy / 128) * 100));
            meter.style.width = pct + '%';
            meter.style.background = color;
            strength.textContent = label + ' · ~' + Math.round(entropy) + ' bits';
        }

        lenInput.addEventListener('input', () => { lenVal.textContent = lenInput.value; make(); });
        Object.keys(boxes).forEach(k => { if (boxes[k]) boxes[k].addEventListener('change', make); });
        generate.addEventListener('click', make);
        copyBtn.addEventListener('click', () => copyText(out.value));

        make();
    })();

    // ── Hash generator ──────────────────────────────────────
    (function initHash() {
        const text = $('hashInput'), file = $('hashFile'), algo = $('hashAlgo'), btn = $('hashBtn'), out = $('hashOut'), msg = $('hashMsg');
        if (!text) return;

        function toHex(buf) {
            return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        }

        async function go() {
            const hasFile = file.files && file.files[0];
            const source = hasFile ? file.files[0] : text.value;
            if (!hasFile && !String(source).length) return setMsg(msg, 'Enter text or choose a file.', 'err');

            busy(btn, true);
            out.innerHTML = '';
            setMsg(msg, hasFile ? 'Hashing file…' : 'Hashing text…');
            try {
                const data = hasFile ? await file.files[0].arrayBuffer() : new TextEncoder().encode(source);
                const digest = await crypto.subtle.digest(algo.value, data);
                const hex = toHex(digest);
                out.innerHTML = `<div class="hash-line"><span class="hash-label">${esc(algo.value)}</span><code>${esc(hex)}</code>
                    <button class="btn btn-outline btn-sm" data-hash-copy="${esc(hex)}" title="Copy"><i class="fas fa-copy"></i></button></div>`;
                setMsg(msg, hasFile ? `Hashed ${file.files[0].name} (${(data.byteLength / 1024).toFixed(1)} KB).` : 'Hash computed.', 'ok');
                const copyBtn = out.querySelector('[data-hash-copy]');
                if (copyBtn) copyBtn.addEventListener('click', () => copyText(copyBtn.dataset.hashCopy));
            } catch (err) {
                setMsg(msg, 'Hashing failed: ' + (err.message || err), 'err');
            } finally {
                busy(btn, false);
            }
        }

        btn.addEventListener('click', go);
    })();

    // ── Encoders & decoders ─────────────────────────────────
    (function initCodec() {
        const input = $('codecInput'), out = $('codecOut'), msg = $('codecMsg'), copyBtn = $('codecCopy');
        const mode = $('codecMode'), shift = $('codecShift');
        const encBtn = $('codecEncode'), decBtn = $('codecDecode');
        if (!input || !mode) return;

        const toBytes = s => new TextEncoder().encode(s);
        const fromBytes = b => new TextDecoder().decode(b);
        const bytesToHex = b => Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('');
        const bytesToBin = b => Array.from(b).map(x => x.toString(2).padStart(8, '0')).join(' ');
        const b64encode = s => {
            let bin = '';
            for (const b of toBytes(s)) bin += String.fromCharCode(b);
            return btoa(bin);
        };
        const b64decode = s => fromBytes(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

        function hexDecode(s) {
            const clean = s.replace(/\s/g, '');
            if (!/^[0-9a-f]*$/i.test(clean) || clean.length % 2) throw new Error('Invalid hex');
            const bytes = new Uint8Array(clean.length / 2);
            for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.substr(i * 2, 2), 16);
            return fromBytes(bytes);
        }
        function binDecode(s) {
            const clean = s.replace(/[^01]/g, '');
            if (!clean.length || clean.length % 8) throw new Error('Invalid binary');
            const bytes = new Uint8Array(clean.length / 8);
            for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.substr(i * 8, 8), 2);
            return fromBytes(bytes);
        }
        const htmlEncode = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const htmlDecode = s => {
            const t = document.createElement('textarea');
            t.innerHTML = s;
            return t.value;
        };
        const rot13 = s => s.replace(/[a-z]/gi, c => {
            const base = c <= 'Z' ? 65 : 97;
            return String.fromCharCode((c.charCodeAt(0) - base + 13) % 26 + base);
        });
        const caesar = (s, n) => s.replace(/[a-z]/gi, c => {
            const base = c <= 'Z' ? 65 : 97;
            return String.fromCharCode((c.charCodeAt(0) - base + n % 26 + 26) % 26 + base);
        });

        const table = {
            base64: { enc: b64encode, dec: b64decode },
            url: { enc: encodeURIComponent, dec: decodeURIComponent },
            hex: { enc: s => bytesToHex(toBytes(s)), dec: hexDecode },
            binary: { enc: s => bytesToBin(toBytes(s)), dec: binDecode },
            html: { enc: htmlEncode, dec: htmlDecode },
            rot13: { enc: rot13, dec: rot13 },
            caesar: {
                enc: s => caesar(s, Number(shift && shift.value) || 3),
                dec: s => caesar(s, -(Number(shift && shift.value) || 3))
            }
        };

        function run(kind) {
            out.value = '';
            try {
                const spec = table[mode.value] || table.base64;
                out.value = spec[kind](input.value);
                setMsg(msg, 'Done.', 'ok');
            } catch (err) {
                setMsg(msg, 'Invalid input for this format.', 'err');
            }
        }

        if (encBtn) encBtn.addEventListener('click', () => run('enc'));
        if (decBtn) decBtn.addEventListener('click', () => run('dec'));
        if (copyBtn) copyBtn.addEventListener('click', () => copyText(out.value));
    })();

    // ── QR generator ────────────────────────────────────────
    (function initQr() {
        const input = $('qrInput'), size = $('qrSize'), btn = $('qrBtn'), box = $('qrBox'), dl = $('qrDownload'), msg = $('qrMsg');
        if (!input) return;
        let libPromise = null;

        function loadLib() {
            if (window.QRCode) return Promise.resolve();
            if (libPromise) return libPromise;
            libPromise = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js';
                s.onload = () => resolve();
                s.onerror = () => reject(new Error('QR library could not be loaded'));
                document.head.appendChild(s);
            });
            return libPromise;
        }

        async function go() {
            const textValue = input.value.trim();
            if (!textValue) {
                if (msg) setMsg(msg, 'Enter text or a URL first.', 'err');
                return;
            }
            if (msg) setMsg(msg, 'Generating…');
            try {
                await loadLib();
                const px = Number(size.value) || 360;
                box.innerHTML = '';
                dl.style.display = 'none';
                new window.QRCode(box, {
                    text: textValue,
                    width: px,
                    height: px,
                    colorDark: '#0b0f17',
                    colorLight: '#ffffff',
                    correctLevel: window.QRCode.CorrectLevel.M
                });
                const canvas = box.querySelector('canvas');
                if (canvas) {
                    dl.href = canvas.toDataURL('image/png');
                    dl.style.display = 'inline-flex';
                }
                if (msg) setMsg(msg, '', '');
            } catch (err) {
                if (msg) setMsg(msg, err.message || 'QR generation failed', 'err');
            }
        }

        btn.addEventListener('click', go);
    })();

    // ── Timestamp converter ─────────────────────────────────
    (function initTimestamp() {
        const input = $('tsInput'), btn = $('tsBtn'), nowBtn = $('tsNow'), out = $('tsOut');
        if (!input) return;

        function relative(d) {
            const diff = d.getTime() - Date.now();
            const abs = Math.abs(diff);
            const units = [[31536e6, 'year'], [2592e6, 'month'], [6048e5, 'week'], [864e5, 'day'], [36e5, 'hour'], [6e4, 'minute'], [1e3, 'second']];
            for (const [ms, name] of units) {
                if (abs >= ms) {
                    const n = Math.round(abs / ms);
                    return (diff < 0 ? n + ' ' + name + (n > 1 ? 's' : '') + ' ago' : 'in ' + n + ' ' + name + (n > 1 ? 's' : ''));
                }
            }
            return 'just now';
        }

        function convert(raw) {
            const val = String(raw).trim();
            if (!val) return;
            let d;
            if (/^-?\d+$/.test(val)) {
                const n = Number(val);
                d = new Date(Math.abs(n) >= 1e12 ? n : n * 1000);
            } else {
                d = new Date(val);
                if (isNaN(d.getTime())) d = new Date(val.replace(' ', 'T'));
            }
            if (isNaN(d.getTime())) {
                out.innerHTML = '<div class="kv-item wide"><dt>Error</dt><dd>Could not parse that value.</dd></div>';
                return;
            }
            kv(out, [
                ['Input', val],
                ['Unix (seconds)', Math.floor(d.getTime() / 1000)],
                ['Unix (milliseconds)', d.getTime()],
                ['ISO 8601 (UTC)', d.toISOString()],
                ['Local time', d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'medium' })],
                ['UTC time', d.toUTCString()],
                ['Day of week', d.toLocaleDateString(undefined, { weekday: 'long' })],
                ['Relative', relative(d)]
            ]);
        }

        btn.addEventListener('click', () => convert(input.value));
        input.addEventListener('keydown', e => { if (e.key === 'Enter') convert(input.value); });
        nowBtn.addEventListener('click', () => {
            input.value = Math.floor(Date.now() / 1000);
            convert(input.value);
        });

        input.value = Math.floor(Date.now() / 1000);
        convert(input.value);
    })();

    // ── Tech stack detector ─────────────────────────────────
    (function initTech() {
        const input = $('techInput'), btn = $('techBtn'), out = $('techOut'), msg = $('techMsg');
        if (!input) return;

        const SIGNATURES = [
            ['Next.js', 'Frontend', /__NEXT_DATA__|\/_next\//i],
            ['Nuxt', 'Frontend', /__NUXT__|\/_nuxt\//i],
            ['Gatsby', 'Frontend', /___gatsby|gatsby-/i],
            ['React', 'Frontend', /data-reactroot|react-dom|react\.production/i],
            ['Vue.js', 'Frontend', /vue(\.global|\.min)?\.js|__vue__|v-cloak/i],
            ['Angular', 'Frontend', /ng-version|angular(\.min)?\.js/i],
            ['Svelte', 'Frontend', /svelte/i],
            ['Alpine.js', 'Frontend', /x-data=|alpinejs/i],
            ['htmx', 'Frontend', /htmx(\.min)?\.js/i],
            ['jQuery', 'Frontend', /jquery(-\d|\.min)?\.js/i],
            ['Bootstrap', 'Frontend', /bootstrap(\.min)?\.(css|js)/i],
            ['Tailwind CSS', 'Frontend', /tailwindcss|tailwind\.min\.css/i],
            ['Font Awesome', 'Frontend', /font-?awesome/i],
            ['Google Fonts', 'Frontend', /fonts\.googleapis\.com/i],
            ['WordPress', 'CMS / Platform', /wp-content|wp-includes|wp-json/i],
            ['WooCommerce', 'CMS / Platform', /woocommerce/i],
            ['Shopify', 'CMS / Platform', /cdn\.shopify\.com|shopify\.theme/i],
            ['Wix', 'CMS / Platform', /wixstatic|parastorage/i],
            ['Squarespace', 'CMS / Platform', /squarespace/i],
            ['Webflow', 'CMS / Platform', /webflow/i],
            ['Drupal', 'CMS / Platform', /drupal/i],
            ['Joomla', 'CMS / Platform', /joomla/i],
            ['Magento', 'CMS / Platform', /magento|mage\/cookies/i],
            ['PrestaShop', 'CMS / Platform', /prestashop/i],
            ['Ghost', 'CMS / Platform', /ghost(\.min)?\.js|ghost\.org/i],
            ['PHP', 'Backend', /\.php/i],
            ['Laravel', 'Backend', /csrf-token|laravel/i],
            ['ASP.NET', 'Backend', /__viewstate|aspnet/i],
            ['Django', 'Backend', /csrfmiddlewaretoken|django/i],
            ['Ruby on Rails', 'Backend', /authenticity_token|rails/i],
            ['Cloudflare', 'CDN / Hosting', /cdnjs\.cloudflare\.com|cloudflareinsights|cloudflare\.com/i],
            ['jsDelivr', 'CDN / Hosting', /cdn\.jsdelivr\.net/i],
            ['unpkg', 'CDN / Hosting', /unpkg\.com/i],
            ['Netlify', 'CDN / Hosting', /netlify/i],
            ['Vercel', 'CDN / Hosting', /vercel|_vercel/i],
            ['Amazon S3', 'CDN / Hosting', /s3\.amazonaws\.com/i],
            ['CloudFront', 'CDN / Hosting', /cloudfront\.net/i],
            ['Google Analytics', 'Analytics', /googletagmanager|gtag\(|google-analytics\.com/i],
            ['Facebook Pixel', 'Analytics', /fbevents\.js|fbq\(/i],
            ['Hotjar', 'Analytics', /hotjar/i],
            ['Microsoft Clarity', 'Analytics', /clarity\.ms/i],
            ['Plausible', 'Analytics', /plausible\.io/i],
            ['Matomo', 'Analytics', /matomo|piwik/i],
            ['Google reCAPTCHA', 'Security', /recaptcha/i],
            ['hCaptcha', 'Security', /hcaptcha/i],
            ['Cloudflare Turnstile', 'Security', /turnstile/i],
            ['Sentry', 'Security', /sentry/i],
            ['Stripe', 'Payments', /js\.stripe\.com/i],
            ['PayPal', 'Payments', /paypal/i]
        ];

        function add(map, cat, name) {
            if (!map[cat]) map[cat] = [];
            if (!map[cat].includes(name)) map[cat].push(name);
        }

        function render(map) {
            const order = ['Frontend', 'CMS / Platform', 'Backend', 'CDN / Hosting', 'Email & DNS', 'Analytics', 'Security', 'Payments'];
            out.innerHTML = order.filter(cat => map[cat] && map[cat].length).map(cat =>
                `<div class="tech-group"><h4>${esc(cat)}</h4><div class="tech-chips">` +
                map[cat].map(n => `<span class="tech-chip">${esc(n)}</span>`).join('') +
                '</div></div>'
            ).join('');
        }

        function dnsFindings(host, dns, map) {
            const ns = (dns.ns || []).join(' ').toLowerCase();
            const mx = (dns.mx || []).join(' ').toLowerCase();
            const txt = (dns.txt || []).join(' ').toLowerCase();

            if (/cloudflare/.test(ns)) add(map, 'CDN / Hosting', 'Cloudflare DNS');
            else if (/awsdns/.test(ns)) add(map, 'CDN / Hosting', 'AWS Route 53');
            else if (/googledomains|google\.com/.test(ns)) add(map, 'CDN / Hosting', 'Google Cloud DNS');
            else if (/azure-dns/.test(ns)) add(map, 'CDN / Hosting', 'Azure DNS');
            else if (/nsone/.test(ns)) add(map, 'CDN / Hosting', 'NS1');
            else if (/domaincontrol\.com/.test(ns)) add(map, 'CDN / Hosting', 'GoDaddy DNS');

            if (/google\.com|googlemail/.test(mx)) add(map, 'Email & DNS', 'Google Workspace');
            else if (/outlook\.com|microsoft/.test(mx)) add(map, 'Email & DNS', 'Microsoft 365');
            else if (/zoho/.test(mx)) add(map, 'Email & DNS', 'Zoho Mail');
            else if (/yandex/.test(mx)) add(map, 'Email & DNS', 'Yandex Mail');
            else if (/pphosted|proofpoint/.test(mx)) add(map, 'Email & DNS', 'Proofpoint');
            else if (/mimecast/.test(mx)) add(map, 'Email & DNS', 'Mimecast');

            if (/google-site-verification/.test(txt)) add(map, 'Email & DNS', 'Google Search Console');
            if (/ms=ms\d+/.test(txt)) add(map, 'Email & DNS', 'Microsoft 365 verification');
            if (/v=spf1/.test(txt)) add(map, 'Email & DNS', 'SPF configured');
            if (/amazonses/.test(txt)) add(map, 'Email & DNS', 'Amazon SES');
            if (/sendgrid/.test(txt)) add(map, 'Email & DNS', 'SendGrid');
            if (/mailchimp/.test(txt)) add(map, 'Email & DNS', 'Mailchimp');
            if (dns.ns && dns.ns.length) add(map, 'Email & DNS', dns.ns.length + ' name servers');

            const h = host.toLowerCase();
            if (/\.github\.io$/.test(h)) add(map, 'CDN / Hosting', 'GitHub Pages');
            else if (/\.netlify\.app$/.test(h)) add(map, 'CDN / Hosting', 'Netlify');
            else if (/\.vercel\.app$/.test(h)) add(map, 'CDN / Hosting', 'Vercel');
            else if (/\.pages\.dev$/.test(h)) add(map, 'CDN / Hosting', 'Cloudflare Pages');
        }

        async function dnsRecords(host) {
            const q = type => fetchJSON(`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`, 10000)
                .catch(() => ({ Answer: [] }));
            const [ns, mx, txt] = await Promise.all([q('NS'), q('MX'), q('TXT')]);
            return {
                ns: (ns.Answer || []).map(r => r.data),
                mx: (mx.Answer || []).map(r => r.data.replace(/^\d+\s+/, '')),
                txt: (txt.Answer || []).map(r => r.data)
            };
        }

        async function fetchHtml(url) {
            const attempts = [
                url,
                'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(url),
                'https://api.allorigins.win/raw?url=' + encodeURIComponent(url),
                'https://corsproxy.io/?url=' + encodeURIComponent(url)
            ].map(src => fetchWithTimeout(src, {}, 12000).then(async res => {
                if (!res.ok) throw new Error('status ' + res.status);
                const text = await res.text();
                if (text && text.length > 200 && /<[a-z]/i.test(text)) return text;
                throw new Error('empty');
            }));
            try { return await Promise.any(attempts); } catch (e) { return ''; }
        }

        async function scan() {
            let raw = input.value.trim();
            if (!raw) return setMsg(msg, 'Enter a site URL.', 'err');
            if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
            let url;
            try { url = new URL(raw); } catch (e) { return setMsg(msg, 'That URL is not valid.', 'err'); }
            const host = url.hostname;

            busy(btn, true);
            out.innerHTML = '';
            setMsg(msg, 'Fetching page source and DNS records…');

            const map = {};
            try {
                const [html, dns] = await Promise.all([fetchHtml(url.toString()), dnsRecords(host)]);
                dnsFindings(host, dns, map);

                if (html) {
                    const generator = html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i);
                    if (generator) add(map, 'CMS / Platform', generator[1].slice(0, 40));
                    SIGNATURES.forEach(([name, cat, re]) => { if (re.test(html)) add(map, cat, name); });
                }

                const count = Object.values(map).reduce((n, arr) => n + arr.length, 0);
                render(map);
                if (!count) {
                    setMsg(msg, 'No signatures matched. The site may be a custom stack or behind a strict proxy.', '');
                } else if (!html) {
                    setMsg(msg, 'Page source could not be fetched (proxy blocked); showing DNS-only findings.', '');
                } else {
                    setMsg(msg, count + ' technology signal(s) detected. Results are indicative.', 'ok');
                }
            } catch (err) {
                setMsg(msg, 'Scan failed: ' + (err.message || err), 'err');
            } finally {
                busy(btn, false);
            }
        }

        btn.addEventListener('click', scan);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') scan(); });
    })();

    // ── Subdomain finder ────────────────────────────────────
    (function initSubdomains() {
        const input = $('subInput'), btn = $('subBtn'), out = $('subOut'), msg = $('subMsg'), bar = $('subBar');
        if (!input) return;
        const WORDS = [
            'www', 'mail', 'webmail', 'smtp', 'imap', 'pop', 'ftp', 'cpanel', 'whm', 'webdisk',
            'autodiscover', 'autoconfig', 'ns1', 'ns2', 'dns', 'vpn', 'remote', 'portal', 'admin',
            'administrator', 'api', 'app', 'apps', 'dev', 'development', 'staging', 'stage', 'test',
            'testing', 'beta', 'demo', 'blog', 'shop', 'store', 'cdn', 'static', 'assets', 'img',
            'images', 'media', 'video', 'download', 'files', 'docs', 'wiki', 'support', 'help',
            'status', 'git', 'gitlab', 'jenkins', 'ci', 'build', 'db', 'sql', 'mysql', 'mongo',
            'redis', 'backup', 'old', 'new', 'm', 'mobile', 'secure', 'login', 'sso', 'auth', 'mx'
        ];

        async function resolve(host, type) {
            try {
                const d = await fetchJSON(`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`, 8000);
                return (d.Answer || []).filter(r => r.type === 1).map(r => r.data);
            } catch (e) {
                return [];
            }
        }

        async function go() {
            const domain = hostOnly(input.value);
            if (!domain || !domain.includes('.')) return setMsg(msg, 'Enter a root domain like example.com.', 'err');

            busy(btn, true);
            out.innerHTML = '';
            if (bar) bar.style.width = '0';
            setMsg(msg, 'Checking for wildcard DNS…');

            try {
                const wildcard = await resolve('x9f3k2q.' + domain, 'A');
                const found = [];
                let done = 0;
                const queue = WORDS.slice();

                async function worker() {
                    while (queue.length) {
                        const word = queue.shift();
                        const ips = await resolve(word + '.' + domain, 'A');
                        if (ips.length) found.push({ host: word + '.' + domain, ips });
                        done++;
                        if (bar) bar.style.width = Math.round((done / WORDS.length) * 100) + '%';
                        setMsg(msg, `Resolved ${done}/${WORDS.length} hostnames…`);
                        await new Promise(r => setTimeout(r, 40));
                    }
                }

                await Promise.all([worker(), worker(), worker(), worker()]);
                found.sort((a, b) => a.host.localeCompare(b.host));

                if (found.length) {
                    out.innerHTML = '<table class="dns-table"><thead><tr><th>Host</th><th>IPv4</th></tr></thead><tbody>' +
                        found.map(f => `<tr><td>${esc(f.host)}</td><td>${esc(f.ips.join(', '))}</td></tr>`).join('') +
                        '</tbody></table>';
                }

                if (wildcard.length) {
                    setMsg(msg, `Wildcard DNS detected (*.${domain} → ${wildcard[0]}). Results may include wildcard answers and need verification.`, 'err');
                } else if (found.length) {
                    setMsg(msg, `${found.length} hostname(s) responded. Passive sources such as certificate transparency can reveal more.`, 'ok');
                } else {
                    setMsg(msg, 'No common subdomains resolved. Try a passive source for deeper coverage.', '');
                }
            } finally {
                busy(btn, false);
            }
        }

        btn.addEventListener('click', go);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    })();

    // ── JWT decoder ─────────────────────────────────────────
    (function initJwt() {
        const input = $('jwtInput'), btn = $('jwtBtn'), clear = $('jwtClear'), out = $('jwtOut'), msg = $('jwtMsg');
        if (!input) return;

        function b64url(s) {
            let v = s.replace(/-/g, '+').replace(/_/g, '/');
            while (v.length % 4) v += '=';
            const bin = atob(v);
            return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
        }

        function block(title, obj) {
            return `<div class="jwt-block"><h4>${esc(title)}</h4><pre>${esc(JSON.stringify(obj, null, 2))}</pre></div>`;
        }

        function decode() {
            const token = input.value.trim();
            out.innerHTML = '';
            if (!token) return setMsg(msg, 'Paste a JWT first.', 'err');
            const parts = token.split('.');
            if (parts.length < 2) return setMsg(msg, 'This does not look like a JWT.', 'err');

            try {
                const header = JSON.parse(b64url(parts[0]));
                const payload = JSON.parse(b64url(parts[1]));
                let status = '';
                if (payload.exp) {
                    const exp = new Date(payload.exp * 1000);
                    const expired = Date.now() >= payload.exp * 1000;
                    status = `<span class="jwt-status ${expired ? 'expired' : 'valid'}">${expired ? 'Expired' : 'Valid until'} ${esc(exp.toLocaleString())}</span>`;
                }
                out.innerHTML = status + block('Header', header) + block('Payload', payload) +
                    (parts[2] ? `<p class="tool-note">Signature present (${esc(parts[2].slice(0, 12))}…). It has not been verified.</p>` : '<p class="tool-note">No signature segment.</p>');
                setMsg(msg, 'Decoded locally. Never treat an unverified token as trusted.', 'ok');
            } catch (err) {
                setMsg(msg, 'Could not decode this token: invalid base64url or JSON.', 'err');
            }
        }

        btn.addEventListener('click', decode);
        if (clear) clear.addEventListener('click', () => { input.value = ''; out.innerHTML = ''; setMsg(msg, ''); });
    })();

    // ── AES encrypt / decrypt ───────────────────────────────
    (function initAes() {
        const input = $('aesInput'), output = $('aesOutput'), pw = $('aesPassword'), msg = $('aesMsg');
        const encBtn = $('aesEncrypt'), decBtn = $('aesDecrypt'), copyBtn = $('aesCopy');
        if (!input) return;

        const enc = new TextEncoder();
        const dec = new TextDecoder();
        const ITER = 150000;

        const toB64 = bytes => {
            let bin = '';
            for (const b of bytes) bin += String.fromCharCode(b);
            return btoa(bin);
        };
        const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

        async function deriveKey(password, salt) {
            const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
            return crypto.subtle.deriveKey(
                { name: 'PBKDF2', salt, iterations: ITER, hash: 'SHA-256' },
                base,
                { name: 'AES-GCM', length: 256 },
                false,
                ['encrypt', 'decrypt']
            );
        }

        async function encrypt() {
            const text = input.value;
            const password = pw.value;
            if (!text) return setMsg(msg, 'Enter text to encrypt.', 'err');
            if (!password) return setMsg(msg, 'Enter a password.', 'err');
            if (!crypto.subtle) return setMsg(msg, 'Web Crypto is unavailable in this context.', 'err');
            try {
                const salt = crypto.getRandomValues(new Uint8Array(16));
                const iv = crypto.getRandomValues(new Uint8Array(12));
                const key = await deriveKey(password, salt);
                const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text));
                output.value = `v1:${toB64(salt)}:${toB64(iv)}:${toB64(new Uint8Array(ct))}`;
                setMsg(msg, 'Encrypted. Store the payload and password separately.', 'ok');
            } catch (err) {
                setMsg(msg, 'Encryption failed: ' + (err.message || err), 'err');
            }
        }

        async function decrypt() {
            const payload = input.value.trim();
            const password = pw.value;
            if (!payload) return setMsg(msg, 'Paste a v1:… payload to decrypt.', 'err');
            if (!password) return setMsg(msg, 'Enter the password used to encrypt.', 'err');
            try {
                const parts = payload.split(':');
                if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Unrecognized payload format');
                const salt = fromB64(parts[1]);
                const iv = fromB64(parts[2]);
                const ct = fromB64(parts[3]);
                const key = await deriveKey(password, salt);
                const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
                output.value = dec.decode(plain);
                setMsg(msg, 'Decrypted successfully.', 'ok');
            } catch (err) {
                setMsg(msg, 'Decryption failed — wrong password or corrupted payload.', 'err');
            }
        }

        encBtn.addEventListener('click', encrypt);
        decBtn.addEventListener('click', decrypt);
        if (copyBtn) copyBtn.addEventListener('click', () => copyText(output.value));
    })();


    // ════════════════════════════════════════════════════════
    //  TOOLBOX v2 — recon, OSINT, ciphers, developer utilities
    // ════════════════════════════════════════════════════════

    // ── Shared helpers ──────────────────────────────────────
    async function doh(name, type) {
        const url = `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
        const res = await fetchWithTimeout(url, { headers: { Accept: 'application/dns-json' } }, 10000);
        if (!res.ok) throw httpError(res);
        return res.json();
    }

    // ── Sandbox runners: Wandbox first, Piston fallback ─────
    const WANDBOX_PREF = {
        javascript: [/^nodejs-\d/],
        typescript: [/^typescript-\d/],
        python: [/^cpython-3\.\d+\.\d+$/],
        java: [/^openjdk-jdk-\d/],
        c: [/^gcc-\d+\.\d+\.\d+-c$/],
        cpp: [/^gcc-\d+\.\d+\.\d+$/],
        csharp: [/^mono-\d/],
        go: [/^go-\d/],
        rust: [/^rust-\d/],
        php: [/^php-\d/],
        ruby: [/^ruby-\d/],
        swift: [/^swift-\d/],
        bash: [/^bash$/],
        lua: [/^lua-\d/],
        perl: [/^perl-\d/],
        r: [/^r-\d/],
        haskell: [/^ghc-\d/],
        elixir: [/^elixir-\d/],
        scala: [/^scala-3/],
        pascal: [/^fpc-\d/],
        groovy: [/^groovy-\d/],
        nim: [/^nim-\d/],
        sql: [/^sqlite-3/]
    };
    let wandboxCompilers = null;

    async function wandboxCompiler(language) {
        const prefs = WANDBOX_PREF[language];
        if (!prefs) return null;
        if (!wandboxCompilers) {
            try {
                const res = await fetchWithTimeout('https://wandbox.org/api/list.json', { headers: { Accept: 'application/json' } }, 12000);
                const list = await res.json();
                wandboxCompilers = Array.isArray(list) ? list.map(c => c.name) : [];
            } catch (e) {
                wandboxCompilers = [];
            }
        }
        for (const re of prefs) {
            const hit = wandboxCompilers.find(n => re.test(n));
            if (hit) return hit;
        }
        return null;
    }

    const PISTON_LANG = { cpp: 'c++' };
    const PISTON_FILE = {
        java: 'Main.java', csharp: 'main.cs', c: 'main.c', cpp: 'main.cpp',
        go: 'main.go', rust: 'main.rs', swift: 'main.swift', kotlin: 'main.kt',
        pascal: 'main.pas', haskell: 'main.hs', scala: 'Main.scala', dart: 'main.dart'
    };

    async function pistonRunRaw(language, code) {
        const lang = PISTON_LANG[language] || language;
        const name = PISTON_FILE[language] || 'main';
        const res = await fetchWithTimeout('https://emkc.org/api/v2/piston/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                language: lang,
                version: '*',
                files: [{ name, content: code }],
                compile_timeout: 10000,
                run_timeout: 8000
            })
        }, 20000);
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error((data && data.message) || ('Sandbox HTTP ' + res.status));
        return { backend: 'piston', data };
    }

    async function pistonRun(language, code) {
        const compiler = await wandboxCompiler(language);
        if (compiler) {
            const res = await fetchWithTimeout('https://wandbox.org/api/compile.json', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ compiler, code })
            }, 30000);
            const data = await res.json().catch(() => null);
            if (!res.ok || !data) throw new Error((data && data.error) || ('Wandbox HTTP ' + res.status));
            return { backend: 'wandbox', data };
        }
        return pistonRunRaw(language, code);
    }

    function pistonText(result) {
        if (result && result.backend === 'wandbox') {
            const d = result.data || {};
            const parts = [];
            if (d.compiler_error) parts.push('[compile error]\n' + d.compiler_error);
            else if (d.compiler_output && !d.program_output) parts.push('[compiler]\n' + d.compiler_output);
            if (d.program_output) parts.push(d.program_output);
            if (d.program_error) parts.push('[stderr]\n' + d.program_error);
            const exit = d.status === '0' ? '0' : (d.status || '?');
            parts.push('[exit ' + exit + ']');
            return parts.join('\n').trim() || '(no output)';
        }
        const data = result && result.data ? result.data : result;
        const parts = [];
        if (data.compile && (data.compile.stdout || data.compile.stderr || data.compile.output)) {
            if (data.compile.output && !data.compile.stdout && !data.compile.stderr) {
                parts.push('[compile]\n' + data.compile.output);
            }
            if (data.compile.stdout) parts.push('[compile stdout]\n' + data.compile.stdout);
            if (data.compile.stderr) parts.push('[compile stderr]\n' + data.compile.stderr);
        }
        if (data.run) {
            if (data.run.stdout) parts.push(data.run.stdout);
            if (data.run.stderr) parts.push('[stderr]\n' + data.run.stderr);
            parts.push('[exit ' + data.run.code + ']');
        }
        return parts.join('\n').trim() || '(no output)';
    }

    function linkPill(label, url, icon) {
        return `<a class="pill-link" href="${esc(url)}" target="_blank" rel="noopener">
            <i class="fas ${icon || 'fa-arrow-up-right-from-square'}"></i>${esc(label)}</a>`;
    }

    function osintItem(name, url, opts) {
        const o = opts || {};
        return `<a class="osint-item" href="${esc(url)}" target="_blank" rel="noopener">
            <span class="oi-icon"><i class="${o.brand ? 'fab' : 'fas'} ${o.icon || 'fa-link'}"></i></span>
            <span class="oi-body"><span class="oi-name">${esc(name)}</span>
            <span class="oi-sub">${esc(o.sub || 'Open profile')}</span></span>
            ${o.badge ? `<span class="oi-badge ${o.badgeClass || ''}">${esc(o.badge)}</span>` : '<i class="fas fa-arrow-up-right-from-square oi-go"></i>'}
        </a>`;
    }

    // ── IP / host geolocation ───────────────────────────────
    (function initIpLookup() {
        const input = $('ipLookInput'), btn = $('ipLookBtn'), out = $('ipLookOut'), msg = $('ipLookMsg');
        if (!btn) return;
        async function run() {
            const q = input.value.trim();
            if (!q) return setMsg(msg, 'Enter an IP address or hostname.', 'err');
            busy(btn, true);
            setMsg(msg, 'Looking up…');
            try {
                const d = await fetchJSON('https://ipwho.is/' + encodeURIComponent(q));
                if (!d.success) throw new Error(d.message || 'Lookup failed');
                kv(out, [
                    ['IP', d.ip, 1],
                    ['Type', d.type],
                    ['Continent', d.continent],
                    ['Country', `${d.country} ${d.flag && d.flag.emoji ? d.flag.emoji : ''} (${d.country_code || ''})`],
                    ['Region', d.region],
                    ['City', d.city],
                    ['Postal', d.postal],
                    ['Coordinates', d.latitude + ', ' + d.longitude],
                    ['ISP', d.connection && d.connection.isp, 1],
                    ['Organisation', d.connection && d.connection.org],
                    ['ASN', d.connection && d.connection.asn],
                    ['Timezone', d.timezone && d.timezone.id],
                    ['Local time', d.timezone && d.timezone.current_time],
                    ['Map', `https://www.google.com/maps?q=${d.latitude},${d.longitude}`]
                ]);
                setMsg(msg, 'Indicative geolocation — VPNs and mobile carriers distort results.', 'ok');
            } catch (err) {
                setMsg(msg, 'Lookup failed: ' + (err.message || err), 'err');
            } finally { busy(btn, false); }
        }
        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    })();

    // ── SSL / certificate transparency ──────────────────────
    (function initSsl() {
        const input = $('sslInput'), btn = $('sslBtn'), out = $('sslOut'), sum = $('sslSummary'), msg = $('sslMsg');
        if (!btn) return;
        async function run() {
            const host = hostOnly(input.value);
            if (!host) return setMsg(msg, 'Enter a domain.', 'err');
            busy(btn, true);
            setMsg(msg, 'Querying certificate-transparency logs…');
            out.innerHTML = ''; sum.innerHTML = '';
            try {
                const url = `https://crt.sh/?q=${encodeURIComponent('%25.' + host)}&output=json&exclude=expired&deduplicate=Y`;
                const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 25000);
                if (!res.ok) throw httpError(res);
                const rows = await res.json();
                if (!Array.isArray(rows) || !rows.length) {
                    setMsg(msg, 'No public certificates found.', 'warn');
                    return;
                }
                const names = new Set();
                rows.forEach(r => String(r.name_value || '').split(/\n/).forEach(n => { if (n) names.add(n.replace(/^\*\./, 'wildcard.')); }));
                const sorted = rows.slice().sort((a, b) => new Date(b.not_after) - new Date(a.not_after));
                kv(sum, [
                    ['Matched certificates', rows.length, 1],
                    ['Unique names', names.size, 1],
                    ['Newest expiry', new Date(sorted[0].not_after).toLocaleDateString()],
                    ['Oldest expiry', new Date(sorted[sorted.length - 1].not_after).toLocaleDateString()]
                ]);
                const show = sorted.slice(0, 60);
                out.innerHTML = `<table class="dns-table"><thead><tr><th>Name</th><th>Issuer</th><th>Valid from</th><th>Valid to</th></tr></thead><tbody>${
                    show.map(r => `<tr><td>${esc(String(r.name_value || '').split('\n')[0])}</td>
                        <td>${esc(String(r.issuer_name || '').replace(/^.*?O=/, '').split(',')[0])}</td>
                        <td>${esc(new Date(r.not_before).toLocaleDateString())}</td>
                        <td>${esc(new Date(r.not_after).toLocaleDateString())}</td></tr>`).join('')
                }</tbody></table>`;
                setMsg(msg, rows.length > show.length ? `Showing the ${show.length} newest of ${rows.length} results.` : 'Certificate records loaded.', 'ok');
            } catch (err) {
                setMsg(msg, 'Certificate lookup failed: ' + (err.message || err), 'err');
            } finally { busy(btn, false); }
        }
        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    })();

    // ── HTTP headers + security score ───────────────────────
    (function initHeaders() {
        const input = $('headersInput'), btn = $('headersBtn'), out = $('headersOut'), score = $('headersScore'), msg = $('headersMsg');
        if (!btn) return;
        const CHECKS = [
            ['strict-transport-security', 'HSTS'],
            ['content-security-policy', 'CSP'],
            ['x-frame-options', 'Frame options'],
            ['x-content-type-options', 'No-sniff'],
            ['referrer-policy', 'Referrer policy'],
            ['permissions-policy', 'Permissions policy']
        ];
        async function run() {
            const host = hostOnly(input.value);
            if (!host) return setMsg(msg, 'Enter a URL or domain.', 'err');
            busy(btn, true);
            setMsg(msg, 'Fetching headers…');
            out.innerHTML = ''; score.innerHTML = '';
            try {
                const res = await fetchWithTimeout(`https://api.hackertarget.com/httpheaders/?q=${encodeURIComponent(host)}`, {}, 15000);
                const text = (await res.text()).trim();
                if (!text || /error|exceeded|invalid/i.test(text) && !text.includes(':')) {
                    throw new Error(text.split('\n')[0].slice(0, 120));
                }
                const pairs = [];
                text.split(/\r?\n/).forEach(line => {
                    const i = line.indexOf(':');
                    if (i > 0) pairs.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
                });
                if (!pairs.length) throw new Error('No headers parsed');
                const map = Object.fromEntries(pairs.map(p => [p[0].toLowerCase(), p[1]]));
                let present = 0;
                score.innerHTML = CHECKS.map(([h, label]) => {
                    const ok = !!map[h] || (h === 'x-frame-options' && /frame-ancestors/i.test(map['content-security-policy'] || ''));
                    if (ok) present++;
                    return `<span class="score-pill ${ok ? 'ok' : 'missing'}"><i class="fas ${ok ? 'fa-check' : 'fa-xmark'}"></i>${label}</span>`;
                }).join('') + `<span class="score-pill total">${present}/${CHECKS.length} protections</span>`;
                out.innerHTML = `<table class="dns-table"><thead><tr><th>Header</th><th>Value</th></tr></thead><tbody>${
                    pairs.map(([k, v]) => `<tr><td class="type">${esc(k)}</td><td style="word-break:break-all;">${esc(v)}</td></tr>`).join('')
                }</tbody></table>`;
                setMsg(msg, present >= 5 ? 'Strong baseline. Verify values manually — presence alone is not enough.' : 'Some common protections are missing.', present >= 5 ? 'ok' : 'warn');
            } catch (err) {
                setMsg(msg, 'Header check failed (public API limits or blocked host): ' + (err.message || err), 'err');
            } finally { busy(btn, false); }
        }
        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    })();

    // ── Wayback machine ─────────────────────────────────────
    (function initWayback() {
        const input = $('wbInput'), btn = $('wbBtn'), out = $('wbOut'), list = $('wbList'), msg = $('wbMsg');
        if (!btn) return;
        async function run() {
            const host = hostOnly(input.value);
            if (!host) return setMsg(msg, 'Enter a domain.', 'err');
            busy(btn, true);
            setMsg(msg, 'Checking the Internet Archive…');
            out.innerHTML = ''; list.innerHTML = '';
            try {
                const avail = await fetchJSON('https://archive.org/wayback/available?url=' + encodeURIComponent(host));
                const snap = avail && avail.archived_snapshots && avail.archived_snapshots.closest;
                kv(out, [
                    ['Archived', snap ? 'Yes' : 'No snapshot found', 1],
                    ['Closest snapshot', snap ? new Date(snap.timestamp.replace(/(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/, '$1-$2-$3T$4:$5:$6Z')).toLocaleString() : '—'],
                    ['Snapshot URL', snap ? snap.url : '—', 1]
                ]);
                try {
                    const cdx = await fetchJSON(`https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(host)}&output=json&limit=25&filter=statuscode:200&collapse=timestamp:6&fl=timestamp,original,statuscode,mimetype`);
                    const rows = (cdx || []).slice(1);
                    if (rows.length) {
                        list.innerHTML = `<table class="dns-table"><thead><tr><th>Captured</th><th>URL</th><th>Type</th></tr></thead><tbody>${
                            rows.map(r => `<tr><td>${esc(r[0].replace(/(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/, '$1-$2-$3 $4:$5'))}</td>
                                <td><a href="https://web.archive.org/web/${esc(r[0])}/${esc(r[1])}" target="_blank" rel="noopener">${esc(r[1])}</a></td>
                                <td>${esc(r[3] || r[2])}</td></tr>`).join('')
                        }</tbody></table>`;
                    }
                } catch (e) { /* CDX blocked — availability still useful */ }
                setMsg(msg, snap ? 'Open the snapshot above to view the archived page.' : 'The archive has no capture for this URL.', snap ? 'ok' : 'warn');
            } catch (err) {
                setMsg(msg, 'Archive lookup failed: ' + (err.message || err), 'err');
            } finally { busy(btn, false); }
        }
        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    })();

    // ── Username recon ──────────────────────────────────────
    (function initUsername() {
        const input = $('unInput'), btn = $('unBtn'), copyBtn = $('unCopy'), out = $('unOut'), msg = $('unMsg');
        if (!btn) return;
        const BRANDS = new Set(['fa-github','fa-gitlab','fa-reddit-alien','fa-twitter','fa-instagram','fa-facebook-f','fa-tiktok','fa-telegram','fa-youtube','fa-twitch','fa-pinterest','fa-medium','fa-steam','fa-stack-overflow','fa-dev','fa-behance','fa-dribbble','fa-soundcloud','fa-spotify','fa-docker','fa-npm','fa-python']);
        const SITES = [
            ['GitHub', 'fa-github', 'github', u => `https://github.com/${u}`, 'github'],
            ['GitLab', 'fa-gitlab', 'gitlab', u => `https://gitlab.com/${u}`, 'gitlab'],
            ['Reddit', 'fa-reddit-alien', 'reddit', u => `https://www.reddit.com/user/${u}`],
            ['X / Twitter', 'fa-twitter', 'twitter', u => `https://x.com/${u}`],
            ['Instagram', 'fa-instagram', 'instagram', u => `https://instagram.com/${u}`],
            ['Facebook', 'fa-facebook-f', 'facebook', u => `https://facebook.com/${u}`],
            ['TikTok', 'fa-tiktok', 'tiktok', u => `https://tiktok.com/@${u}`],
            ['Telegram', 'fa-telegram', 'telegram', u => `https://t.me/${u}`],
            ['YouTube', 'fa-youtube', 'youtube', u => `https://youtube.com/@${u}`],
            ['Twitch', 'fa-twitch', 'twitch', u => `https://twitch.tv/${u}`],
            ['Pinterest', 'fa-pinterest', 'pinterest', u => `https://pinterest.com/${u}`],
            ['Medium', 'fa-medium', 'medium', u => `https://medium.com/@${u}`],
            ['Keybase', 'fa-key', 'keybase', u => `https://keybase.io/${u}`],
            ['Steam', 'fa-steam', 'steam', u => `https://steamcommunity.com/id/${u}`],
            ['Roblox', 'fa-gamepad', 'roblox', u => `https://www.roblox.com/user.aspx?username=${u}`],
            ['Kaggle', 'fa-chart-line', 'kaggle', u => `https://kaggle.com/${u}`],
            ['HackerOne', 'fa-user-secret', 'hackerone', u => `https://hackerone.com/${u}`],
            ['Bugcrowd', 'fa-bug', 'bugcrowd', u => `https://bugcrowd.com/${u}`],
            ['TryHackMe', 'fa-shield-halved', 'tryhackme', u => `https://tryhackme.com/p/${u}`],
            ['Hack The Box', 'fa-cube', 'hackthebox', u => `https://app.hackthebox.com/users/${u}`],
            ['LeetCode', 'fa-code', 'leetcode', u => `https://leetcode.com/${u}`],
            ['Codeforces', 'fa-code-branch', 'codeforces', u => `https://codeforces.com/profile/${u}`],
            ['Stack Overflow', 'fa-stack-overflow', 'stackoverflow', u => `https://stackoverflow.com/users/filter?search=${u}`],
            ['DEV', 'fa-dev', 'dev', u => `https://dev.to/${u}`],
            ['Behance', 'fa-behance', 'behance', u => `https://behance.net/${u}`],
            ['Dribbble', 'fa-dribbble', 'dribbble', u => `https://dribbble.com/${u}`],
            ['SoundCloud', 'fa-soundcloud', 'soundcloud', u => `https://soundcloud.com/${u}`],
            ['Spotify', 'fa-spotify', 'spotify', u => `https://open.spotify.com/user/${u}`],
            ['Docker Hub', 'fa-docker', 'docker', u => `https://hub.docker.com/u/${u}`],
            ['npm', 'fa-npm', 'npm', u => `https://www.npmjs.com/~${u}`],
            ['PyPI', 'fa-python', 'python', u => `https://pypi.org/user/${u}`]
        ];
        let built = [];

        async function run() {
            const u = input.value.trim().replace(/^@/, '').replace(/[^a-zA-Z0-9._-]/g, '');
            if (!u) return setMsg(msg, 'Enter a username.', 'err');
            built = SITES.map(s => ({ name: s[0], url: s[3](u) }));
            out.innerHTML = SITES.map(s => osintItem(s[0], s[3](u), { icon: s[1], brand: BRANDS.has(s[1]) })).join('');
            setMsg(msg, 'Checking GitHub live…');
            try {
                const gh = await fetchJSON('https://api.github.com/users/' + encodeURIComponent(u));
                if (gh && gh.login) {
                    const item = out.querySelector('.osint-item');
                    if (item) item.insertAdjacentHTML('beforeend', `<span class="oi-badge found">Found</span>`);
                    setMsg(msg, `GitHub: ${gh.name || gh.login} · ${gh.public_repos} public repos.`, 'ok');
                }
            } catch (e) {
                setMsg(msg, 'Profile map built. GitHub check unavailable or user not found.', 'warn');
            }
        }
        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
        copyBtn.addEventListener('click', () => {
            if (!built.length) return setMsg(msg, 'Build the map first.', 'warn');
            copyText(built.map(b => `${b.name}: ${b.url}`).join('\n'));
            setMsg(msg, 'Links copied.', 'ok');
        });
    })();

    // ── Email recon ─────────────────────────────────────────
    (function initEmail() {
        const input = $('emInput'), btn = $('emBtn'), out = $('emOut'), links = $('emLinks'), msg = $('emMsg');
        if (!btn) return;
        async function run() {
            const email = input.value.trim();
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setMsg(msg, 'Enter a valid email address.', 'err');
            busy(btn, true);
            setMsg(msg, 'Investigating…');
            out.innerHTML = ''; links.innerHTML = '';
            const local = email.split('@')[0], domain = email.split('@')[1].toLowerCase();
            const hash = window.md5 ? md5(email.toLowerCase()) : '';
            const rows = [
                ['Address', email, 1],
                ['Local part', local],
                ['Domain', domain],
                ['Gravatar hash', hash || 'md5 library blocked', 1],
                ['Gravatar avatar', hash ? `https://www.gravatar.com/avatar/${hash}?d=404&s=160` : '—', 1]
            ];
            try {
                const mx = await doh(domain, 'MX');
                const records = (mx.Answer || []).map(a => a.data).join(' · ') || 'No MX records (domain may not accept mail)';
                rows.push(['MX records', records, 1]);
                const txt = await doh(domain, 'TXT');
                const spf = (txt.Answer || []).map(a => a.data).find(d => /v=spf1/i.test(d));
                rows.push(['SPF', spf || 'Not found']);
                setMsg(msg, 'Email intel built. Treat every hit as a lead and verify manually.', 'ok');
            } catch (e) {
                setMsg(msg, 'Built with partial DNS info (lookup limited).', 'warn');
            }
            kv(out, rows);
            links.innerHTML = [
                ['Gravatar', 'https://gravatar.com/site/check/', 'fa-user-circle'],
                ['Have I Been Pwned', 'https://haveibeenpwned.com/account/' + encodeURIComponent(email), 'fa-shield-halved'],
                ['Google search', 'https://www.google.com/search?q=' + encodeURIComponent('"' + email + '"'), 'fa-magnifying-glass'],
                ['Bing search', 'https://www.bing.com/search?q=' + encodeURIComponent('"' + email + '"'), 'fa-magnifying-glass'],
                ['Epieos', 'https://epieos.com/?q=' + encodeURIComponent(email), 'fa-magnifying-glass-chart'],
                ['Hunter.io', 'https://hunter.io/email-verifier/' + encodeURIComponent(email), 'fa-crosshairs'],
                ['Have I Been Sold', 'https://haveibeensold.app/', 'fa-database'],
                ['IntelX', 'https://intelx.io/', 'fa-magnifying-glass'],
                ['DeHashed', 'https://www.dehashed.com/', 'fa-lock-open']
            ].map(l => linkPill(l[0], l[1], l[2])).join('');
            busy(btn, false);
        }
        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    })();

    // ── Phone recon ─────────────────────────────────────────
    (function initPhone() {
        const input = $('phInput'), btn = $('phBtn'), out = $('phOut'), links = $('phLinks'), msg = $('phMsg');
        if (!btn) return;
        const DIAL = {
            '880': ['Bangladesh', 'BD'], '91': ['India', 'IN'], '92': ['Pakistan', 'PK'], '94': ['Sri Lanka', 'LK'],
            '971': ['UAE', 'AE'], '966': ['Saudi Arabia', 'SA'], '974': ['Qatar', 'QA'], '965': ['Kuwait', 'KW'],
            '973': ['Bahrain', 'BH'], '968': ['Oman', 'OM'], '90': ['Türkiye', 'TR'], '44': ['United Kingdom', 'GB'],
            '1': ['United States / Canada', 'US'], '61': ['Australia', 'AU'], '64': ['New Zealand', 'NZ'],
            '81': ['Japan', 'JP'], '82': ['South Korea', 'KR'], '86': ['China', 'CN'], '65': ['Singapore', 'SG'],
            '60': ['Malaysia', 'MY'], '62': ['Indonesia', 'ID'], '63': ['Philippines', 'PH'], '66': ['Thailand', 'TH'],
            '84': ['Vietnam', 'VN'], '49': ['Germany', 'DE'], '33': ['France', 'FR'], '39': ['Italy', 'IT'],
            '34': ['Spain', 'ES'], '31': ['Netherlands', 'NL'], '32': ['Belgium', 'BE'], '41': ['Switzerland', 'CH'],
            '46': ['Sweden', 'SE'], '47': ['Norway', 'NO'], '45': ['Denmark', 'DK'], '358': ['Finland', 'FI'],
            '48': ['Poland', 'PL'], '7': ['Russia / Kazakhstan', 'RU'], '27': ['South Africa', 'ZA'],
            '20': ['Egypt', 'EG'], '234': ['Nigeria', 'NG'], '254': ['Kenya', 'KE'], '55': ['Brazil', 'BR'],
            '52': ['Mexico', 'MX'], '54': ['Argentina', 'AR'], '56': ['Chile', 'CL'], '57': ['Colombia', 'CO']
        };
        const flag = iso => iso ? String.fromCodePoint(...[...iso].map(c => 127397 + c.charCodeAt(0))) : '';

        function parse(raw) {
            let digits = raw.replace(/\D/g, '');
            if (digits.startsWith('00')) digits = digits.slice(2);
            else if (digits.startsWith('0') && digits.length === 11) digits = '880' + digits.slice(1);
            let cc = '', info = null;
            for (let len = 3; len >= 1; len--) {
                const p = digits.slice(0, len);
                if (DIAL[p] && digits.length >= len + 6) { cc = p; info = DIAL[p]; break; }
            }
            return { digits, cc, info, national: cc ? digits.slice(cc.length) : digits };
        }

        function run() {
            const raw = input.value.trim();
            if (!raw) return setMsg(msg, 'Enter a phone number.', 'err');
            const p = parse(raw);
            if (!p.cc) return setMsg(msg, 'Could not infer a country code. Use international format (+880…).', 'warn');
            const e164 = '+' + p.digits;
            const pretty = `${e164.slice(0, p.cc.length + 1)} ${p.national.replace(/(\d{3,4})(?=\d)/g, '$1 ')}`.trim();
            kv(out, [
                ['Input', raw],
                ['E.164', e164, 1],
                ['Formatted', pretty, 1],
                ['Country code', '+' + p.cc],
                ['Country', `${p.info[1]} ${flag(p.info[1])} ${p.info[0]}`, 1],
                ['National number', p.national],
                ['Digits', String(p.digits.length)],
                ['WhatsApp', `https://wa.me/${p.digits}`, 1]
            ]);
            const enc = encodeURIComponent(e164);
            links.innerHTML = [
                ['Truecaller', 'https://www.truecaller.com/search/bd/' + encodeURIComponent(p.national), 'fa-address-card'],
                ['Sync.me', 'https://sync.me/search/?number=' + enc, 'fa-address-book'],
                ['NumLookup', 'https://www.numlookup.com/?number=' + enc, 'fa-phone'],
                ['Whitepages', 'https://www.whitepages.com/phone/' + encodeURIComponent(p.digits), 'fa-book'],
                ['Google', 'https://www.google.com/search?q=' + encodeURIComponent('"' + pretty + '"'), 'fa-magnifying-glass'],
                ['Bing', 'https://www.bing.com/search?q=' + encodeURIComponent('"' + pretty + '"'), 'fa-magnifying-glass']
            ].map(l => linkPill(l[0], l[1], l[2])).join('');
            setMsg(msg, 'Number parsed locally. Caller-ID hits are frequently wrong — verify before acting.', 'ok');
        }
        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    })();

    // ── Breach check (HIBP) ─────────────────────────────────
    (function initBreach() {
        const input = $('brEmail'), key = $('brKey'), btn = $('brBtn'), out = $('brOut'), msg = $('brMsg');
        const typeSel = $('brType'), sites = $('brSites');
        const pw = $('brPw'), pwBtn = $('brPwBtn'), pwMsg = $('brPwMsg');
        if (!btn) return;
        key.value = localStorage.getItem('sh_hibp_key') || '';

        const PLACEHOLDER = {
            email: 'name@example.com',
            username: 'username',
            phone: '+8801575382663'
        };
        typeSel.addEventListener('change', () => {
            input.placeholder = PLACEHOLDER[typeSel.value] || '';
            input.value = '';
            out.innerHTML = '';
            sites.innerHTML = '';
            setMsg(msg, '');
        });

        function breachTable(rows) {
            return `<table class="dns-table"><thead><tr><th>Source</th><th>Found</th><th>Detail</th></tr></thead><tbody>${
                rows.map(r => `<tr><td>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.source)}</a>` : esc(r.source)}</td>
                    <td>${r.found ? '<span class="oi-badge found">Yes</span>' : '<span class="oi-badge">No</span>'}</td>
                    <td>${esc(r.detail || '')}</td></tr>`).join('')
            }</tbody></table>`;
        }

        async function checkEmail(addr, apiKey) {
            sites.innerHTML = '';
            setMsg(msg, 'Checking in-site sources…');
            const rows = [];

            try {
                const res = await fetchWithTimeout(
                    'https://api.xposedornot.com/v1/check-email/' + encodeURIComponent(addr), {}, 12000);
                if (res.ok) {
                    const data = await res.json().catch(() => null);
                    const raw = data && Array.isArray(data.breaches) ? data.breaches : [];
                    const list = raw.flat().filter(x => typeof x === 'string' && x);
                    rows.push({
                        source: 'XposedOrNot',
                        url: 'https://xposedornot.com/',
                        found: list.length > 0,
                        detail: list.length
                            ? list.slice(0, 12).join(', ') + (list.length > 12 ? ` +${list.length - 12} more` : '')
                            : 'Not present in the XposedOrNot corpus'
                    });
                } else {
                    rows.push({ source: 'XposedOrNot', url: 'https://xposedornot.com/', found: false, detail: 'Lookup unavailable (HTTP ' + res.status + ')' });
                }
            } catch (e) {
                rows.push({ source: 'XposedOrNot', url: 'https://xposedornot.com/', found: false, detail: 'Network/CORS blocked' });
            }

            const local = addr.split('@')[0];
            if (local) {
                rows.push({ source: 'Gravatar', url: 'https://gravatar.com/site/check/', found: false, detail: 'Use the linked checker for this address' });
            }
            sites.innerHTML = breachTable(rows);

            if (!apiKey) {
                out.innerHTML = `<div class="pill-links" style="padding:.6rem;">
                    ${linkPill('Have I Been Pwned', 'https://haveibeenpwned.com/account/' + encodeURIComponent(addr), 'fa-shield-halved')}
                    ${linkPill('LeakCheck', 'https://leakcheck.io/', 'fa-database')}
                    ${linkPill('DeHashed', 'https://www.dehashed.com/', 'fa-lock-open')}
                    ${linkPill('Intelligence X', 'https://intelx.io/', 'fa-magnifying-glass')}
                </div>`;
                setMsg(msg, 'In-site results above. Add a free HIBP key for the full Pwned catalogue.', 'ok');
                return;
            }

            busy(btn, true);
            setMsg(msg, 'Querying Have I Been Pwned…');
            try {
                const res = await fetch(`https://haveibeenpwned.com/api/v3/breachedaccount/${encodeURIComponent(addr)}?truncateResponse=false`, {
                    headers: { 'hibp-api-key': apiKey, Accept: 'application/json' }
                });
                if (res.status === 404) {
                    out.innerHTML = '<p class="tool-msg ok">HIBP: no breaches found for this address.</p>';
                    setMsg(msg, 'HIBP clean; review in-site results above.', 'ok');
                    return;
                }
                if (!res.ok) throw new Error('HIBP HTTP ' + res.status + (res.status === 401 ? ' (invalid key)' : ''));
                const data = await res.json();
                out.innerHTML = `<table class="dns-table"><thead><tr><th>Breach</th><th>Date</th><th>Accounts</th><th>Exposed data</th></tr></thead><tbody>${
                    data.map(b => `<tr><td><a href="https://haveibeenpwned.com/PwnedWebsites#${esc(b.Name)}" target="_blank" rel="noopener">${esc(b.Title || b.Name)}</a></td>
                        <td>${esc(b.BreachDate)}</td><td>${Number(b.PwnCount || 0).toLocaleString()}</td>
                        <td>${esc((b.DataClasses || []).join(', '))}</td></tr>`).join('')
                }</tbody></table>`;
                setMsg(msg, `${data.length} HIBP breach${data.length === 1 ? '' : 'es'} found. Change reused passwords now.`, 'warn');
            } catch (err) {
                setMsg(msg, 'HIBP lookup failed: ' + (err.message || err), 'warn');
            } finally { busy(btn, false); }
        }

        async function probe(label, url, profileUrl) {
            try {
                const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, 9000);
                return { source: label, url: profileUrl, found: res.ok, detail: res.ok ? 'Account exists' : 'Not found / private' };
            } catch (e) {
                return { source: label, url: profileUrl, found: false, detail: 'Blocked by network or CORS' };
            }
        }

        async function checkUsername(user) {
            out.innerHTML = '';
            sites.innerHTML = '<p class="tool-msg">Probing public APIs…</p>';
            const u = encodeURIComponent(user);
            const rows = await Promise.all([
                probe('GitHub', 'https://api.github.com/users/' + u, 'https://github.com/' + u),
                probe('GitLab', 'https://gitlab.com/api/v4/users?username=' + u, 'https://gitlab.com/' + u),
                probe('DEV Community', 'https://dev.to/api/users/by_username?url=' + u, 'https://dev.to/' + u),
                probe('npm', 'https://registry.npmjs.org/~' + u, 'https://www.npmjs.com/~' + u),
                probe('Docker Hub', 'https://hub.docker.com/v2/users/' + u + '/', 'https://hub.docker.com/u/' + u),
                probe('PyPI', 'https://pypi.org/user/' + u + '/', 'https://pypi.org/user/' + u + '/')
            ]);
            sites.innerHTML = breachTable(rows);
            const found = rows.filter(r => r.found).length;
            setMsg(msg, `${found} public account(s) found. Presence is a lead — confirm identity before acting.`, found ? 'warn' : 'ok');
        }

        async function checkPhone(raw) {
            out.innerHTML = '';
            const digits = raw.replace(/[^\d+]/g, '');
            sites.innerHTML = breachTable([
                { source: 'Have I Been Pwned (phone)', url: 'https://haveibeenpwned.com/', found: false, detail: 'HIBP does not index phone numbers — email-based only' },
                { source: 'XposedOrNot', url: 'https://xposedornot.com/', found: false, detail: 'No public phone-number breach API' },
                { source: 'WhatsApp presence', url: 'https://wa.me/' + digits.replace(/^\+/, ''), found: false, detail: 'Open the link to see if the number is on WhatsApp' },
                { source: 'Truecaller', url: 'https://www.truecaller.com/search/bd/' + digits.replace(/^\+?880/, ''), found: false, detail: 'Name/spam reputation lookup (may require login)' }
            ]);
            setMsg(msg, 'Phone breach data is not available from free public APIs. Use the linked services and treat results as leads.', 'warn');
        }

        async function run() {
            const value = input.value.trim();
            const apiKey = key.value.trim();
            if (apiKey) localStorage.setItem('sh_hibp_key', apiKey);
            if (typeSel.value === 'email') {
                if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return setMsg(msg, 'Enter a valid email address.', 'err');
                return checkEmail(value, apiKey);
            }
            if (typeSel.value === 'username') {
                const u = value.replace(/^@/, '').replace(/[^a-zA-Z0-9._-]/g, '');
                if (!u) return setMsg(msg, 'Enter a username.', 'err');
                return checkUsername(u);
            }
            if (!/\d{6,}/.test(value)) return setMsg(msg, 'Enter a phone number with country code.', 'err');
            return checkPhone(value);
        }

        async function checkPassword() {
            const value = pw.value;
            if (!value) return setMsg(pwMsg, 'Enter a password to check.', 'err');
            if (!crypto.subtle) return setMsg(pwMsg, 'Web Crypto unavailable here.', 'err');
            setMsg(pwMsg, 'Checking k-anonymity range…');
            try {
                const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(value));
                const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
                const prefix = hex.slice(0, 5), suffix = hex.slice(5);
                const res = await fetchWithTimeout('https://api.pwnedpasswords.com/range/' + prefix, {}, 12000);
                if (!res.ok) throw httpError(res);
                const text = await res.text();
                const hit = text.split(/\r?\n/).map(l => l.split(':')).find(p => p[0] === suffix);
                const count = hit ? parseInt(hit[1], 10) : 0;
                if (count > 0) setMsg(pwMsg, `Exposed ${count.toLocaleString()} times. Do not use it anywhere.`, 'err');
                else setMsg(pwMsg, 'Not found in the Pwned Passwords corpus. That does not guarantee it is strong.', 'ok');
                pw.value = '';
            } catch (err) {
                setMsg(pwMsg, 'Password check failed: ' + (err.message || err), 'err');
            }
        }

        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
        pwBtn.addEventListener('click', checkPassword);
        pw.addEventListener('keydown', e => { if (e.key === 'Enter') checkPassword(); });
    })();

    // ── GitHub OSINT ────────────────────────────────────────
    (function initGithub() {
        const input = $('ghInput'), btn = $('ghBtn'), out = $('ghOut'), langs = $('ghLangs'), repos = $('ghRepos'), msg = $('ghMsg');
        if (!btn) return;
        async function run() {
            const user = input.value.trim().replace(/^@/, '');
            if (!user) return setMsg(msg, 'Enter a GitHub username.', 'err');
            busy(btn, true);
            setMsg(msg, 'Querying GitHub…');
            out.innerHTML = ''; langs.innerHTML = ''; repos.innerHTML = '';
            try {
                const [profile, repoList] = await Promise.all([
                    fetchJSON('https://api.github.com/users/' + encodeURIComponent(user)),
                    fetchJSON('https://api.github.com/users/' + encodeURIComponent(user) + '/repos?per_page=100&sort=updated')
                ]);
                kv(out, [
                    ['Login', profile.login],
                    ['Name', profile.name],
                    ['Company', profile.company],
                    ['Location', profile.location],
                    ['Bio', profile.bio, 1],
                    ['Public repos', profile.public_repos],
                    ['Followers / following', `${profile.followers} / ${profile.following}`],
                    ['Account created', new Date(profile.created_at).toLocaleDateString()],
                    ['Last update', new Date(profile.updated_at).toLocaleString()],
                    ['Profile', profile.html_url, 1]
                ]);
                const counts = {};
                repoList.forEach(r => { if (r.language) counts[r.language] = (counts[r.language] || 0) + 1; });
                langs.innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1])
                    .map(([l, n]) => `<span class="chip">${esc(l)} <b>${n}</b></span>`).join('');
                const top = repoList.slice().sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 20);
                repos.innerHTML = `<table class="dns-table"><thead><tr><th>Repository</th><th>Language</th><th>Stars</th><th>Updated</th></tr></thead><tbody>${
                    top.map(r => `<tr><td><a href="${esc(r.html_url)}" target="_blank" rel="noopener">${esc(r.name)}</a></td>
                        <td>${esc(r.language || '—')}</td><td>${r.stargazers_count}</td>
                        <td>${esc(new Date(r.updated_at).toLocaleDateString())}</td></tr>`).join('')
                }</tbody></table>`;
                setMsg(msg, `Profile loaded · ${profile.public_repos} public repositories.`, 'ok');
            } catch (err) {
                setMsg(msg, 'GitHub lookup failed (rate limit or unknown user): ' + (err.message || err), 'err');
            } finally { busy(btn, false); }
        }
        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    })();

    // ── Dork builder ────────────────────────────────────────
    (function initDorks() {
        const input = $('dorkInput'), type = $('dorkType'), btn = $('dorkBtn'), out = $('dorkOut'), links = $('dorkLinks');
        if (!btn) return;
        const TEMPLATES = {
            login: d => `site:${d} (inurl:login OR inurl:admin OR inurl:signin OR intitle:"login")`,
            files: d => `site:${d} (filetype:pdf OR filetype:doc OR filetype:docx OR filetype:xlsx OR filetype:csv)`,
            config: d => `site:${d} (inurl:.env OR inurl:config OR inurl:backup OR ext:env OR ext:ini OR ext:sql)`,
            dirs: d => `site:${d} intitle:"index of"`,
            errors: d => `site:${d} ("sql syntax" OR "stack trace" OR "fatal error" OR "debug mode")`,
            subs: d => `site:*.${d} -site:www.${d}`,
            cameras: d => `site:${d} (inurl:view.shtml OR inurl:control/userimage.html OR intitle:"webcamxp")`,
            emails: d => `site:${d} ("@${d}" OR inurl:contact OR inurl:team)`
        };
        function build() {
            const d = hostOnly(input.value);
            if (!d) { out.value = ''; links.innerHTML = ''; return; }
            const q = TEMPLATES[type.value](d);
            out.value = q;
            const e = encodeURIComponent(q);
            links.innerHTML = [
                linkPill('Google', 'https://www.google.com/search?q=' + e, 'fab fa-google'),
                linkPill('Bing', 'https://www.bing.com/search?q=' + e, 'fab fa-microsoft'),
                linkPill('DuckDuckGo', 'https://duckduckgo.com/?q=' + e, 'fas fa-globe'),
                linkPill('Copy', '#', 'fas fa-copy').replace('href="#"', `href="#" data-dork-copy="1"`)
            ].join('');
            const cp = links.querySelector('[data-dork-copy]');
            if (cp) cp.addEventListener('click', ev => { ev.preventDefault(); copyText(q); });
        }
        btn.addEventListener('click', build);
        type.addEventListener('change', build);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') build(); });
    })();

    // ── Cipher lab ──────────────────────────────────────────
    (function initCiphers() {
        const mode = $('cipherMode'), key = $('cipherKey'), input = $('cipherInput'), out = $('cipherOut'), msg = $('cipherMsg');
        const runBtn = $('cipherRun'), swap = $('cipherSwap'), copyBtn = $('cipherCopy');
        if (!runBtn) return;

        const MORSE = {
            A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
            I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
            Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
            Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-',
            5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', '.': '.-.-.-', ',': '--..--',
            '?': '..--..', "'": '.----.', '!': '-.-.--', '/': '-..-.', '(': '-.--.', ')': '-.--.-',
            '&': '.-...', ':': '---...', ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-',
            '_': '..--.-', '"': '.-..-.', '$': '...-..-', '@': '.--.-.'
        };
        const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));

        function caesar(text, shift) {
            return text.replace(/[a-z]/gi, c => {
                const base = c <= 'Z' ? 65 : 97;
                return String.fromCharCode((c.charCodeAt(0) - base + shift + 26 * 10) % 26 + base);
            });
        }
        function atbash(text) {
            return text.replace(/[a-z]/gi, c => {
                const base = c <= 'Z' ? 65 : 97;
                return String.fromCharCode(base + 25 - (c.charCodeAt(0) - base));
            });
        }
        function vigenere(text, kw, decode) {
            const k = kw.replace(/[^a-z]/gi, '').toUpperCase();
            if (!k) throw new Error('Vigenère needs a key of letters.');
            let j = 0;
            return text.replace(/[a-z]/gi, c => {
                const base = c <= 'Z' ? 65 : 97;
                const shift = k.charCodeAt(j++ % k.length) - 65;
                return String.fromCharCode((c.charCodeAt(0) - base + (decode ? -shift : shift) + 260) % 26 + base);
            });
        }
        function xor(text, hexKey, decode) {
            const clean = hexKey.replace(/[^0-9a-f]/gi, '');
            if (!clean || clean.length % 2) throw new Error('XOR key must be an even-length hex string, e.g. 1a2b.');
            const kb = clean.match(/.{2}/g).map(h => parseInt(h, 16));
            if (decode) {
                const bytes = text.replace(/[^0-9a-f]/gi, '').match(/.{2}/g) || [];
                return bytes.map((h, i) => String.fromCharCode(parseInt(h, 16) ^ kb[i % kb.length])).join('');
            }
            const bytes = new TextEncoder().encode(text);
            return [...bytes].map((b, i) => (b ^ kb[i % kb.length]).toString(16).padStart(2, '0')).join('');
        }
        function morse(text, decode) {
            if (decode) {
                return text.trim().split(/\s+/).map(code => code === '/' ? ' ' : (MORSE_REV[code] || '?')).join('');
            }
            return [...text.toUpperCase()].map(c => c === ' ' ? '/' : (MORSE[c] || '?')).join(' ');
        }
        function binary(text, decode) {
            if (decode) {
                return (text.trim().match(/[01]{8}/g) || []).map(b => String.fromCharCode(parseInt(b, 2))).join('');
            }
            return [...new TextEncoder().encode(text)].map(b => b.toString(2).padStart(8, '0')).join(' ');
        }
        function hex(text, decode) {
            if (decode) {
                const clean = text.replace(/[^0-9a-f]/gi, '');
                const bytes = clean.match(/.{2}/g) || [];
                return new TextDecoder().decode(new Uint8Array(bytes.map(h => parseInt(h, 16))));
            }
            return [...new TextEncoder().encode(text)].map(b => b.toString(16).padStart(2, '0')).join('');
        }

        function run() {
            const text = input.value;
            if (!text) return setMsg(msg, 'Enter some input text.', 'err');
            const k = key.value.trim();
            try {
                let result = '';
                switch (mode.value) {
                    case 'caesar-enc': result = caesar(text, parseInt(k, 10) || 3); break;
                    case 'caesar-dec': result = caesar(text, -(parseInt(k, 10) || 3)); break;
                    case 'rot13': result = caesar(text, 13); break;
                    case 'atbash': result = atbash(text); break;
                    case 'vigenere-enc': result = vigenere(text, k, false); break;
                    case 'vigenere-dec': result = vigenere(text, k, true); break;
                    case 'xor': result = xor(text, k, false); break;
                    case 'xor-dec': result = xor(text, k, true); break;
                    case 'morse-enc': result = morse(text, false); break;
                    case 'morse-dec': result = morse(text, true); break;
                    case 'binary-enc': result = binary(text, false); break;
                    case 'binary-dec': result = binary(text, true); break;
                    case 'hex-enc': result = hex(text, false); break;
                    case 'hex-dec': result = hex(text, true); break;
                }
                out.value = result;
                setMsg(msg, 'Done. Classical ciphers are puzzles, not encryption.', 'ok');
            } catch (err) {
                setMsg(msg, err.message || String(err), 'err');
            }
        }
        runBtn.addEventListener('click', run);
        swap.addEventListener('click', () => { input.value = out.value; out.value = ''; });
        copyBtn.addEventListener('click', () => copyText(out.value));
    })();

    // ── Hash identifier ─────────────────────────────────────
    (function initHashId() {
        const input = $('hidInput'), btn = $('hidBtn'), out = $('hidOut'), links = $('hidLinks');
        if (!btn) return;
        function identify() {
            const h = input.value.trim();
            if (!h) return;
            const candidates = [];
            if (/^\$2[aby]?\$\d{2}\$/.test(h)) candidates.push(['bcrypt', 'Cost factor ' + h.split('$')[2]]);
            if (/^\$argon2(id|i|d)\$/.test(h)) candidates.push(['Argon2', 'Memory-hard password hash']);
            if (/^\$6\$/.test(h)) candidates.push(['SHA-512 crypt (Unix)', 'Prefix $6$']);
            if (/^\$5\$/.test(h)) candidates.push(['SHA-256 crypt (Unix)', 'Prefix $5$']);
            if (/^\$1\$/.test(h)) candidates.push(['MD5 crypt (Unix)', 'Prefix $1$']);
            if (/^[a-f0-9]{32}$/i.test(h)) candidates.push(['MD5', '32 hex chars'], ['NTLM', 'Same length — verify context'], ['MD4', '32 hex chars']);
            if (/^[a-f0-9]{40}$/i.test(h)) candidates.push(['SHA-1', '40 hex chars'], ['MySQL5 / SHA1', '40 hex chars']);
            if (/^[a-f0-9]{56}$/i.test(h)) candidates.push(['SHA-224', '56 hex chars']);
            if (/^[a-f0-9]{64}$/i.test(h)) candidates.push(['SHA-256', '64 hex chars'], ['SHA3-256', '64 hex chars']);
            if (/^[a-f0-9]{96}$/i.test(h)) candidates.push(['SHA-384', '96 hex chars']);
            if (/^[a-f0-9]{128}$/i.test(h)) candidates.push(['SHA-512', '128 hex chars'], ['Whirlpool', '128 hex chars']);
            if (/^eyJ[\w-]*\./.test(h)) candidates.push(['JSON Web Token', 'Use the JWT Decoder tool']);
            if (!candidates.length) candidates.push(['Unknown', 'Length: ' + h.length + ', charset: ' + (/^[a-f0-9]+$/i.test(h) ? 'hex' : 'mixed')]);
            kv(out, candidates.map(c => [c[0], c[1], 1]));
            links.innerHTML = h.length <= 128
                ? linkPill('CrackStation', 'https://crackstation.net/', 'fa-database') +
                  linkPill('Hashes.com', 'https://hashes.com/en/decrypt/hash', 'fa-key') +
                  linkPill('Google', 'https://www.google.com/search?q=' + encodeURIComponent('"' + h + '"'), 'fa-magnifying-glass')
                : '';
        }
        btn.addEventListener('click', identify);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') identify(); });
    })();

    // ── Code playground ─────────────────────────────────────
    (function initCodeLab() {
        const langSel = $('codeLang'), editor = $('codeInput'), out = $('codeOutput'), status = $('codeStatus');
        const runBtn = $('codeRun'), clearBtn = $('codeClear'), copyBtn = $('codeCopy'), msg = $('codeMsg');
        const previewWrap = $('codePreviewWrap'), previewFrame = $('codePreview'), previewOpen = $('codePreviewOpen');
        if (!runBtn) return;

        const PREVIEW_LANGS = { html: 1, css: 1 };
        const STARTERS = {
            javascript: "// JavaScript\nconst nums = [1, 2, 3, 4, 5];\nconst sum = nums.reduce((a, b) => a + b, 0);\nconsole.log('sum =', sum);",
            typescript: "const greet = (name: string): string => `Hello, ${name}!`;\nconsole.log(greet('Shadat'));",
            python: "nums = [1, 2, 3, 4, 5]\nprint('sum =', sum(nums))",
            java: "public class Main {\n  public static void main(String[] args) {\n    System.out.println(\"Hello, Shadat!\");\n  }\n}",
            c: "#include <stdio.h>\nint main(void) {\n  printf(\"Hello, Shadat!\\n\");\n  return 0;\n}",
            cpp: "#include <iostream>\nint main() {\n  std::cout << \"Hello, Shadat!\" << std::endl;\n  return 0;\n}",
            csharp: "using System;\nclass Program {\n  static void Main() {\n    Console.WriteLine(\"Hello, Shadat!\");\n  }\n}",
            go: "package main\nimport \"fmt\"\nfunc main() {\n  fmt.Println(\"Hello, Shadat!\")\n}",
            rust: "fn main() {\n  println!(\"Hello, Shadat!\");\n}",
            php: "<?php\necho \"Hello, Shadat!\\n\";",
            ruby: "puts \"Hello, Shadat!\"",
            swift: "print(\"Hello, Shadat!\")",
            groovy: "println 'Hello, Shadat!'",
            bash: "#!/usr/bin/env bash\necho \"Hello, Shadat!\"",
            lua: "print(\"Hello, Shadat!\")",
            perl: "print \"Hello, Shadat!\\n\";",
            r: "print(\"Hello, Shadat!\")",
            haskell: "main :: IO ()\nmain = putStrLn \"Hello, Shadat!\"",
            elixir: "IO.puts(\"Hello, Shadat!\")",
            scala: "object Main extends App {\n  println(\"Hello, Shadat!\")\n}",
            nim: "echo \"Hello, Shadat!\"",
            pascal: "program Hello;\nbegin\n  writeln('Hello, Shadat!');\nend.",
            sql: ".mode box\nCREATE TABLE links (id INTEGER PRIMARY KEY, name TEXT, cidr TEXT);\nINSERT INTO links (name, cidr) VALUES ('core-sw1', '10.0.0.0/24'), ('edge-rtr', '203.0.113.0/29');\nSELECT * FROM links;\nSELECT 'links: ' || COUNT(*) AS summary FROM links;",
            html: "<!DOCTYPE html>\n<html>\n<head>\n  <meta charset=\"utf-8\">\n  <style>\n    body { font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; display: grid; place-items: center; min-height: 100vh; margin: 0; }\n    .card { padding: 2rem 2.4rem; border-radius: 18px; background: linear-gradient(135deg, #1e293b, #0b1220); border: 1px solid #334155; text-align: center; }\n    h1 { margin: 0 0 .4rem; font-size: 1.6rem; background: linear-gradient(90deg,#38bdf8,#a855f7,#ec4899); -webkit-background-clip: text; color: transparent; }\n    button { margin-top: 1rem; padding: .6rem 1.1rem; border-radius: 999px; border: 0; background: #6366f1; color: #fff; font-weight: 600; cursor: pointer; }\n  </style>\n</head>\n<body>\n  <div class=\"card\">\n    <h1>Live HTML preview</h1>\n    <p id=\"line\">Edit the code and watch this update.</p>\n    <button onclick=\"document.getElementById('line').textContent = 'Rendered at ' + new Date().toLocaleTimeString()\">Click me</button>\n  </div>\n</body>\n</html>",
            css: ":root { --brand: #6366f1; }\nbody {\n  margin: 0;\n  min-height: 100vh;\n  display: grid;\n  place-items: center;\n  font-family: system-ui, sans-serif;\n  background: radial-gradient(circle at 30% 20%, #1e293b, #0b1220 70%);\n  color: #e2e8f0;\n}\n.tile {\n  padding: 2rem 2.4rem;\n  border-radius: 20px;\n  border: 1px solid #334155;\n  background: rgba(30, 41, 59, .7);\n  box-shadow: 0 24px 60px -30px var(--brand);\n  text-align: center;\n}\n.tile h1 { margin: 0; font-size: 1.5rem; color: var(--brand); }"
        };
        let lastStarter = '';
        function loadStarter() {
            const starter = STARTERS[langSel.value] || '';
            if (!editor.value.trim() || editor.value === lastStarter) {
                editor.value = starter;
                lastStarter = starter;
            }
            if (PREVIEW_LANGS[langSel.value]) updatePreview();
            else previewWrap.hidden = true;
        }

        function previewDoc(lang, code) {
            if (lang === 'html') {
                if (/<html[\s>]/i.test(code)) return code;
                return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;padding:1.25rem;line-height:1.6;color:#111}</style></head><body>${code}</body></html>`;
            }
            return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${code}</style></head><body>
                <div class="tile"><h1>CSS sandbox</h1><p>Styles above apply to this sample markup.</p></div>
            </body></html>`;
        }

        function updatePreview() {
            if (!PREVIEW_LANGS[langSel.value]) { previewWrap.hidden = true; return; }
            previewFrame.srcdoc = previewDoc(langSel.value, editor.value);
            previewWrap.hidden = false;
            status.textContent = 'live preview';
        }
        let debounce = null;
        editor.addEventListener('input', () => {
            if (!PREVIEW_LANGS[langSel.value]) return;
            clearTimeout(debounce);
            debounce = setTimeout(updatePreview, 350);
        });
        langSel.addEventListener('change', loadStarter);
        loadStarter();

        previewOpen.addEventListener('click', () => {
            if (!PREVIEW_LANGS[langSel.value]) return;
            const blob = new Blob([previewFrame.srcdoc], { type: 'text/html' });
            window.open(URL.createObjectURL(blob), '_blank', 'noopener');
        });

        async function run() {
            const code = editor.value;
            if (!code.trim()) return setMsg(msg, 'Write some code first.', 'err');

            if (PREVIEW_LANGS[langSel.value]) {
                updatePreview();
                out.textContent = 'Rendered locally in the preview pane — nothing was sent to a server.';
                setMsg(msg, 'Local render complete. Sandboxed iframe: scripts cannot reach this page.', 'ok');
                return;
            }

            busy(runBtn, true);
            status.textContent = 'running…';
            out.textContent = 'Compiling and running in the sandbox…';
            setMsg(msg, 'Sandbox: Wandbox (Piston fallback). Code is sent to a third-party service — never paste secrets.');
            try {
                const data = await pistonRun(langSel.value, code);
                out.textContent = pistonText(data);
                const exit = data.backend === 'wandbox'
                    ? data.data.status
                    : (data.data && data.data.run ? data.data.run.code : '?');
                status.textContent = 'exit ' + exit;
                setMsg(msg, 'Finished.', 'ok');
            } catch (err) {
                out.textContent = 'Error: ' + (err.message || err);
                status.textContent = 'error';
                setMsg(msg, 'Run failed: ' + (err.message || err), 'err');
            } finally { busy(runBtn, false); }
        }
        runBtn.addEventListener('click', run);
        clearBtn.addEventListener('click', () => {
            editor.value = '';
            out.textContent = '// Output cleared.';
            status.textContent = 'idle';
            previewWrap.hidden = true;
        });
        copyBtn.addEventListener('click', () => copyText(out.textContent));
        editor.addEventListener('keydown', e => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
            if (e.key === 'Tab') {
                e.preventDefault();
                const s = editor.selectionStart, en = editor.selectionEnd;
                editor.value = editor.value.slice(0, s) + '  ' + editor.value.slice(en);
                editor.selectionStart = editor.selectionEnd = s + 2;
            }
        });
    })();

    // ── Code fault finder ───────────────────────────────────
    (function initCodeReview() {
        const langSel = $('reviewLang'), input = $('reviewInput'), out = $('reviewOut');
        const btn = $('reviewBtn'), runBtn = $('reviewRun'), msg = $('reviewMsg');
        if (!btn) return;

        function analyze(code, lang) {
            const findings = [];
            const push = (sev, line, text, fix) => findings.push({ sev, line, text, fix });
            const lines = code.split('\n');

            // Bracket balance (string/comment naive strip)
            const stripped = code
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/(^|[^:])\/\/[^\n]*/g, '$1')
                .replace(/(^|\s)#[^\n]*/g, '$1')
                .replace(/"(?:\\.|[^"\\])*"/g, '""')
                .replace(/'(?:\\.|[^'\\])*'/g, "''");
            const pairs = { ')': '(', ']': '[', '}': '{' };
            const stack = [];
            let brokenAt = 0;
            [...stripped].forEach((ch, i) => {
                if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);
                else if (pairs[ch]) {
                    if (stack.pop() !== pairs[ch] && !brokenAt) brokenAt = stripped.slice(0, i).split('\n').length;
                }
            });
            if (stack.length || brokenAt) push('high', brokenAt || lines.length, 'Unbalanced brackets detected.', 'Check matching (), [] and {} near the reported line.');

            const jsish = lang === 'javascript' || lang === 'typescript';
            lines.forEach((line, i) => {
                const n = i + 1;
                if (jsish) {
                    if (/\bvar\s+/.test(line)) push('info', n, '`var` used — prefer `let`/`const` for block scope.', 'Replace with const/let.');
                    if (/[^=!<>]==[^=]/.test(line) || /!=[^=]/.test(line)) push('warn', n, 'Loose equality can coerce types unexpectedly.', 'Use === / !==.');
                    if (/\beval\s*\(/.test(line)) push('high', n, '`eval` executes arbitrary code.', 'Use JSON.parse or a parser.');
                    if (/\.innerHTML\s*=/.test(line)) push('high', n, 'Assigning user data to innerHTML risks XSS.', 'Use textContent or sanitize.');
                    if (/document\.write\s*\(/.test(line)) push('warn', n, 'document.write overwrites the document.', 'Use DOM APIs.');
                    if (/\bdebugger\b/.test(line)) push('warn', n, 'Leftover `debugger` statement.', 'Remove before shipping.');
                    if (/console\.(log|debug)\s*\(/.test(line)) push('info', n, 'Debug logging left in code.', 'Strip in production.');
                    if (/setTimeout\s*\(\s*['"]/.test(line)) push('warn', n, 'String passed to setTimeout is evaluated like eval.', 'Pass a function.');
                    if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(line)) push('warn', n, 'Empty catch block hides failures.', 'Log or handle the error.');
                }
                if (lang === 'python') {
                    if (/^\s*except\s*:/.test(line)) push('high', n, 'Bare except catches everything, including SystemExit.', 'Catch specific exceptions.');
                    if (/\beval\s*\(|\bexec\s*\(/.test(line)) push('high', n, 'Dynamic execution of strings.', 'Avoid eval/exec on untrusted input.');
                    if (/==\s*None/.test(line)) push('info', n, 'Compare to None with `is None`.', 'Use `is None`.');
                    if (/^\s*print\s+[^(]/.test(line)) push('warn', n, 'Python 2 print syntax.', 'Use print(...).');
                    if (/def\s+\w+\s*\([^)]*=\s*(\[\]|\{\})/.test(line)) push('warn', n, 'Mutable default argument is shared between calls.', 'Default to None and create inside.');
                }
                if (lang === 'c' || lang === 'cpp') {
                    if (/\bgets\s*\(/.test(line)) push('high', n, 'gets() cannot bound input.', 'Use fgets().');
                    if (/\bstrcpy\s*\(/.test(line)) push('warn', n, 'strcpy has no bounds checking.', 'Use strlcpy/snprintf.');
                    if (/\bsprintf\s*\(/.test(line)) push('warn', n, 'sprintf can overflow the buffer.', 'Use snprintf.');
                    if (/\bsystem\s*\(/.test(line)) push('high', n, 'system() is command-injection prone.', 'Avoid or validate strictly.');
                }
                if (lang === 'php') {
                    if (/\$_GET|\$_POST|\$_REQUEST/.test(line) && /(echo|print|query|include)/i.test(line)) push('high', n, 'Unsanitised request data reaches output/query.', 'Validate and escape.');
                    if (/\beval\s*\(/.test(line)) push('high', n, 'eval() on dynamic input.', 'Avoid.');
                }
                if (lang === 'bash') {
                    if (/curl[^\n|]*\|\s*(ba)?sh/.test(line)) push('high', n, 'Piping a download straight into a shell.', 'Download, inspect, then run.');
                    if (/\beval\s+/.test(line)) push('warn', n, 'eval in shell re-parses input.', 'Avoid.');
                }
                if (lang === 'html') {
                    if (/<img\b(?![^>]*\balt=)/i.test(line)) push('info', n, 'Image without an alt attribute.', 'Add alt text for accessibility.');
                    if (/\son[a-z]+\s*=/i.test(line)) push('warn', n, 'Inline event handler (onclick/onload…).', 'Attach listeners in script instead.');
                    if (/target\s*=\s*["']_blank["']/i.test(line) && !/rel\s*=\s*["'][^"']*noopener/i.test(line)) {
                        push('warn', n, 'target="_blank" without rel="noopener".', 'Add rel="noopener noreferrer".');
                    }
                    if (/<script[^>]+src\s*=\s*["']http:/i.test(line)) push('high', n, 'Script loaded over plain HTTP.', 'Use HTTPS or bundle locally.');
                    if (/<iframe\b(?![^>]*\bsandbox=)/i.test(line)) push('warn', n, 'Iframe without sandbox.', 'Restrict with sandbox="".');
                }
                if (lang === 'css') {
                    if (/!important/.test(line)) push('warn', n, '!important overrides the cascade.', 'Raise specificity or restructure selectors.');
                    if (/outline\s*:\s*(none|0)/i.test(line)) push('warn', n, 'Removing outline hurts keyboard focus visibility.', 'Provide a :focus-visible style.');
                    if (/expression\s*\(/i.test(line)) push('high', n, 'CSS expression() executes script in old IE.', 'Remove it.');
                }
                if (lang === 'sql') {
                    if (/select\s+\*/i.test(line)) push('info', n, 'SELECT * returns every column.', 'List only the columns you need.');
                    if (/^\s*(delete|update)\b/i.test(line) && !/\bwhere\b/i.test(line)) {
                        push('high', n, 'DELETE/UPDATE without WHERE affects every row.', 'Add a WHERE clause or wrap in a transaction.');
                    }
                    if (/'\s*\+\s*|[?$]\s*\+|\+\s*['"]/.test(line)) push('high', n, 'String-built SQL invites injection.', 'Use parameterised queries.');
                    if (/grant\s+all/i.test(line)) push('warn', n, 'GRANT ALL is broader than required.', 'Grant least privilege.');
                    if (/drop\s+(table|database)/i.test(line) && !/\bif\s+exists\b/i.test(line)) {
                        push('warn', n, 'DROP without IF EXISTS will error on missing objects.', 'Use DROP … IF EXISTS.');
                    }
                }
                if (/\b(TODO|FIXME|HACK)\b/.test(line)) push('info', n, 'Unfinished marker: ' + line.trim().slice(0, 60), 'Resolve or track it.');
                if (/password\s*[:=]\s*['"][^'"]{3,}/i.test(line) || /api[_-]?key\s*[:=]\s*['"][^'"]{3,}/i.test(line)) {
                    push('high', n, 'Hardcoded credential-like literal.', 'Move to environment variables/secrets.');
                }
                if (line.length > 160) push('info', n, 'Very long line (' + line.length + ' chars).', 'Wrap for readability.');
                if (/[ \t]+$/.test(line)) push('info', n, 'Trailing whitespace.', 'Trim.');
            });

            const order = { high: 0, warn: 1, info: 2 };
            return findings.sort((a, b) => order[a.sev] - order[b.sev] || a.line - b.line);
        }

        function render(findings) {
            if (!findings.length) {
                out.innerHTML = `<div class="review-item ok"><i class="fas fa-circle-check"></i><div><b>No obvious issues found</b><p>Static checks only — review logic, tests and runtime behaviour manually.</p></div></div>`;
                return;
            }
            out.innerHTML = findings.map(f => `
                <div class="review-item ${f.sev}">
                    <span class="review-sev">${f.sev}</span>
                    <div><b>Line ${f.line}</b><p>${esc(f.text)}</p>${f.fix ? `<small>${esc(f.fix)}</small>` : ''}</div>
                </div>`).join('');
        }

        function runAnalyze() {
            const code = input.value;
            if (!code.trim()) return setMsg(msg, 'Paste code to analyze.', 'err');
            const findings = analyze(code, langSel.value);
            render(findings);
            const high = findings.filter(f => f.sev === 'high').length;
            setMsg(msg, `${findings.length} finding(s) · ${high} high severity. Static heuristics — false positives are possible.`, high ? 'warn' : 'ok');
        }

        async function runRemote() {
            const code = input.value;
            if (!code.trim()) return setMsg(msg, 'Paste code to run.', 'err');
            if (langSel.value === 'html' || langSel.value === 'css') {
                return setMsg(msg, 'HTML/CSS render locally — open the Code Playground and use the live preview pane.', 'warn');
            }
            busy(runBtn, true);
            setMsg(msg, 'Compiling in sandbox…');
            try {
                const data = await pistonRun(langSel.value, code);
                const text = pistonText(data);
                out.insertAdjacentHTML('afterbegin', `<div class="review-item info"><span class="review-sev">run</span><div><b>Sandbox output</b><pre class="code-out" style="margin:.5rem 0 0;">${esc(text)}</pre></div></div>`);
                setMsg(msg, 'Sandbox run complete.', 'ok');
            } catch (err) {
                setMsg(msg, 'Sandbox run failed: ' + (err.message || err), 'err');
            } finally { busy(runBtn, false); }
        }

        btn.addEventListener('click', runAnalyze);
        runBtn.addEventListener('click', runRemote);
    })();

    // ── Image studio ─────────────────────────────────────────
    (function initImageStudio() {
        const fileIn = $('studioFile'), drop = $('studioDrop'), canvas = $('studioCanvas'), preview = $('studioPreviewWrap');
        const wIn = $('studioW'), hIn = $('studioH'), lock = $('studioLock'), preset = $('studioPreset');
        const bright = $('studioBright'), contrast = $('studioContrast'), sat = $('studioSat'), hue = $('studioHue'), blur = $('studioBlur');
        const rotL = $('studioRotL'), rotR = $('studioRotR'), flipH = $('studioFlipH'), flipV = $('studioFlipV'), square = $('studioSquare');
        const format = $('studioFormat'), quality = $('studioQuality'), bg = $('studioBg'), tol = $('studioTolerance'), tolWrap = $('studioToleranceWrap');
        const dl = $('studioDownload'), reset = $('studioReset'), meta = $('studioMeta'), msg = $('studioMsg');
        if (!fileIn) return;

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        let img = null;
        let fileName = 'image';
        let state = { rot: 0, flipH: false, flipV: false, square: false };

        const controls = [wIn, hIn, preset, bright, contrast, sat, hue, blur, rotL, rotR, flipH, flipV, square, format, quality, bg, dl, reset];

        function dims() {
            if (!img) return { w: 0, h: 0 };
            const swap = state.rot % 180 !== 0;
            return { w: swap ? img.naturalHeight : img.naturalWidth, h: swap ? img.naturalWidth : img.naturalHeight };
        }

        function targetSize() {
            const d = dims();
            let w = parseInt(wIn.value, 10) || d.w;
            let h = parseInt(hIn.value, 10) || d.h;
            if (state.square) {
                const side = Math.min(w, h);
                w = h = side;
            }
            return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
        }

        function syncLabels() {
            const set = (range, out) => {
                const node = range.parentElement.querySelector('output');
                if (!node) return;
                const unit = range === hue ? '°' : (range === blur ? 'px' : (range === tol ? '' : '%'));
                node.textContent = range.value + unit;
            };
            set(bright); set(contrast); set(sat); set(hue); set(blur); set(quality); set(tol);
        }

        function render() {
            if (!img) return;
            const d = dims();
            const { w, h } = targetSize();
            const base = document.createElement('canvas');
            base.width = d.w; base.height = d.h;
            const bctx = base.getContext('2d');
            bctx.save();
            bctx.translate(d.w / 2, d.h / 2);
            bctx.rotate((state.rot * Math.PI) / 180);
            bctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
            bctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
            bctx.restore();

            canvas.width = w; canvas.height = h;
            ctx.clearRect(0, 0, w, h);
            if (format.value === 'image/jpeg') {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, w, h);
            }
            ctx.filter = `brightness(${bright.value}%) contrast(${contrast.value}%) saturate(${sat.value}%) hue-rotate(${hue.value}deg) blur(${blur.value}px)`;
            ctx.drawImage(base, 0, 0, w, h);
            ctx.filter = 'none';

            if (bg.checked) removeBackground(parseInt(tol.value, 10));

            const kb = Math.round((estimateBytes() / 1024) * 10) / 10;
            meta.textContent = `Source ${img.naturalWidth}×${img.naturalHeight} · output ${w}×${h} · ${format.value.split('/')[1].toUpperCase()} ≈ ${kb} KB`;
            if (bg.checked && format.value === 'image/jpeg') {
                setMsg(msg, 'JPEG cannot store transparency — switch to PNG to keep the cut-out.', 'warn');
            }
        }

        function removeBackground(fuzz) {
            const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const px = data.data;
            const corners = [
                [0, 0], [canvas.width - 1, 0],
                [0, canvas.height - 1], [canvas.width - 1, canvas.height - 1]
            ];
            let r = 0, g = 0, b = 0;
            corners.forEach(([x, y]) => {
                const i = (y * canvas.width + x) * 4;
                r += px[i]; g += px[i + 1]; b += px[i + 2];
            });
            r /= 4; g /= 4; b /= 4;
            const limit = fuzz * fuzz * 3;
            for (let i = 0; i < px.length; i += 4) {
                const dr = px[i] - r, dg = px[i + 1] - g, db = px[i + 2] - b;
                if (dr * dr + dg * dg + db * db <= limit) px[i + 3] = 0;
            }
            ctx.putImageData(data, 0, 0);
        }

        function estimateBytes() {
            const d = canvas.toDataURL(format.value, parseInt(quality.value, 10) / 100);
            return Math.round((d.length - d.indexOf(',') - 1) * 3 / 4);
        }

        function load(file) {
            if (!file || !/^image\//.test(file.type)) return setMsg(msg, 'Pick an image file (PNG, JPEG, WebP).', 'err');
            fileName = (file.name || 'image').replace(/\.[^.]+$/, '');
            const url = URL.createObjectURL(file);
            const next = new Image();
            next.onload = () => {
                img = next;
                state = { rot: 0, flipH: false, flipV: false, square: false };
                wIn.value = next.naturalWidth;
                hIn.value = next.naturalHeight;
                controls.forEach(c => { c.disabled = false; });
                drop.hidden = true;
                preview.hidden = false;
                syncLabels();
                render();
                setMsg(msg, 'Image loaded locally. Nothing left your browser.', 'ok');
            };
            next.onerror = () => setMsg(msg, 'Could not decode that image.', 'err');
            next.src = url;
        }

        fileIn.addEventListener('change', () => load(fileIn.files[0]));
        drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag'); });
        drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
        drop.addEventListener('drop', e => {
            e.preventDefault();
            drop.classList.remove('drag');
            load(e.dataTransfer.files[0]);
        });

        wIn.addEventListener('input', () => {
            const d = dims();
            if (lock.checked && d.w && d.h && wIn.value) {
                hIn.value = Math.max(1, Math.round((parseInt(wIn.value, 10) || d.w) * d.h / d.w));
            }
            render();
        });
        hIn.addEventListener('input', () => {
            const d = dims();
            if (lock.checked && d.w && d.h && hIn.value) {
                wIn.value = Math.max(1, Math.round((parseInt(hIn.value, 10) || d.h) * d.w / d.h));
            }
            render();
        });
        preset.addEventListener('change', () => {
            if (!preset.value) return;
            const d = dims();
            wIn.value = preset.value;
            hIn.value = lock.checked ? Math.max(1, Math.round(preset.value * d.h / d.w)) : preset.value;
            render();
        });

        [bright, contrast, sat, hue, blur, quality, tol].forEach(r => r.addEventListener('input', () => { syncLabels(); render(); }));
        format.addEventListener('change', () => {
            quality.disabled = format.value === 'image/png';
            render();
        });
        bg.addEventListener('change', () => { tolWrap.hidden = !bg.checked; render(); });

        function rotate(dir) {
            state.rot = (state.rot + dir + 360) % 360;
            // Swap the target box with the image, otherwise a non-square
            // canvas gets squashed into the pre-rotation dimensions.
            if (wIn.value && hIn.value) {
                const t = wIn.value; wIn.value = hIn.value; hIn.value = t;
            }
            render();
        }
        rotL.addEventListener('click', () => rotate(270));
        rotR.addEventListener('click', () => rotate(90));
        flipH.addEventListener('click', () => { state.flipH = !state.flipH; render(); });
        flipV.addEventListener('click', () => { state.flipV = !state.flipV; render(); });
        square.addEventListener('click', () => {
            state.square = !state.square;
            square.classList.toggle('active', state.square);
            render();
        });

        dl.addEventListener('click', () => {
            if (!img) return;
            canvas.toBlob(blob => {
                if (!blob) return setMsg(msg, 'Export failed in this browser.', 'err');
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `${fileName}-edited.${format.value === 'image/jpeg' ? 'jpg' : format.value.split('/')[1]}`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(a.href), 4000);
                setMsg(msg, 'Download started.', 'ok');
            }, format.value, parseInt(quality.value, 10) / 100);
        });

        reset.addEventListener('click', () => {
            if (!img) return;
            state = { rot: 0, flipH: false, flipV: false, square: false };
            bright.value = 100; contrast.value = 100; sat.value = 100; hue.value = 0; blur.value = 0;
            quality.value = 88; tol.value = 24; bg.checked = false; tolWrap.hidden = true;
            wIn.value = img.naturalWidth; hIn.value = img.naturalHeight;
            format.value = 'image/png';
            syncLabels();
            render();
        });
    })();

    // ── Metadata / EXIF inspector ────────────────────────────
    (function initMetadata() {
        const fileIn = $('metaFile'), out = $('metaOut'), exifOut = $('metaExif'), msg = $('metaMsg');
        if (!fileIn) return;

        function formatExifValue(view, entry, tiff, le, buf) {
            const type = entry.type, count = entry.count;
            const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
            const size = (TYPE_SIZE[type] || 1) * count;
            const dataOff = size > 4 ? tiff + entry.valueOff : entry.pos;
            const decoder = new TextDecoder('utf-8');
            if (type === 2) {
                const bytes = new Uint8Array(buf, dataOff, Math.max(0, count - 1));
                return decoder.decode(bytes).replace(/\0+$/, '').trim();
            }
            if (type === 5) {
                const n = view.getUint32(dataOff, le);
                const d = view.getUint32(dataOff + 4, le) || 1;
                return n / d;
            }
            if (type === 3) return view.getUint16(dataOff, le);
            if (type === 4) return view.getUint32(dataOff, le);
            if (type === 1) return view.getUint8(dataOff);
            return null;
        }

        function parseExif(buf) {
            const view = new DataView(buf);
            if (buf.byteLength < 4 || view.getUint16(0) !== 0xFFD8) return null;
            let off = 2;
            while (off + 4 < buf.byteLength) {
                if (view.getUint8(off) !== 0xFF) break;
                const marker = view.getUint8(off + 1);
                const size = view.getUint16(off + 2);
                if (marker === 0xE1) {
                    const tag = new TextDecoder('ascii').decode(new Uint8Array(buf, off + 4, 6));
                    if (tag === 'Exif\0\0') return parseTiff(buf, off + 10);
                }
                if (size < 2) break;
                off += 2 + size;
            }
            return null;
        }

        function parseTiff(buf, tiffStart) {
            const view = new DataView(buf);
            const marker = new TextDecoder('ascii').decode(new Uint8Array(buf, tiffStart, 2));
            const le = marker === 'II';
            const u16 = o => view.getUint16(o, le);
            const u32 = o => view.getUint32(o, le);
            const TAGS = {
                0x010F: 'Camera make', 0x0110: 'Camera model', 0x0112: 'Orientation',
                0x0131: 'Software', 0x0132: 'Modified', 0x8769: '__exif',
                0x9003: 'Taken', 0x829A: 'Exposure (s)', 0x829D: 'Aperture (f)',
                0x8827: 'ISO', 0x920A: 'Focal length (mm)', 0xA002: 'Pixel width', 0xA003: 'Pixel height',
                0xA434: 'Lens'
            };
            const result = {};
            const readIfd = ifdOff => {
                const count = u16(ifdOff);
                for (let i = 0; i < count; i++) {
                    const e = ifdOff + 2 + i * 12;
                    const tag = u16(e), type = u16(e + 2), n = u32(e + 4);
                    const entry = { type, count: n, valueOff: u32(e + 8), pos: e + 8 };
                    if (TAGS[tag] === '__exif') {
                        const exifIfd = tiffStart + entry.valueOff;
                        if (exifIfd + 2 < buf.byteLength) readIfd(exifIfd);
                        continue;
                    }
                    if (!TAGS[tag]) continue;
                    try {
                        const val = formatExifValue(view, entry, tiffStart, le, buf);
                        if (val !== null && val !== '' && val !== undefined) result[TAGS[tag]] = val;
                    } catch (e) { /* skip malformed entry */ }
                }
            };
            if (tiffStart + 8 > buf.byteLength) return null;
            const ifd0 = tiffStart + u32(tiffStart + 4);
            if (ifd0 + 2 > buf.byteLength) return null;
            readIfd(ifd0);
            return Object.keys(result).length ? result : null;
        }

        async function sha256(buf) {
            if (!crypto.subtle) return '';
            const digest = await crypto.subtle.digest('SHA-256', buf);
            return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
        }

        function sniff(buf) {
            const b = new Uint8Array(buf.slice(0, 12));
            const hex = [...b].map(x => x.toString(16).padStart(2, '0')).join(' ');
            if (hex.startsWith('89 50 4e 47')) return 'PNG';
            if (hex.startsWith('ff d8 ff')) return 'JPEG';
            if (hex.startsWith('47 49 46 38')) return 'GIF';
            if (hex.startsWith('52 49 46 46') && hex.includes('57 45 42 50')) return 'WebP';
            return 'Unknown';
        }

        async function run(file) {
            if (!file) return;
            out.innerHTML = ''; exifOut.innerHTML = '';
            setMsg(msg, 'Reading locally…');
            try {
                const buf = await file.arrayBuffer();
                const dims = await new Promise(resolve => {
                    const url = URL.createObjectURL(file);
                    const im = new Image();
                    im.onload = () => { resolve(`${im.naturalWidth}×${im.naturalHeight}`); URL.revokeObjectURL(url); };
                    im.onerror = () => { resolve('unreadable'); URL.revokeObjectURL(url); };
                    im.src = url;
                });
                const hash = await sha256(buf);
                kv(out, [
                    ['File name', file.name],
                    ['Reported type', file.type || '—'],
                    ['Real signature', sniff(buf)],
                    ['Dimensions', dims],
                    ['File size', (file.size / 1024).toFixed(1) + ' KB'],
                    ['Last modified', new Date(file.lastModified).toLocaleString()],
                    ['SHA-256', hash ? hash.slice(0, 32) + '…' : 'Web Crypto unavailable', 1]
                ]);

                let exif = null;
                try { exif = parseExif(buf); } catch (e) { exif = null; }
                if (exif) {
                    const rows = Object.entries(exif).map(([k, v]) => {
                        const val = typeof v === 'number' ? (Math.round(v * 10000) / 10000) : v;
                        return `<tr><td>${esc(k)}</td><td>${esc(String(val))}</td></tr>`;
                    }).join('');
                    exifOut.innerHTML = `<table class="dns-table"><thead><tr><th>EXIF field</th><th>Value</th></tr></thead><tbody>${rows}</tbody></table>`;
                    setMsg(msg, 'Metadata extracted. Strip EXIF before publishing photos publicly.', 'warn');
                } else {
                    exifOut.innerHTML = '<p class="tool-msg">No readable EXIF block (PNG/WebP or metadata already stripped).</p>';
                    setMsg(msg, 'File inspected. No EXIF metadata found.', 'ok');
                }
            } catch (err) {
                setMsg(msg, 'Could not read the file: ' + (err.message || err), 'err');
            }
        }

        fileIn.addEventListener('change', () => run(fileIn.files[0]));
    })();

    // ── MAC vendor inspector ─────────────────────────────────
    (function initMac() {
        const input = $('macInput'), btn = $('macBtn'), out = $('macOut'), links = $('macLinks'), msg = $('macMsg');
        if (!btn) return;

        const OUI = {
            '00000C': 'Cisco Systems', '001B54': 'Cisco Systems', '0026CB': 'Cisco Systems',
            '6C3B6B': 'MikroTik', '4C5E0C': 'MikroTik', 'DC2C6E': 'MikroTik', '744D28': 'MikroTik', '488F5A': 'MikroTik',
            '001D0F': 'TP-Link', 'A42BB0': 'TP-Link', 'F4F26D': 'TP-Link', '3C84B0': 'TP-Link', '50C7BF': 'TP-Link',
            '001B21': 'Intel', '3C97AE': 'Intel', 'A0A8CD': 'Intel', '8C1645': 'Intel',
            '001C42': 'Parallels', '080027': 'Oracle VirtualBox', '005056': 'VMware', '000C29': 'VMware',
            '525400': 'QEMU / Proxmox', '00155D': 'Microsoft Hyper-V', '0050F2': 'Microsoft',
            'B827EB': 'Raspberry Pi', 'DCA632': 'Raspberry Pi', 'E45F01': 'Raspberry Pi',
            'F01898': 'Apple', '001124': 'Apple', '3C0754': 'Apple', 'A4C361': 'Apple',
            '001A11': 'Google', '3C5AB4': 'Google', 'F4F5D8': 'Google',
            '0017FA': 'Microsoft', '7C1E52': 'Microsoft', 'C83F26': 'Microsoft',
            '0009BF': 'Nintendo', '0017AB': 'Nintendo', '0025A0': 'Samsung', 'E8508B': 'Samsung',
            '781FDB': 'Samsung', '00248C': 'ASUSTek', '1C872C': 'ASUSTek', 'AC9E17': 'ASUSTek',
            '001CBF': 'D-Link', '1CBDB9': 'D-Link', '0024B2': 'Netgear', '204E7F': 'Netgear',
            '000E58': 'Sonos', 'B8E937': 'Sonos', '44650D': 'Amazon', 'F0272D': 'Amazon',
            '0018DD': 'Silicondust', '00A0C9': 'Intel', '00E04C': 'Realtek'
        };

        function normalize(raw) {
            const hex = raw.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
            if (hex.length !== 12) return null;
            return hex.match(/.{2}/g).join(':');
        }

        async function run() {
            const norm = normalize(input.value);
            if (!norm) return setMsg(msg, 'Enter 12 hex digits (with or without separators).', 'err');
            const first = parseInt(norm.slice(0, 2), 16);
            const oui = norm.replace(/:/g, '').slice(0, 6);
            const local = !!(first & 0x02);
            const multicast = !!(first & 0x01);
            let vendor = OUI[oui] || '';
            setMsg(msg, 'Resolving vendor…');
            if (!vendor) {
                try {
                    const res = await fetchWithTimeout('https://api.macvendors.com/' + oui, {}, 8000);
                    if (res.ok) vendor = (await res.text()).trim();
                } catch (e) { /* offline table only */ }
            }
            kv(out, [
                ['Normalised', norm],
                ['OUI prefix', oui],
                ['Vendor', vendor || 'Not in offline table — use a linked lookup'],
                ['Address type', multicast ? 'Multicast' : 'Unicast'],
                ['Administration', local ? 'Locally administered (virtual/randomised)' : 'Globally unique (burned-in)'],
                ['Binary first octet', first.toString(2).padStart(8, '0')]
            ]);
            links.innerHTML = [
                ['MacVendors', 'https://macvendors.com/query/' + norm, 'fa-magnifying-glass'],
                ['MacLookup', 'https://maclookup.app/search/mac-address/' + norm, 'fa-microchip'],
                ['Wireshark OUI', 'https://www.wireshark.org/tools/oui-lookup.html', 'fa-list'],
                ['IEEE OUI', 'https://standards-oui.ieee.org/', 'fa-book']
            ].map(l => linkPill(l[0], l[1], l[2])).join('');
            setMsg(msg, vendor ? `Vendor: ${vendor}.` : 'Format valid. Vendor not found in the offline table.', vendor ? 'ok' : 'warn');
        }

        btn.addEventListener('click', run);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
    })();

    // ── File converter (everything stays in the tab) ─────────
    (function initConverter() {
        const modeSel = $('convMode'), fileIn = $('convFile'), drop = $('convDrop');
        const fileInfo = $('convFileInfo'), textIn = $('convText'), runBtn = $('convRun');
        const dl = $('convDownload'), msg = $('convMsg');
        if (!modeSel || !runBtn) return;

        const TEXT_MODES = new Set(['text-pdf', 'md-pdf', 'md-html', 'html-pdf', 'csv-json', 'json-csv']);
        let file = null;
        let lastUrl = null;

        const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

        function need() {
            const m = modeSel.value;
            if (m.indexOf('image-') === 0) return 'image';
            if (m.indexOf('docx-') === 0) return 'docx';
            if (m.indexOf('pdf-') === 0) return 'pdf';
            return 'text';
        }

        function syncMode() {
            const n = need();
            fileIn.accept = n === 'image' ? 'image/*' : n === 'docx' ? '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document' : n === 'pdf' ? '.pdf,application/pdf' : '*/*';
            textIn.hidden = !TEXT_MODES.has(modeSel.value);
            textIn.placeholder = modeSel.value === 'csv-json' ? 'Paste CSV rows here…'
                : modeSel.value === 'json-csv' ? 'Paste a JSON array here…'
                : modeSel.value === 'html-pdf' ? 'Paste HTML fragments here…'
                : modeSel.value.indexOf('md-') === 0 ? 'Paste Markdown here…'
                : 'Paste plain text here…';
            dl.hidden = true;
            setMsg(msg, '');
        }

        function setFile(f) {
            file = f || null;
            if (file) {
                fileInfo.hidden = false;
                fileInfo.textContent = file.name + ' · ' + (file.size / 1024 < 1 ? file.size + ' B' : (file.size / 1024).toFixed(1) + ' KB');
            } else {
                fileInfo.hidden = true;
                fileInfo.textContent = '';
            }
            setMsg(msg, '');
            dl.hidden = true;
        }

        async function textSource() {
            if (file && file.size) return await file.text();
            const t = textIn.value;
            if (!t.trim()) throw new Error('Choose a file or paste content first.');
            return t;
        }

        function baseName() {
            const n = file ? file.name.replace(/\.[^.]+$/, '') : 'converted';
            return n || 'converted';
        }

        function finish(blob, ext) {
            if (lastUrl) URL.revokeObjectURL(lastUrl);
            lastUrl = URL.createObjectURL(blob);
            dl.href = lastUrl;
            dl.download = baseName() + '.' + ext;
            dl.hidden = false;
            setMsg(msg, 'Done. Download the converted file below.', 'ok');
        }

        // ── image helpers ────────────────────────────────────
        async function bitmapOf(f) {
            if (window.createImageBitmap) return await createImageBitmap(f);
            return await new Promise((resolve, reject) => {
                const img = new Image();
                const url = URL.createObjectURL(f);
                img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
                img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be decoded.')); };
                img.src = url;
            });
        }

        function canvasOf(bmp, whiteBg) {
            let w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
            const max = 6000;
            const scale = Math.min(1, max / Math.max(w, h));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(w * scale));
            c.height = Math.max(1, Math.round(h * scale));
            const ctx = c.getContext('2d');
            if (whiteBg) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
            ctx.drawImage(bmp, 0, 0, c.width, c.height);
            return c;
        }

        function blobOf(canvas, type, quality) {
            return new Promise(resolve => canvas.toBlob(b => resolve(b), type, quality));
        }

        async function imageToPdf(f) {
            const bmp = await bitmapOf(f);
            let w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
            const max = 2400;
            const scale = Math.min(1, max / Math.max(w, h));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(w * scale));
            c.height = Math.max(1, Math.round(h * scale));
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(bmp, 0, 0, c.width, c.height);
            const jpegBlob = await blobOf(c, 'image/jpeg', 0.9);
            const bytes = new Uint8Array(await jpegBlob.arrayBuffer());
            return pdfFromJpeg(bytes, c.width, c.height);
        }

        // ── minimal PDF writer ───────────────────────────────
        function buildPdf(objects) {
            const enc = new TextEncoder();
            const chunks = [];
            let len = 0;
            const add = u8 => { chunks.push(u8); len += u8.length; };
            const addStr = s => add(enc.encode(s));
            addStr('%PDF-1.4\n');
            add(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
            const offsets = [];
            objects.forEach((obj, i) => {
                offsets.push(len);
                addStr((i + 1) + ' 0 obj\n' + obj.dict + '\n');
                if (obj.stream) {
                    addStr('stream\n');
                    add(obj.stream);
                    addStr('\nendstream');
                }
                addStr('\nendobj\n');
            });
            const xrefPos = len;
            let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
            offsets.forEach(o => { xref += String(o).padStart(10, '0') + ' 00000 n \n'; });
            xref += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n';
            addStr(xref);
            const out = new Uint8Array(len);
            let p = 0;
            chunks.forEach(c => { out.set(c, p); p += c.length; });
            return new Blob([out], { type: 'application/pdf' });
        }

        function pdfFromJpeg(bytes, iw, ih) {
            const pageW = 595, pageH = 842, margin = 36;
            const scale = Math.min((pageW - margin * 2) / iw, (pageH - margin * 2) / ih);
            const dw = iw * scale, dh = ih * scale;
            const x = (pageW - dw) / 2, y = (pageH - dh) / 2;
            const content = 'q ' + dw.toFixed(2) + ' 0 0 ' + dh.toFixed(2) + ' ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' cm /Im0 Do Q';
            return buildPdf([
                { dict: '<< /Type /Catalog /Pages 2 0 R >>' },
                { dict: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
                { dict: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>' },
                { dict: '<< /Type /XObject /Subtype /Image /Width ' + iw + ' /Height ' + ih + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + bytes.length + ' >>', stream: bytes },
                { dict: '<< /Length ' + content.length + ' >>', stream: new TextEncoder().encode(content) }
            ]);
        }

        function escapePdfText(s) {
            return String(s).replace(/[\t]/g, '    ').replace(/[^\x20-\x7E]/g, '?').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
        }

        function wrapLines(text, maxChars) {
            const out = [];
            String(text).replace(/\r\n?/g, '\n').split('\n').forEach(raw => {
                if (!raw.trim()) { out.push(''); return; }
                let line = '';
                raw.split(/\s+/).filter(Boolean).forEach(word => {
                    let w = word;
                    while (w.length > maxChars) {
                        if (line) { out.push(line); line = ''; }
                        out.push(w.slice(0, maxChars));
                        w = w.slice(maxChars);
                    }
                    if (!line) line = w;
                    else if ((line + ' ' + w).length <= maxChars) line += ' ' + w;
                    else { out.push(line); line = w; }
                });
                if (line) out.push(line);
            });
            return out;
        }

        function buildTextPdf(text) {
            const pageW = 595, pageH = 842, margin = 56, fontSize = 11, leading = 16;
            const maxChars = Math.floor((pageW - margin * 2) / (fontSize * 0.5));
            const lines = wrapLines(text, Math.max(30, maxChars));
            const perPage = Math.floor((pageH - margin * 2) / leading);
            const pages = [];
            for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
            if (!pages.length) pages.push(['']);

            const objects = [
                { dict: '<< /Type /Catalog /Pages 2 0 R >>' },
                { dict: '' },
                { dict: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>' }
            ];
            const kids = pages.map((_, i) => (4 + i * 2) + ' 0 R');
            objects[1].dict = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>';
            pages.forEach((pg, i) => {
                const pageObj = 4 + i * 2;
                const streamObj = pageObj + 1;
                let content = 'BT /F1 ' + fontSize + ' Tf ' + leading + ' TL ' + margin + ' ' + (pageH - margin) + ' Td\n';
                pg.forEach(line => {
                    content += '(' + escapePdfText(line) + ') Tj T*\n';
                });
                content += 'ET';
                const stream = new TextEncoder().encode(content);
                objects.push({ dict: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageW + ' ' + pageH + '] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + streamObj + ' 0 R >>' });
                objects.push({ dict: '<< /Length ' + stream.length + ' >>', stream: stream });
            });
            return buildPdf(objects);
        }

        // ── DOCX reading (zip + document.xml) ────────────────
        async function inflate(bytes, format) {
            if (typeof DecompressionStream === 'undefined') throw new Error('This browser lacks DecompressionStream. Use a recent Chrome, Edge, Firefox or Safari.');
            const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
            return new Uint8Array(await new Response(stream).arrayBuffer());
        }

        async function unzipEntry(buffer, wanted) {
            const dv = new DataView(buffer);
            const bytes = new Uint8Array(buffer);
            let eocd = -1;
            for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 66000); i--) {
                if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
            }
            if (eocd < 0) throw new Error('This is not a valid ZIP/DOCX file.');
            const count = dv.getUint16(eocd + 10, true);
            let off = dv.getUint32(eocd + 16, true);
            for (let n = 0; n < count && n < 5000; n++) {
                if (dv.getUint32(off, true) !== 0x02014b50) break;
                const method = dv.getUint16(off + 10, true);
                const compSize = dv.getUint32(off + 20, true);
                const nameLen = dv.getUint16(off + 28, true);
                const extraLen = dv.getUint16(off + 30, true);
                const commentLen = dv.getUint16(off + 32, true);
                const localOff = dv.getUint32(off + 42, true);
                const name = new TextDecoder().decode(bytes.subarray(off + 46, off + 46 + nameLen));
                if (name === wanted) {
                    const lNameLen = dv.getUint16(localOff + 26, true);
                    const lExtraLen = dv.getUint16(localOff + 28, true);
                    const start = localOff + 30 + lNameLen + lExtraLen;
                    const data = bytes.subarray(start, start + compSize);
                    if (method === 0) return data;
                    if (method === 8) return await inflate(data, 'deflate-raw');
                    throw new Error('Unsupported DOCX compression method ' + method + '.');
                }
                off += 46 + nameLen + extraLen + commentLen;
            }
            throw new Error('word/document.xml was not found in this DOCX.');
        }

        function xmlToText(xml) {
            return xml
                .replace(/<w:tab\/>/g, '\t')
                .replace(/<w:br\/>/g, '\n')
                .replace(/<\/w:p>/g, '\n')
                .replace(/<[^>]+>/g, '')
                .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
                .replace(/&amp;/g, '&')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
        }

        async function docxText(f) {
            const buf = await f.arrayBuffer();
            const xml = await unzipEntry(buf, 'word/document.xml');
            return xmlToText(new TextDecoder().decode(xml));
        }

        // ── DOCX writing (stored zip, Word-compatible) ───────
        const CRC_TABLE = (() => {
            const t = new Uint32Array(256);
            for (let n = 0; n < 256; n++) {
                let c = n;
                for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
                t[n] = c >>> 0;
            }
            return t;
        })();

        function crc32(u8) {
            let c = 0xFFFFFFFF;
            for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
            return (c ^ 0xFFFFFFFF) >>> 0;
        }

        function zipStore(files) {
            const enc = new TextEncoder();
            const parts = [];
            const central = [];
            let offset = 0;
            Object.keys(files).forEach(name => {
                const nameBytes = enc.encode(name);
                const data = enc.encode(files[name]);
                const crc = crc32(data);
                const local = new Uint8Array(30 + nameBytes.length);
                const lv = new DataView(local.buffer);
                lv.setUint32(0, 0x04034b50, true);
                lv.setUint16(4, 20, true);
                lv.setUint16(6, 0x0800, true);
                lv.setUint32(14, crc, true);
                lv.setUint32(18, data.length, true);
                lv.setUint32(22, data.length, true);
                lv.setUint16(26, nameBytes.length, true);
                local.set(nameBytes, 30);
                parts.push(local, data);

                const cen = new Uint8Array(46 + nameBytes.length);
                const cv = new DataView(cen.buffer);
                cv.setUint32(0, 0x02014b50, true);
                cv.setUint16(4, 20, true);
                cv.setUint16(6, 20, true);
                cv.setUint16(8, 0x0800, true);
                cv.setUint32(16, crc, true);
                cv.setUint32(20, data.length, true);
                cv.setUint32(24, data.length, true);
                cv.setUint16(28, nameBytes.length, true);
                cv.setUint32(42, offset, true);
                cen.set(nameBytes, 46);
                central.push(cen);
                offset += local.length + data.length;
            });
            const centralSize = central.reduce((a, c) => a + c.length, 0);
            const end = new Uint8Array(22);
            const ev = new DataView(end.buffer);
            ev.setUint32(0, 0x06054b50, true);
            ev.setUint16(8, central.length, true);
            ev.setUint16(10, central.length, true);
            ev.setUint32(12, centralSize, true);
            ev.setUint32(16, offset, true);
            return new Blob([...parts, ...central, end], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        }

        function docxFromText(text) {
            const body = String(text).replace(/\r\n?/g, '\n').split('\n').map(line =>
                '<w:p><w:r><w:t xml:space="preserve">' + xmlEsc(line) + '</w:t></w:r></w:p>'
            ).join('');
            return zipStore({
                '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
                    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
                    '<Default Extension="xml" ContentType="application/xml"/>' +
                    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
                    '</Types>',
                '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
                    '</Relationships>',
                'word/document.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
                    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body +
                    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>' +
                    '</w:body></w:document>'
            });
        }

        // ── PDF text extraction ──────────────────────────────
        async function pdfText(f) {
            const buf = await f.arrayBuffer();
            const bytes = new Uint8Array(buf);
            const latin = new TextDecoder('latin1').decode(bytes);
            const decoded = new TextDecoder('latin1');
            const texts = [];
            let idx = 0;
            while (idx < latin.length) {
                const sIdx = latin.indexOf('stream', idx);
                if (sIdx < 0) break;
                let start = sIdx + 6;
                if (latin[start] === '\r') start++;
                if (latin[start] === '\n') start++;
                const end = latin.indexOf('endstream', start);
                if (end < 0) break;
                const dict = latin.slice(Math.max(0, sIdx - 500), sIdx);
                let data = bytes.subarray(start, end);
                while (data.length && (data[data.length - 1] === 10 || data[data.length - 1] === 13)) data = data.subarray(0, data.length - 1);
                let content = null;
                if (/\/FlateDecode/.test(dict)) {
                    try { content = decoded.decode(await inflate(data, 'deflate')); } catch (e) { content = null; }
                } else if (/\/Filter/.test(dict)) {
                    content = null; // unsupported filter (DCT, LZW, ASCII85…)
                } else {
                    content = decoded.decode(data);
                }
                if (content && /(Tj|TJ)/.test(content)) {
                    const got = extractPdfStrings(content);
                    if (got) texts.push(got);
                }
                idx = end + 9;
            }
            return texts.join('\n').replace(/\n{3,}/g, '\n\n').trim();
        }

        function extractPdfStrings(src) {
            let out = '';
            let i = 0;
            while (i < src.length) {
                if (src[i] !== '(') { i++; continue; }
                let depth = 1;
                let str = '';
                i++;
                while (i < src.length && depth > 0) {
                    const c = src[i];
                    if (c === '\\') {
                        const n = src[i + 1];
                        i += 2;
                        const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
                        if (n >= '0' && n <= '7') {
                            let oct = n;
                            while (src[i] >= '0' && src[i] <= '7' && oct.length < 3) { oct += src[i]; i++; }
                            str += String.fromCharCode(parseInt(oct, 8));
                        } else {
                            str += map[n] !== undefined ? map[n] : (n || '');
                        }
                        continue;
                    }
                    if (c === '(') { depth++; str += c; i++; continue; }
                    if (c === ')') {
                        depth--;
                        i++;
                        if (depth === 0) break;
                        str += c;
                        continue;
                    }
                    if (c === '\n' || c === '\r') { str += ' '; i++; continue; }
                    str += c;
                    i++;
                }
                let j = i;
                while (j < src.length && /\s/.test(src[j])) j++;
                const isTj = src.slice(j, j + 2) === 'Tj' || src[j] === "'" || src[j] === '"';
                out += str + (isTj ? '\n' : ' ');
            }
            return out.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
        }

        // ── Markdown / CSV helpers ───────────────────────────
        function mdToPlain(md) {
            return String(md).replace(/\r\n?/g, '\n')
                .replace(/```[\s\S]*?```/g, '')
                .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
                .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
                .replace(/^#{1,6}\s+/gm, '')
                .replace(/^>\s?/gm, '')
                .replace(/^[-*+]\s+/gm, '• ')
                .replace(/[*_`~]/g, '')
                .replace(/\n{3,}/g, '\n\n')
                .trim();
        }

        function mdToHtml(md) {
            const e = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const blocks = [];
            let src = String(md).replace(/\r\n?/g, '\n');
            src = src.replace(/```([\w-]*)\n([\s\S]*?)```/g, (m, lang, code) => {
                blocks.push('<pre><code>' + e(code) + '</code></pre>');
                return '\u0000BLOCK' + (blocks.length - 1) + '\u0000';
            });
            const inline = s => e(s)
                .replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, '<img alt="$1" src="$2">')
                .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
                .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
                .replace(/\*([^*]+)\*/g, '<em>$1</em>')
                .replace(/`([^`]+)`/g, '<code>$1</code>');
            let html = '', list = null, para = [];
            const flushPara = () => { if (para.length) { html += '<p>' + inline(para.join(' ')) + '</p>\n'; para = []; } };
            const flushList = () => { if (list) { html += '</' + list + '>\n'; list = null; } };
            src.split('\n').forEach(line => {
                const t = line.trim();
                if (!t) { flushPara(); flushList(); return; }
                const bm = t.match(/^\u0000BLOCK(\d+)\u0000$/);
                if (bm) { flushPara(); flushList(); html += blocks[+bm[1]] + '\n'; return; }
                const h = t.match(/^(#{1,6})\s+(.*)$/);
                if (h) { flushPara(); flushList(); html += '<h' + h[1].length + '>' + inline(h[2]) + '</h' + h[1].length + '>\n'; return; }
                if (/^[-*+]\s+/.test(t)) {
                    flushPara();
                    if (list !== 'ul') { flushList(); html += '<ul>\n'; list = 'ul'; }
                    html += '<li>' + inline(t.replace(/^[-*+]\s+/, '')) + '</li>\n';
                    return;
                }
                if (/^\d+[.)]\s+/.test(t)) {
                    flushPara();
                    if (list !== 'ol') { flushList(); html += '<ol>\n'; list = 'ol'; }
                    html += '<li>' + inline(t.replace(/^\d+[.)]\s+/, '')) + '</li>\n';
                    return;
                }
                if (/^>\s?/.test(t)) { flushPara(); flushList(); html += '<blockquote>' + inline(t.replace(/^>\s?/, '')) + '</blockquote>\n'; return; }
                if (/^(-{3,}|\*{3,})$/.test(t)) { flushPara(); flushList(); html += '<hr>\n'; return; }
                para.push(t);
            });
            flushPara(); flushList();
            return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Converted document</title>' +
                '<style>body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:760px;margin:2.5rem auto;padding:0 1.2rem;line-height:1.7;color:#0f172a}' +
                'pre{background:#0f172a;color:#e2e8f0;padding:1rem;border-radius:10px;overflow:auto}code{background:#f1f5f9;padding:.1em .35em;border-radius:4px;color:#0f172a}' +
                'pre code{background:none;padding:0;color:inherit;font-size:.85rem}blockquote{border-left:4px solid #6366f1;margin-left:0;padding-left:1rem;color:#475569}img{max-width:100%}a{color:#2563eb}</style></head><body>\n' +
                html + '</body></html>';
        }

        function parseCsv(text) {
            const rows = [];
            let row = [], field = '', quoted = false;
            for (let i = 0; i < text.length; i++) {
                const c = text[i];
                if (quoted) {
                    if (c === '"') {
                        if (text[i + 1] === '"') { field += '"'; i++; }
                        else quoted = false;
                    } else field += c;
                } else if (c === '"') quoted = true;
                else if (c === ',') { row.push(field); field = ''; }
                else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
                else if (c === '\r') { /* skip */ }
                else field += c;
            }
            if (field !== '' || row.length) { row.push(field); rows.push(row); }
            return rows;
        }

        function csvToJson(text) {
            const rows = parseCsv(text).filter(r => r.some(x => String(x).trim() !== ''));
            if (!rows.length) return '[]';
            const head = rows[0].map(h => h.trim());
            const out = rows.slice(1).map(r => {
                const o = {};
                head.forEach((h, i) => { o[h || ('column_' + (i + 1))] = r[i] === undefined ? '' : r[i]; });
                return o;
            });
            return JSON.stringify(out, null, 2);
        }

        function jsonToCsv(text) {
            let data = JSON.parse(text);
            if (!Array.isArray(data)) data = [data];
            const keys = Array.from(new Set(data.reduce((a, o) => {
                if (o && typeof o === 'object' && !Array.isArray(o)) a = a.concat(Object.keys(o));
                return a;
            }, [])));
            if (!keys.length) throw new Error('JSON must contain objects with keys.');
            const cell = v => {
                const s = v == null ? '' : String(v);
                return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
            };
            return [keys.join(',')].concat(data.map(o => keys.map(k => cell(o && o[k])).join(','))).join('\n');
        }

        function printHtml(source) {
            const looksHtml = /<([a-z][\w-]*)\b[^>]*>/i.test(source);
            const inner = looksHtml ? source : '<pre>' + xmlEsc(source) + '</pre>';
            const html = /<html[\s>]/i.test(source)
                ? source
                : '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Print</title>' +
                  '<style>body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;margin:2rem;line-height:1.6;color:#111}pre{white-space:pre-wrap}</style></head><body>' + inner + '</body></html>';
            const frame = document.createElement('iframe');
            frame.setAttribute('aria-hidden', 'true');
            frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
            document.body.appendChild(frame);
            const doc = frame.contentDocument || frame.contentWindow.document;
            doc.open();
            doc.write(html);
            doc.close();
            setTimeout(() => {
                try {
                    frame.contentWindow.focus();
                    frame.contentWindow.print();
                } catch (err) { /* user can retry */ }
                setTimeout(() => frame.remove(), 1500);
            }, 250);
        }

        async function convert() {
            const mode = modeSel.value;
            dl.hidden = true;
            setMsg(msg, 'Converting locally…');
            try {
                if (mode.indexOf('image-') === 0) {
                    if (!file || !file.type.startsWith('image/')) throw new Error('Choose an image file first.');
                    if (mode === 'image-pdf') {
                        finish(await imageToPdf(file), 'pdf');
                        return;
                    }
                    const type = mode === 'image-png' ? 'image/png' : mode === 'image-webp' ? 'image/webp' : 'image/jpeg';
                    const ext = type === 'image/jpeg' ? 'jpg' : type.split('/')[1];
                    const bmp = await bitmapOf(file);
                    const c = canvasOf(bmp, type === 'image/jpeg');
                    const blob = await blobOf(c, type, 0.92);
                    if (!blob || blob.type !== type) throw new Error('This browser cannot encode ' + ext.toUpperCase() + '. Try Chrome or Edge.');
                    finish(blob, ext);
                    return;
                }

                if (mode.indexOf('docx-') === 0) {
                    if (!file) throw new Error('Choose a DOCX file first.');
                    const text = await docxText(file);
                    if (!text.trim()) throw new Error('No readable text was found in this DOCX.');
                    if (mode === 'docx-txt') finish(new Blob([text], { type: 'text/plain' }), 'txt');
                    else finish(buildTextPdf(text), 'pdf');
                    return;
                }

                if (mode.indexOf('pdf-') === 0) {
                    if (!file) throw new Error('Choose a PDF file first.');
                    const text = await pdfText(file);
                    if (!text.trim()) throw new Error('No selectable text found — this PDF is likely scanned. OCR is not available offline.');
                    if (mode === 'pdf-txt') finish(new Blob([text], { type: 'text/plain' }), 'txt');
                    else finish(docxFromText(text), 'docx');
                    return;
                }

                if (mode === 'csv-json') {
                    finish(new Blob([csvToJson(await textSource())], { type: 'application/json' }), 'json');
                } else if (mode === 'json-csv') {
                    finish(new Blob([jsonToCsv(await textSource())], { type: 'text/csv' }), 'csv');
                } else if (mode === 'md-html') {
                    finish(new Blob([mdToHtml(await textSource())], { type: 'text/html' }), 'html');
                } else if (mode === 'html-pdf') {
                    const source = await textSource();
                    printHtml(source);
                    setMsg(msg, 'Print dialog opened — choose “Save as PDF” to finish.', 'ok');
                } else {
                    const source = await textSource();
                    finish(buildTextPdf(mode === 'md-pdf' ? mdToPlain(source) : source), 'pdf');
                }
            } catch (err) {
                setMsg(msg, err && err.message ? err.message : 'Conversion failed.', 'err');
            }
        }

        runBtn.addEventListener('click', convert);
        modeSel.addEventListener('change', syncMode);

        drop.addEventListener('click', () => fileIn.click());
        drop.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); }
        });
        fileIn.addEventListener('change', () => setFile(fileIn.files && fileIn.files[0]));
        ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => {
            e.preventDefault();
            drop.classList.add('drag');
        }));
        ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => {
            e.preventDefault();
            drop.classList.remove('drag');
        }));
        drop.addEventListener('drop', e => {
            const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
            if (!f) return;
            try { fileIn.files = e.dataTransfer.files; } catch (err) { /* keep our own reference */ }
            setFile(f);
        });

        syncMode();
    })();

    console.log('[OK] tools.js loaded');
})();
