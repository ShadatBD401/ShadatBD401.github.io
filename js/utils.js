/* ============================================================
   UTILITY FUNCTIONS
   ============================================================ */

// ── Storage Keys ─────────────────────────────────────────────
const STORAGE_KEYS = {
    TICKETS: 'sh_tickets',
    POSTS: 'sh_posts',
    PROJECTS: 'sh_projects',
    CERTS: 'sh_certifications',
    SKILLS: 'sh_skills',
    ADMIN_SESSION: 'sh_admin_session',
    THEME: 'sh_theme',
    SETTINGS: 'sh_settings',
    SUBSCRIBERS: 'sh_subscribers',
    ACTIVITY_LOG: 'sh_activity_log'
};

// ── ID Generation ────────────────────────────────────────────
function uid() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
}

function ticketId() {
    const prefix = 'TKT';
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = Math.random().toString(36).substr(2, 4).toUpperCase();
    return `${prefix}-${timestamp}-${random}`;
}

// ── Storage Helpers ──────────────────────────────────────────
function getStorage(key, defaultValue = null) {
    try {
        const item = localStorage.getItem(key);
        return item ? JSON.parse(item) : defaultValue;
    } catch (e) {
        console.error(`Error reading ${key} from storage:`, e);
        return defaultValue;
    }
}

function setStorage(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch (e) {
        console.error(`Error writing ${key} to storage:`, e);
        return false;
    }
}

function removeStorage(key) {
    try {
        localStorage.removeItem(key);
        return true;
    } catch (e) {
        console.error(`Error removing ${key} from storage:`, e);
        return false;
    }
}

// ── DOM Helpers ──────────────────────────────────────────────
function $(selector) {
    return document.querySelector(selector);
}

function $$(selector) {
    return document.querySelectorAll(selector);
}

function createElement(tag, className, innerHTML) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (innerHTML) el.innerHTML = innerHTML;
    return el;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Alias for escapeHtml
const esc = escapeHtml;

function formatDate(dateString) {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });
}

