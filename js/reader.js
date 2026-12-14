/* ============================================================
   READING MODE — deep-linkable detail views
   Links are fragment routes: #/project/<id> #/cert/<id>
   #/post/<id> #/skill/<id> #/note/<id> #/education/<id>
   (Legacy ?project= links are accepted and rewritten to a
   fragment immediately, so no query parameters stay in the URL.)
   ============================================================ */
(function () {
    'use strict';

    const TYPES = {
        project:   { key: 'sh_projects',       label: 'Case study',     section: 'projects' },
        cert:      { key: 'sh_certifications', label: 'Certification',  section: 'certifications' },
        post:      { key: 'sh_posts',          label: 'Article',        section: 'learning' },
        skill:     { key: 'sh_skills',         label: 'Competency',     section: 'technical' },
        note:      { key: 'sh_notes',          label: 'Note',           section: 'notes' },
        education: { key: 'sh_education',      label: 'Education',      section: 'education' }
    };

    const overlay   = () => document.getElementById('readerOverlay');
    const articleEl = () => document.getElementById('readerArticle');
    const scrollEl  = () => document.getElementById('readerScroll');
    const contextEl = () => document.getElementById('readerContext');
    const shareEl   = () => document.getElementById('readerShare');
    const extEl     = () => document.getElementById('readerExternal');

    let current = null;
    let lastFocus = null;
    let pushed = false;

    const esc = s => (window.Utils && Utils.esc)
        ? Utils.esc(String(s == null ? '' : s))
        : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const plain = s => (window.Utils && Utils.plainText)
        ? Utils.plainText(s)
        : String(s || '').replace(/[#*_`>\-]/g, ' ').replace(/\s+/g, ' ').trim();

    function collection(type) {
        const meta = TYPES[type];
        if (!meta || !window.Utils) return [];
        const items = Utils.getStorage(meta.key, []);
        return Array.isArray(items) ? items : [];
    }

    function resolve(type, value) {
        if (value && typeof value === 'object') return value;
        const id = String(value);
        return collection(type).find(x => String(x.id) === id) || null;
    }

    function readerUrl(type, id) {
        const base = window.location.origin + window.location.pathname;
        return `${base}#/${type}/${encodeURIComponent(String(id))}`;
    }

    function currentFromUrl() {
        // 1) Fragment route: #/project/<id>
        const m = window.location.hash.match(/^#\/(project|cert|post|skill|note|education)\/([^/?#]+)/);
        if (m) return { type: m[1], id: decodeURIComponent(m[2]) };

        // 2) Legacy query string: ?project=<id> (normalized away below)
        const params = new URLSearchParams(window.location.search);
        for (const type of Object.keys(TYPES)) {
            if (params.has(type)) return { type, id: params.get(type), legacy: true };
        }
        return null;
    }

    function normalizeLegacyUrl() {
        const found = currentFromUrl();
        if (found && found.legacy) {
            const url = new URL(window.location.href);
            Object.keys(TYPES).forEach(t => url.searchParams.delete(t));
            url.hash = `/${found.type}/${encodeURIComponent(found.id)}`;
            history.replaceState(null, '', url);
        }
    }

    function tagsOf(item) {
        const raw = item.keywords || item.tags || '';
        if (Array.isArray(raw)) return raw.map(t => String(t).trim()).filter(Boolean);
        return String(raw).split(/[|,]/).map(t => t.trim().replace(/^#/, '')).filter(Boolean);
    }

    function readMinutes(text) {
        const words = plain(text).split(/\s+/).filter(Boolean).length;
        return Math.max(1, Math.round(words / 200));
    }

    function formatBody(type, item) {
        if (type === 'post') {
            if (typeof window.formatBlogContent === 'function') return window.formatBlogContent(item.content || '');
            if (window.Utils && Utils.richText) return Utils.richText(item.content || '');
        }
        if (type === 'note') {
            const html = item.content || '';
            return /<\/?[a-z][\s\S]*>/i.test(html)
                ? html
                : (window.Utils && Utils.richText ? Utils.richText(html) : `<p>${esc(html).replace(/\n/g, '<br>')}</p>`);
        }
        if (type === 'education') {
            const modules = (Array.isArray(item.modules)
                ? item.modules.map(String)
                : String(item.modules || '').split('|')
            ).map(s => s.trim()).filter(Boolean);
            const text = item.summary || item.description || item.desc || '';
            const facts = [
                item.institution ? `<span><i class="fas fa-school"></i> ${esc(item.institution)}</span>` : '',
                item.grade ? `<span><i class="fas fa-award"></i> ${esc(item.grade)}</span>` : '',
                item.year ? `<span><i class="fas fa-calendar"></i> ${esc(item.year)}</span>` : ''
            ].filter(Boolean);
            return `
                ${facts.length ? `<div class="reader-factrow">${facts.join('')}</div>` : ''}
                ${text ? (window.Utils && Utils.richText ? Utils.richText(text) : `<p>${esc(text)}</p>`) : ''}
                ${modules.length ? `<h2>Modules &amp; coursework</h2><ul class="reader-modules">${
                    modules.map(m => `<li>${esc(m)}</li>`).join('')
                }</ul>` : ''}`;
        }
        const text = item.description || item.desc || item.summary || '';
        if (window.Utils && Utils.richText) return Utils.richText(text);
        return `<p>${esc(text).replace(/\n/g, '<br>')}</p>`;
    }

    function render(type, item) {
        const meta = TYPES[type];
        const body = articleEl();
        if (!body) return;

        const tags = tagsOf(item);
        const title = item.title || 'Untitled';
        const lede = item.summary || item.lede || '';
        const date = item.createdAt || item.date || '';
        const kicker = meta.label + (tags[0] ? ' · ' + tags[0] : '');
        const external = type === 'education' ? '' : (item.link && item.link !== '#' ? item.link : (item.pdf || ''));

        const metaBits = [];
        if (type === 'education' && item.year) {
            metaBits.push(`<span><i class="fas fa-calendar"></i> ${esc(item.year)}</span>`);
        } else if (date) {
            const pretty = window.Utils && Utils.formatDate ? Utils.formatDate(date) : date;
            metaBits.push(`<span><i class="fas fa-calendar"></i> ${esc(pretty)}</span>`);
        }
        if (type === 'post') metaBits.push(`<span><i class="fas fa-clock"></i> ${readMinutes(item.content)} min read</span>`);
        if (type === 'cert' && item.status) {
            metaBits.push(`<span class="reader-chip">${esc(item.status === 'active' ? 'Active certification' : 'Training completed')}</span>`);
        }
        if (type === 'skill' && item.icon) metaBits.push(`<span class="reader-chip">${esc(item.icon)}</span>`);
        if (type === 'education' && item.institution) metaBits.push(`<span class="reader-chip">${esc(item.institution)}</span>`);

        body.innerHTML = `
            <div class="reader-hero">
                <span class="reader-kicker">${esc(kicker)}</span>
                <h1 class="reader-title">${esc(title)}</h1>
                ${lede && type !== 'post' ? `<p class="reader-lede">${esc(plain(lede).slice(0, 260))}</p>` : ''}
                ${metaBits.length ? `<div class="reader-meta">${metaBits.join('')}</div>` : ''}
            </div>
            ${item.image ? `<figure class="reader-figure"><img src="${esc(item.image)}" alt="${esc(title)}" loading="lazy"></figure>` : ''}
            ${tags.length ? `<div class="reader-keywords"><span class="reader-keywords-label"><i class="fas fa-tags"></i> Keywords</span>${
                tags.map(t => `<span class="keyword-chip">${esc(t)}</span>`).join('')
            }</div>` : ''}
            <div class="reader-body">${formatBody(type, item)}</div>
            <div class="reader-end">
                ${external ? `<a class="btn btn-primary" href="${esc(external)}" target="_blank" rel="noopener">
                    <i class="fas fa-external-link-alt"></i> ${type === 'cert' ? 'Verify certificate' : type === 'post' ? 'Open attachment' : 'Open project'}</a>` : ''}
                <button type="button" class="btn btn-outline" id="readerInlineShare">
                    <i class="fas fa-arrow-up-from-bracket"></i> Share this ${esc(meta.label.toLowerCase())}
                </button>
                <a class="btn btn-ghost" href="#${meta.section}" data-reader-close>Back to ${esc(meta.section)}</a>
            </div>`;

        const ctx = contextEl();
        if (ctx) ctx.textContent = `${meta.label} · ${title}`;

        const ext = extEl();
        if (ext) {
            if (external) { ext.href = external; ext.hidden = false; }
            else { ext.hidden = true; ext.removeAttribute('href'); }
        }

        const inline = document.getElementById('readerInlineShare');
        if (inline) inline.addEventListener('click', () => share());
    }

    function safeGallerySrc(raw) {
        try {
            const u = new URL(String(raw || '').trim(), window.location.href);
            if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
        } catch (e) { /* ignore malformed URLs */ }
        return '';
    }

    function galleryShareUrl() {
        const base = window.location.href.split('#')[0].split('?')[0];
        try {
            const u = new URL(base);
            if (/\/gallery\/(index\.html)?$/i.test(u.pathname)) return u.href.replace(/index\.html$/i, '');
            return new URL('gallery/', u).href;
        } catch (e) {
            return base;
        }
    }

    function renderGallery(item) {
        const body = articleEl();
        if (!body) return;

        const title = item.title || item.caption || 'Untitled';
        const desc = String(item.description || '').replace(/\\n/g, '\n').trim();
        const src = safeGallerySrc(item.src);
        const isVideo = item.type === 'video';
        const date = item.createdAt || item.date || '';
        const pretty = date && window.Utils && Utils.formatDate ? Utils.formatDate(date) : date;

        const metaBits = [`<span><i class="fas fa-${isVideo ? 'video' : 'image'}"></i> ${isVideo ? 'Video' : 'Photo'}</span>`];
        if (pretty) metaBits.push(`<span><i class="fas fa-calendar"></i> ${esc(pretty)}</span>`);

        const mediaHtml = src
            ? (isVideo
                ? `<figure class="reader-figure reader-video-figure"><iframe src="${esc(src)}" title="${esc(title)}" allowfullscreen referrerpolicy="no-referrer"></iframe></figure>`
                : `<figure class="reader-figure reader-gallery-figure"><img src="${esc(src)}" alt="${esc(title)}" referrerpolicy="no-referrer"></figure>`)
            : `<div class="reader-gallery-empty"><i class="fas fa-${isVideo ? 'play-circle' : 'image'}"></i></div>`;

        const descHtml = desc
            ? desc.split(/\n\s*\n/).map(para => `<p>${esc(para).replace(/\n/g, '<br>')}</p>`).join('')
            : '';

        body.innerHTML = `
            <div class="reader-hero">
                <span class="reader-kicker">Gallery · ${isVideo ? 'Video' : 'Photo'}</span>
                <h1 class="reader-title">${esc(title)}</h1>
                <div class="reader-meta">${metaBits.join('')}</div>
            </div>
            ${mediaHtml}
            ${descHtml ? `<div class="reader-body">${descHtml}</div>` : ''}
            <div class="reader-end">
                ${src ? `<a class="btn btn-primary" href="${esc(src)}" target="_blank" rel="noopener">
                    <i class="fas fa-expand"></i> Open full size</a>` : ''}
                <button type="button" class="btn btn-outline" id="readerInlineShare">
                    <i class="fas fa-arrow-up-from-bracket"></i> Share this gallery item
                </button>
                <button type="button" class="btn btn-ghost">
                    <i class="fas fa-arrow-left"></i> Back to gallery
                </button>
            </div>`;

        const ctx = contextEl();
        if (ctx) ctx.textContent = `Gallery · ${title}`;

        const ext = extEl();
        if (ext) { ext.hidden = true; ext.removeAttribute('href'); }

        const inline = document.getElementById('readerInlineShare');
        if (inline) inline.addEventListener('click', () => share());

        const backBtn = body.querySelector('.reader-end .btn-ghost');
        if (backBtn) backBtn.addEventListener('click', () => close());
    }

    function openGallery(item) {
        if (!item || !overlay()) return false;
        current = { type: 'gallery', item };
        renderGallery(item);

        const ov = overlay();
        lastFocus = document.activeElement;
        ov.classList.add('open', 'reader-gallery');
        ov.setAttribute('aria-hidden', 'false');
        document.documentElement.classList.add('reader-open');

        const scroller = scrollEl();
        if (scroller) scroller.scrollTop = 0;
        document.documentElement.style.setProperty('--reader-progress', '0%');

        const closeBtn = ov.querySelector('.reader-close');
        if (closeBtn) setTimeout(() => closeBtn.focus({ preventScroll: true }), 60);
        return true;
    }

    function share() {
        if (!current) return;
        const url = current.type === 'gallery' ? galleryShareUrl() : readerUrl(current.type, current.item.id);
        const title = current.item.title || current.item.caption || document.title;
        if (navigator.share) {
            navigator.share({ title, url }).catch(err => {
                if (err && err.name === 'AbortError') return;
                copy(url);
            });
        } else {
            copy(url);
        }
    }

    function copy(text) {
        return navigator.clipboard.writeText(text)
            .then(() => window.Utils && Utils.showToast('Link copied to clipboard', 'success'))
            .catch(() => window.Utils && Utils.showToast('Could not copy the link', 'error'));
    }

    function open(type, value, opts) {
        const item = resolve(type, value);
        if (!item || !overlay()) return false;
        current = { type, item };
        render(type, item);

        const ov = overlay();
        lastFocus = document.activeElement;
        ov.classList.remove('reader-gallery');
        ov.classList.add('open');
        ov.setAttribute('aria-hidden', 'false');
        document.documentElement.classList.add('reader-open');

        const scroller = scrollEl();
        if (scroller) scroller.scrollTop = 0;
        document.documentElement.style.setProperty('--reader-progress', '0%');

        if (!opts || !opts.fromHistory) {
            const url = readerUrl(type, item.id);
            if (window.location.href !== url) {
                history.pushState({ shReader: true, type, id: item.id }, '', url);
                pushed = true;
            }
        }

        const closeBtn = ov.querySelector('.reader-close');
        if (closeBtn) setTimeout(() => closeBtn.focus({ preventScroll: true }), 60);
        return true;
    }

    function close(fromPop) {
        const ov = overlay();
        if (!ov || !ov.classList.contains('open')) return;
        const wasGallery = current && current.type === 'gallery';
        ov.classList.remove('open', 'reader-gallery');
        ov.setAttribute('aria-hidden', 'true');
        document.documentElement.classList.remove('reader-open');
        current = null;

        if (!fromPop && pushed && history.state && history.state.shReader) {
            pushed = false;
            history.back();
            return;
        }
        pushed = false;
        if (!fromPop && !wasGallery) {
            const url = new URL(window.location.href);
            Object.keys(TYPES).forEach(t => url.searchParams.delete(t));
            url.hash = '';
            history.replaceState(null, '', url);
        }
        if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    }

    function openFromUrl() {
        const found = currentFromUrl();
        if (!found) return;
        const item = resolve(found.type, found.id);
        if (!item) return;
        open(found.type, item, { fromHistory: true });
    }

    // ── Events ──────────────────────────────────────────────
    document.addEventListener('click', (e) => {
        const shareBtn = e.target.closest('[data-reader-share]');
        if (shareBtn) {
            e.preventDefault();
            e.stopPropagation();
            const type = shareBtn.dataset.readerShare;
            const item = resolve(type, shareBtn.dataset.id);
            if (!item) return;
            const url = readerUrl(type, item.id);
            if (navigator.share) {
                navigator.share({ title: item.title || document.title, url })
                    .catch(err => { if (!err || err.name !== 'AbortError') copy(url); });
            } else {
                copy(url);
            }
            return;
        }

        const trigger = e.target.closest('[data-reader]');
        if (trigger && !e.target.closest('[data-reader-share]')) {
            const type = trigger.dataset.reader;
            const item = resolve(type, trigger.dataset.id);
            if (!item) return;
            e.preventDefault();
            open(type, item);
        }
    });

    document.addEventListener('keydown', (e) => {
        if (!current) return;
        if (e.key === 'Escape') { e.preventDefault(); close(); }
    });

    window.addEventListener('popstate', () => {
        if (currentFromUrl()) openFromUrl();
        else close(true);
    });
    window.addEventListener('hashchange', () => {
        if (currentFromUrl()) openFromUrl();
        else close(true);
    });

    document.addEventListener('DOMContentLoaded', () => {
        const ov = overlay();
        if (!ov) return;

        normalizeLegacyUrl();

        ov.querySelectorAll('[data-reader-close]').forEach(btn => {
            btn.addEventListener('click', (e) => { e.preventDefault(); close(); });
        });
        const shareBtn = shareEl();
        if (shareBtn) shareBtn.addEventListener('click', share);

        const scroller = scrollEl();
        if (scroller) {
            scroller.addEventListener('scroll', () => {
                const max = scroller.scrollHeight - scroller.clientHeight;
                const pct = max > 0 ? (scroller.scrollTop / max) * 100 : 0;
                document.documentElement.style.setProperty('--reader-progress', pct.toFixed(2) + '%');
            }, { passive: true });
        }

        setTimeout(openFromUrl, 50);
        window.addEventListener('sh:content-loaded', () => {
            if (!current && currentFromUrl()) openFromUrl();
        });
    });

    window.SHReader = { open, close, openGallery, current: () => current };

    console.log('[OK] reader.js loaded');
})();
