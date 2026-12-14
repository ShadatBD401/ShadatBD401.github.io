/* ============================================================
   SUPER ADMIN — rename / reorder / hide public sections + brand
   Persists into site_settings.main alongside the rest of the
   admin settings so the public site picks it up on load.
   ============================================================ */
(function () {
    'use strict';

    const DEFAULTS = [
        { id: 'about',          label: 'About',          title: 'About Me',                     subtitle: 'A systems-first technical profile' },
        { id: 'experience',     label: 'Experience',     title: 'Professional Experience',      subtitle: 'Career journey and achievements' },
        { id: 'technical',      label: 'Technical',      title: 'Technical Expertise',          subtitle: 'A layered skill set spanning infrastructure, systems and security' },
        { id: 'projects',       label: 'Projects',       title: 'Infrastructure Projects',      subtitle: 'Hands-on labs demonstrating configuration, integration, redundancy and security' },
        { id: 'certifications', label: 'Certifications', title: 'Certifications & Training',    subtitle: 'Vendor certifications and professional development' },
        { id: 'research',       label: 'Research',       title: 'Security Research',             subtitle: 'Bug bounty work, vulnerability classes and the toolkit behind the findings' },
        { id: 'education',      label: 'Education',      title: 'Education',                    subtitle: 'Academic background and qualifications' },
        { id: 'learning',       label: 'Learning',       title: 'Learning & Knowledge Base',    subtitle: 'Documenting the journey through networking, systems and security' },
        { id: 'notes',          label: 'Notes',          title: 'Notes & Reading',              subtitle: 'Personal notes, book highlights, and study material' },
        { id: 'explore',        label: 'Explore',        title: 'Explore the Lab',              subtitle: 'Recent gallery moments and a live network speed check, one click away' },
        { id: 'contact',        label: 'Contact',        title: 'Get in Touch',                 subtitle: "Have an infrastructure or security challenge? Let's talk." }
    ];

    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const AZ = [
        { page: 'settings',    icon: 'fa-sliders',           label: 'Site settings',        desc: 'Name, title, socials, theme, CV and API keys', key: null },
        { page: 'hero',        icon: 'fa-star',              label: 'Hero stats',           desc: 'The four counters and their labels', key: 'sh_hero_stats' },
        { page: 'about',       icon: 'fa-user',              label: 'About & bio',          desc: 'Bio, domains and interests', key: 'sh_domains' },
        { page: 'experience',  icon: 'fa-briefcase',         label: 'Experience',           desc: 'Roles, dates and highlights', key: 'sh_experience' },
        { page: 'skills',      icon: 'fa-code',              label: 'Technical skills',     desc: 'Skill cards, icons and tags', key: 'sh_skills' },
        { page: 'matrix',      icon: 'fa-chart-simple',      label: 'Skill matrix',         desc: 'Proficiency rows and percentages', key: 'sh_matrix' },
        { page: 'projects',    icon: 'fa-diagram-project',   label: 'Projects',             desc: 'Case studies and links', key: 'sh_projects' },
        { page: 'certifications', icon: 'fa-certificate',    label: 'Certifications',       desc: 'Credentials and verification links', key: 'sh_certifications' },
        { page: 'education',   icon: 'fa-graduation-cap',    label: 'Education',            desc: 'Degrees, institutes and modules', key: 'sh_education' },
        { page: 'posts',       icon: 'fa-newspaper',         label: 'Learning posts',       desc: 'Articles and knowledge-base entries', key: 'sh_posts' },
        { page: 'notes',       icon: 'fa-note-sticky',       label: 'Notes',                desc: 'Personal notes and study material', key: 'sh_notes' },
        { page: 'gallery',     icon: 'fa-images',            label: 'Gallery',              desc: 'Photos, captions and visibility', key: 'sh_gallery', filter: i => i && i.type !== 'video' },
        { page: 'videos',      icon: 'fa-video',             label: 'Videos',               desc: 'Video items in the gallery', key: 'sh_gallery', filter: i => i && i.type === 'video' },
        { page: 'contact-info', icon: 'fa-address-card',     label: 'Contact cards',        desc: 'Email, phone and social cards', key: 'sh_contact_cards' },
        { page: 'tickets',     icon: 'fa-ticket',            label: 'Tickets',              desc: 'Messages submitted from the site', key: null },
        { page: 'activity',    icon: 'fa-clock-rotate-left', label: 'Activity log',         desc: 'Recent admin and content actions', key: null },
        { page: 'super-admin', icon: 'fa-border-all',        label: 'Section titles & order', desc: 'Rename, reorder and hide public sections', scroll: 'saSectionsBlock', key: null }
    ];

    function azCount(entry) {
        if (!entry.key || !window.Utils) return '';
        const items = window.Utils.getItems(entry.key);
        return String(entry.filter ? items.filter(entry.filter).length : items.length);
    }

    function renderAz() {
        const grid = document.getElementById('saAzGrid');
        if (!grid) return;
        grid.innerHTML = AZ.map(entry => {
            const count = azCount(entry);
            return `<button type="button" class="sa-az-card" data-az-page="${entry.page}" ${entry.scroll ? `data-az-scroll="${entry.scroll}"` : ''}>
                <span class="sa-az-icon"><i class="fas ${entry.icon}"></i></span>
                <span class="sa-az-text"><strong>${esc(entry.label)}</strong><small>${esc(entry.desc)}</small></span>
                ${count !== '' ? `<span class="sa-az-meta">${esc(count)}</span>` : '<i class="fas fa-arrow-right sa-az-go"></i>'}
            </button>`;
        }).join('');
    }

    function bindAz() {
        const grid = document.getElementById('saAzGrid');
        if (!grid || grid.dataset.bound === '1') return;
        grid.dataset.bound = '1';
        grid.addEventListener('click', (e) => {
            const card = e.target.closest('[data-az-page]');
            if (!card) return;
            const page = card.dataset.azPage;
            const scrollId = card.dataset.azScroll;
            const link = document.querySelector(`.sidebar-link[data-page="${page}"]`);
            if (link && page !== 'super-admin') {
                link.click();
                return;
            }
            if (scrollId) {
                const target = document.getElementById(scrollId);
                if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    }

    let settings = {};

    async function loadSettings() {
        try {
            const client = await initSupabase();
            const { data } = await client.from('site_settings').select('value').eq('key', 'main').maybeSingle();
            if (data && data.value) settings = data.value;
        } catch (e) {
            settings = {};
        }
        if (!settings || !Object.keys(settings).length) {
            settings = window.Utils.getStorage(window.Utils.STORAGE_KEYS.SETTINGS, {});
        }
        return settings;
    }

    function sectionState(id) {
        const cfg = (settings.sections && settings.sections[id]) || {};
        const def = DEFAULTS.find(d => d.id === id) || {};
        return {
            title: cfg.title || def.title || '',
            subtitle: cfg.subtitle || def.subtitle || '',
            order: typeof cfg.order === 'number' ? cfg.order : DEFAULTS.findIndex(d => d.id === id) + 1,
            hidden: !!cfg.hidden
        };
    }

    function render() {
        const body = document.getElementById('saSectionsBody');
        if (!body) return;
        body.innerHTML = DEFAULTS.map(d => {
            const st = sectionState(d.id);
            return `<tr data-section="${d.id}">
                <td data-label="Section"><span class="sa-section-name"><i class="fas fa-hashtag"></i>${esc(d.label)}<small>#${d.id}</small></span></td>
                <td data-label="Title"><input class="setting-input sa-input" data-field="title" value="${esc(st.title)}" aria-label="${esc(d.label)} title"></td>
                <td data-label="Subtitle"><input class="setting-input sa-input sa-input-wide" data-field="subtitle" value="${esc(st.subtitle)}" aria-label="${esc(d.label)} subtitle"></td>
                <td data-label="Order"><input class="setting-input sa-input sa-order" type="number" min="1" max="99" value="${st.order}" data-field="order" aria-label="${esc(d.label)} order"></td>
                <td data-label="Visible"><label class="sa-check"><input type="checkbox" data-field="hidden" ${st.hidden ? 'checked' : ''}> Hide</label></td>
            </tr>`;
        }).join('');

        const tag = document.getElementById('saTagline');
        if (tag) tag.value = settings.tagline || '';

        renderAz();
    }

    function collect() {
        const sections = {};
        document.querySelectorAll('#saSectionsBody tr[data-section]').forEach(tr => {
            const id = tr.dataset.section;
            const get = f => tr.querySelector(`[data-field="${f}"]`);
            const title = get('title').value.trim();
            const subtitle = get('subtitle').value.trim();
            const order = parseInt(get('order').value, 10);
            sections[id] = {
                title,
                subtitle,
                order: Number.isFinite(order) ? order : 1,
                hidden: get('hidden').checked
            };
        });
        return sections;
    }

    function status(text, kind) {
        const el = document.getElementById('saStatus');
        if (!el) return;
        el.textContent = text;
        el.className = 'sa-status ' + (kind || '');
        if (text) setTimeout(() => { if (el.textContent === text) el.textContent = ''; }, 4000);
    }

    async function persist() {
        window.Utils.setStorage(window.Utils.STORAGE_KEYS.SETTINGS, settings);
        window.dispatchEvent(new Event('sh:settings-ready'));
        try {
            const client = await initSupabase();
            const { error } = await client.from('site_settings').upsert(
                { key: 'main', value: settings, updated_at: new Date().toISOString() },
                { onConflict: 'key' }
            );
            if (error) throw error;
            return true;
        } catch (e) {
            console.warn('[super-admin] save failed:', e);
            return false;
        }
    }

    async function save() {
        settings.sections = collect();
        const tag = document.getElementById('saTagline');
        if (tag) {
            const v = tag.value.trim();
            if (v) settings.tagline = v; else delete settings.tagline;
        }
        status('Saving…');
        const ok = await persist();
        status(ok ? 'Saved — public site updated.' : 'Saved locally; cloud sync failed.', ok ? 'ok' : 'warn');
        if (window.Utils && Utils.logActivity) Utils.logActivity('super_admin_layout_saved', { sections: Object.keys(settings.sections || {}).length });
    }

    function resetDefaults() {
        settings.sections = {};
        delete settings.tagline;
        render();
        status('Defaults restored — press Save to publish.', 'warn');
    }

    async function init() {
        if (!document.getElementById('saSectionsBody')) return;
        await loadSettings();
        render();
        bindAz();
        document.getElementById('saSave')?.addEventListener('click', save);
        document.getElementById('saReset')?.addEventListener('click', resetDefaults);
    }

    document.addEventListener('DOMContentLoaded', init);
    window.AdminSuper = { reload: async () => { await loadSettings(); render(); } };
})();