function formatDateTime(dateString) {
    const date = new Date(dateString);
    return date.toLocaleString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function timeAgo(dateString) {
    const date = new Date(dateString);
    const now = new Date();
    const seconds = Math.floor((now - date) / 1000);
    
    const intervals = [
        { label: 'year', seconds: 31536000 },
        { label: 'month', seconds: 2592000 },
        { label: 'week', seconds: 604800 },
        { label: 'day', seconds: 86400 },
        { label: 'hour', seconds: 3600 },
        { label: 'minute', seconds: 60 }
    ];
    
    for (const interval of intervals) {
        const count = Math.floor(seconds / interval.seconds);
        if (count >= 1) {
            return `${count} ${interval.label}${count > 1 ? 's' : ''} ago`;
        }
    }
    
    return 'Just now';
}

// ── Toast Notifications ──────────────────────────────────────
function showToast(message, type = 'success', duration = 3000) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    
    const icons = {
        success: 'fa-check-circle',
        error: 'fa-times-circle',
        warning: 'fa-exclamation-triangle',
        info: 'fa-info-circle'
    };
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
        <i class="fas ${icons[type] || icons.success}"></i>
        <span class="toast-message">${escapeHtml(message)}</span>
    `;
    
    container.appendChild(toast);
    
    setTimeout(() => {
        toast.classList.add('hiding');
        setTimeout(() => toast.remove(), 300);
    }, duration);
}

// ── Modal Helpers ────────────────────────────────────────────
function openModal(title, content) {
    const overlay = document.getElementById('modalOverlay');
    const titleEl = document.getElementById('modalTitle');
    const bodyEl = document.getElementById('modalBody');
    
    if (!overlay || !titleEl || !bodyEl) return;
    
    titleEl.textContent = title;
    bodyEl.innerHTML = content;
    overlay.classList.add('open');
    document.body.classList.add('modal-open');
}

function closeModal() {
    const overlay = document.getElementById('modalOverlay');
    if (!overlay) return;

    overlay.classList.remove('open', 'gallery-reader');
    document.body.classList.remove('modal-open');

    const modal = document.getElementById('modal');
    if (modal) {
        modal.style.maxWidth = '';
        modal.style.width = '';
        modal.style.minWidth = '';
    }

    const titleEl = document.getElementById('modalTitle');
    if (titleEl) titleEl.style.display = '';
}

// ── Theme Management ─────────────────────────────────────────
function getTheme() {
    return getStorage(STORAGE_KEYS.THEME, 'dark');
}

function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    setStorage(STORAGE_KEYS.THEME, theme);
    updateThemeIcon(theme);
}

function toggleTheme() {
    const current = getTheme();
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    setStorage(STORAGE_KEYS.THEME, next);
    
    // Inline icon update — no dependency on updateThemeIcon
    const toggle = document.getElementById('themeToggle');
    if (toggle) {
        const icon = toggle.querySelector('i');
        if (icon) {
            icon.className = next === 'dark' ? 'fas fa-moon' : 'fas fa-sun';
        }
    }
    
    return next;
}

function updateThemeIcon(theme) {
    const toggle = document.getElementById('themeToggle');
    if (!toggle) return;
    
    const icon = toggle.querySelector('i');
    if (icon) {
        icon.className = theme === 'dark' ? 'fas fa-moon' : 'fas fa-sun';
    }
}

// ── Scroll Helpers ───────────────────────────────────────────
function scrollToSection(sectionId) {
    const section = document.getElementById(sectionId);
    if (section) {
        const navHeight = document.getElementById('navbar')?.offsetHeight || 80;
        const top = section.offsetTop - navHeight;
        window.scrollTo({ top, behavior: 'smooth' });
    }
}

function getScrollY() {
    return window.scrollY || window.pageYOffset || 0;
}

// ── Validation Helpers ───────────────────────────────────────
function isValidEmail(email) {
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return re.test(email);
}

function isValidUrl(url) {
    try {
        new URL(url);
        return true;
    } catch {
        return false;
    }
}

function sanitizeInput(input) {
    return input
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#x27;')
        .replace(/\//g, '&#x2F;');
}

// ── File Helpers ─────────────────────────────────────────────
function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function readFileAsText(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsText(file);
    });
}

function downloadFile(content, filename, type = 'text/plain') {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

// ── String Helpers ───────────────────────────────────────────
function truncate(str, length = 100) {
    if (str.length <= length) return str;
    return str.slice(0, length).trim() + '...';
}

function slugify(str) {
    return str
        .toLowerCase()
        .trim()
        .replace(/[^\w\s-]/g, '')
        .replace(/[\s_-]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
}

// ── Rich text (safe markdown subset) ─────────────────────────
// Supports: # headings, **bold**, *italic*, `code`, ``` fences,
// - / 1. lists, > quotes, --- rules, [links](url), ![img](url),
// and \r\n / \n line breaks. Input is escaped first, so admin
// content can never inject markup or scripts.
function safeHref(raw) {
    const u = String(raw || '').trim();
    if (!u) return '';
    if (/^(https?:\/\/|mailto:|tel:)/i.test(u)) return u;
    if (/^(\/|#|\.\/|\.\.\/)/.test(u)) return u;
    return '';
}

function inlineFormat(escaped) {
    let s = escaped;
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,!?;:])/g, '$1<em>$2</em>');
    s = s.replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?;:])/g, '$1<em>$2</em>');
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, url) => {
        const href = safeHref(url.replace(/&amp;/g, '&'));
        return href ? `<img src="${href.replace(/"/g, '&quot;')}" alt="${alt}" loading="lazy">` : m;
    });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
        const href = safeHref(url.replace(/&amp;/g, '&'));
        if (!href) return label;
        const ext = /^https?:/i.test(href) ? ' target="_blank" rel="noopener"' : '';
        return `<a href="${href.replace(/"/g, '&quot;')}"${ext}>${label}</a>`;
    });
    return s;
}

function richText(input, opts = {}) {
    if (input === null || input === undefined) return '';
    if (opts.allowHtml) return String(input);

    let text = String(input)
        .replace(/\\r\\n/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\\t/g, '\t')
        .replace(/\r\n?/g, '\n');
    if (!text.trim()) return '';

    const lines = text.split('\n');
    const blocks = [];
    let para = [];
    let list = null;      // { tag:'ul'|'ol', items:[] }
    let quote = [];
    let fence = null;     // { lang, lines:[] }

    const flushPara = () => {
        if (para.length) {
            blocks.push(`<p>${inlineFormat(escapeHtml(para.join('\n'))).replace(/\n/g, '<br>')}</p>`);
            para = [];
        }
    };
    const flushList = () => {
        if (list) {
            blocks.push(`<${list.tag}>${list.items.map(i => `<li>${i}</li>`).join('')}</${list.tag}>`);
            list = null;
        }
    };
    const flushQuote = () => {
        if (quote.length) {
            blocks.push(`<blockquote>${inlineFormat(escapeHtml(quote.join('\n'))).replace(/\n/g, '<br>')}</blockquote>`);
            quote = [];
        }
    };
    const flushAll = () => { flushPara(); flushList(); flushQuote(); };

    for (const rawLine of lines) {
        const line = rawLine.replace(/\t/g, '  ');
        const trimmed = line.trim();

        // fenced code block
        const fenceMatch = /^```([\w+#.-]*)\s*$/.exec(trimmed);
        if (fence) {
            if (fenceMatch) {
                const code = escapeHtml(fence.lines.join('\n'));
                blocks.push(`<pre><code${fence.lang ? ` class="language-${escapeHtml(fence.lang)}"` : ''}>${code}</code></pre>`);
                fence = null;
            } else {
                fence.lines.push(rawLine);
            }
            continue;
        }
        if (fenceMatch) { flushAll(); fence = { lang: fenceMatch[1], lines: [] }; continue; }

        if (!trimmed) { flushAll(); continue; }

        const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed);
        if (heading) {
            flushAll();
            const level = heading[1].length;
            blocks.push(`<h${level}>${inlineFormat(escapeHtml(heading[2].trim()))}</h${level}>`);
            continue;
        }

        if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { flushAll(); blocks.push('<hr>'); continue; }

        if (/^>\s?/.test(trimmed)) {
            flushPara(); flushList();
            quote.push(trimmed.replace(/^>\s?/, ''));
            continue;
        }
        flushQuote();

        const ul = /^[-*•+]\s+(.*)$/.exec(trimmed);
        const ol = /^\d+[.)]\s+(.*)$/.exec(trimmed);
        if (ul || ol) {
            flushPara();
            const tag = ul ? 'ul' : 'ol';
            if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
            let item = (ul ? ul[1] : ol[1]).trim();
            item = item.replace(/^\[( |x|X)\]\s*/, (m, c) => c.toLowerCase() === 'x' ? '☑ ' : '☐ ');
            list.items.push(inlineFormat(escapeHtml(item)));
            continue;
        }
        flushList();

        para.push(line.replace(/\s+$/, ''));
    }
    if (fence) {
        blocks.push(`<pre><code>${escapeHtml(fence.lines.join('\n'))}</code></pre>`);
    }
    flushAll();

    return blocks.join('\n');
}

function plainText(input) {
    return String(input || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[#*_`>~\-|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

// ── Array Helpers ────────────────────────────────────────────
function sortByOrder(items, options = {}) {
    const { includeHidden = false } = options;
    const filtered = includeHidden
        ? items
        : items.filter(i => i.hidden !== true);

    return [...filtered].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

function sortByDate(items, field = 'createdAt', desc = true) {
    return [...items].sort((a, b) => {
        const dateA = new Date(a[field] || 0);
        const dateB = new Date(b[field] || 0);
        return desc ? dateB - dateA : dateA - dateB;
    });
}

function groupBy(items, key) {
    return items.reduce((groups, item) => {
        const group = item[key] || 'Other';
        groups[group] = groups[group] || [];
        groups[group].push(item);
        return groups;
    }, {});
}

// ── Debounce & Throttle ──────────────────────────────────────
function debounce(fn, delay = 300) {
    let timeout;
    return (...args) => {
        clearTimeout(timeout);
        timeout = setTimeout(() => fn(...args), delay);
    };
}

function throttle(fn, limit = 100) {
    let inThrottle;
    return (...args) => {
        if (!inThrottle) {
            fn(...args);
            inThrottle = true;
            setTimeout(() => inThrottle = false, limit);
        }
    };
}

// ── Copy to Clipboard ────────────────────────────────────────
async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        showToast('Copied to clipboard!', 'success');
        return true;
    } catch (e) {
        console.error('Copy failed:', e);
        showToast('Failed to copy', 'error');
        return false;
    }
}

// ── Random Helpers ───────────────────────────────────────────
function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomChoice(arr) {
    return arr[Math.floor(Math.random() * arr.length)];
}

// ── Local Data Management ────────────────────────────────────
function getItems(key) {
    return getStorage(key, []);
}

function saveItems(key, items) {
    return setStorage(key, items);
}

function addItem(key, item) {
    const items = getItems(key);
    items.push(item);
    return saveItems(key, items);
}

function updateItem(key, id, updates) {
    const items = getItems(key);
    const index = items.findIndex(item => item.id === id);
    if (index > -1) {
        items[index] = { ...items[index], ...updates };
        return saveItems(key, items);
    }
    return false;
}

function deleteItem(key, id) {
    const items = getItems(key);
    const filtered = items.filter(item => item.id !== id);
    return saveItems(key, filtered);
}

// ── Activity Logging ─────────────────────────────────────────
function logActivity(action, details = {}) {
    const logs = getStorage(STORAGE_KEYS.ACTIVITY_LOG, []);
    logs.unshift({
        id: uid(),
        action,
        details,
        timestamp: new Date().toISOString(),
        user: getStorage(STORAGE_KEYS.ADMIN_SESSION, {}).username || 'system'
    });
    
    // Keep only last 100 logs
    if (logs.length > 100) logs.length = 100;
    
    setStorage(STORAGE_KEYS.ACTIVITY_LOG, logs);
}

function getActivityLog() {
    return getStorage(STORAGE_KEYS.ACTIVITY_LOG, []);
}

// ── Google Drive image helpers ───────────────────────────────
// lh3.googleusercontent.com is the same CDN Gmail/Photos use. It serves a
// properly resized, sharp image. Drive's thumbnail endpoint re-encodes far
// softer, which is why small avatars looked blurry.
function driveFileId(value) {
    if (!value) return '';
    const str = String(value);
    if (!/(?:drive\.google\.com|googleusercontent\.com)/i.test(str)) return '';
    const m = str.match(/(?:[?&]id=|\/d\/)([A-Za-z0-9_-]{10,})/);
    return m ? m[1] : '';
}

function driveImage(source, size, id) {
    const fileId = (id && /^[A-Za-z0-9_-]{10,}$/.test(String(id))) ? String(id) : driveFileId(source);
    const width = Math.max(16, Math.round(Number(size) || 160));
    if (fileId) return `https://lh3.googleusercontent.com/d/${fileId}=w${width}`;
    const url = typeof source === 'string' ? source : '';
    if (!url) return '';
    if (/googleusercontent\.com\/d\//.test(url)) return url.replace(/=(?:w|h|s)\d+.*$/, `=w${width}`);
    return /^https?:\/\//i.test(url) ? url : '';
}

function driveSrcset(source, widths, id) {
    const fileId = (id && /^[A-Za-z0-9_-]{10,}$/.test(String(id))) ? String(id) : driveFileId(source);
    if (!fileId || !Array.isArray(widths) || !widths.length) return '';
    return widths.map(w => `${driveImage(source, w, fileId)} ${w}w`).join(', ');
}

// ── Export for use in other files ────────────────────────────
window.Utils = {
    uid,
    ticketId,
    getStorage,
    setStorage,
    removeStorage,
    $,
    $$,
    createElement,
    escapeHtml,
    esc,
    formatDate,
    formatDateTime,
    timeAgo,
    showToast,
    openModal,
    closeModal,
    getTheme,
    setTheme,
    toggleTheme,
    scrollToSection,
    isValidEmail,
    isValidUrl,
    sanitizeInput,
    readFileAsDataURL,
    readFileAsText,
    downloadFile,
    truncate,
    slugify,
    capitalize,
    richText,
    plainText,
    safeHref,
    sortByOrder,
    sortByDate,
    groupBy,
    debounce,
    throttle,
    copyToClipboard,
    randomInt,
    randomChoice,
    getItems,
    saveItems,
    addItem,
    updateItem,
    deleteItem,
    logActivity,
    getActivityLog,
    driveFileId,
    driveImage,
    driveSrcset,
    STORAGE_KEYS
};
