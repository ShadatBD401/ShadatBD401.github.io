/* ============================================================
   SITE SETTINGS LOADER
   Fetches site settings from Supabase and applies them to:
     - Navbar avatar
     - Hero profile photo
     - Nav links visibility (if present)
     - Profile photo viewer (click either avatar)
   Works on any public page (index, gallery, tools).
   ============================================================ */

(async function () {
    'use strict';

    // Body may not exist yet because this script runs from <head>
    if (!document.body) {
        await new Promise(resolve => {
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', resolve, { once: true });
            } else {
                resolve();
            }
        });
    }
    // Don't run on admin — admin has its own logic
    if (document.body && document.body.classList.contains('admin-body')) return;
    if (typeof Utils === 'undefined') return;

    // ── Load remote settings, fall back to the local cache ─────
    let settings = Utils.getStorage(Utils.STORAGE_KEYS.SETTINGS, {});
    if (typeof initSupabase === 'function') {
        try {
            const client = await initSupabase();
            const { data, error } = await client
                .from('site_settings')
                .select('value')
                .eq('key', 'main')
                .maybeSingle();
            if (error) throw error;
            if (data && data.value) {
                settings = data.value;
                Utils.setStorage(Utils.STORAGE_KEYS.SETTINGS, settings);
                console.log('⬇️ Loaded remote settings');
            } else {
                console.log('[settings-loader] No remote settings, using local cache');
            }
        } catch (e) {
            console.warn('[settings-loader] Could not load remote settings:', e.message);
        }
    } else {
        console.warn('[settings-loader] Supabase not available, using local cache');
    }

    if (!settings || !Object.keys(settings).length) return;

    const displayName = settings.displayName || 'Shadat Hossain';
    const userRole = settings.title || '';

    // Build an <img> through the DOM so a settings value can never
    // break out of an attribute.
    function makeAvatar(imgSource, imgId, widths, sizes, alt) {
        const src = Utils.driveImage(imgSource, widths[0], imgId);
        if (!src) return null;
        const img = document.createElement('img');
        img.src = Utils.driveImage(imgSource, widths[widths.length - 1], imgId);
        const srcset = Utils.driveSrcset(imgSource, widths, imgId);
        if (srcset) {
            img.srcset = srcset;
            img.sizes = sizes;
        }
        img.alt = alt;
        img.decoding = 'async';
        img.fetchPriority = 'high';
        return img;
    }

    // ── Navbar avatar (logo underneath stays as the fallback) ─
    const navAvatar = document.getElementById('navAvatar');
    if (navAvatar && Utils.driveImage(settings.profileImage, 1200, settings.profileImageId)) {
        navAvatar.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
        });
        const oldImg = navAvatar.querySelector('img');
        if (oldImg) oldImg.remove();
        const img = makeAvatar(
            settings.profileImage,
            settings.profileImageId,
            [80, 160, 240, 320],
            '40px',
            displayName
        );
        if (img) {
            img.width = 40;
            img.height = 40;
            img.addEventListener('error', () => {
                navAvatar.classList.remove('has-photo');
                navAvatar.querySelector('.nav-avatar-ring')?.remove();
                img.remove();
            }, { once: true });
            navAvatar.appendChild(img);
            navAvatar.classList.add('has-photo');
            if (!navAvatar.querySelector('.nav-avatar-ring')) {
                const ring = document.createElement('span');
                ring.className = 'nav-avatar-ring';
                ring.setAttribute('aria-hidden', 'true');
                navAvatar.appendChild(ring);
            }
        }
    }

    // ── Hero profile photo (floats over the terminal) ─────────
    const heroTerminal = document.querySelector('.hero-terminal');
    if (heroTerminal && (settings.heroImage || settings.heroImageId)) {
        let heroAvatar = document.getElementById('heroProfileImg');
        if (!heroAvatar) {
            heroAvatar = document.createElement('div');
            heroAvatar.id = 'heroProfileImg';
            heroTerminal.style.position = 'relative';
            heroTerminal.appendChild(heroAvatar);
        }
        const img = makeAvatar(
            settings.heroImage,
            settings.heroImageId,
            [320, 480, 640, 800],
            '(max-width: 480px) 80px, (max-width: 1024px) 100px, 130px',
            userRole ? `${displayName} — ${userRole}` : displayName
        );
        if (img) {
            heroAvatar.replaceChildren(img);
            img.addEventListener('error', () => heroAvatar.remove(), { once: true });
        }
    }

    // Logo name + role
    const logoName = document.querySelector('.logo-name');
    if (logoName && settings.displayName) logoName.textContent = settings.displayName;

    const logoRole = document.querySelector('.logo-role');
    if (logoRole && settings.title) logoRole.textContent = settings.title;

    // Section visibility — hide nav links
    const visibility = settings.visibility || {};
    const sectionMap = {
        about: 'about', experience: 'experience', technical: 'technical',
        projects: 'projects', certifications: 'certifications',
        education: 'education', learning: 'learning',
        gallery: 'gallery', contact: 'contact', notes: 'notes'
    };
    Object.entries(sectionMap).forEach(([key, id]) => {
        const navLink = document.querySelector(`.nav-link[data-section="${id}"]`);
        const section = document.getElementById(id);
        if (visibility[key] === false) {
            if (navLink) navLink.style.display = 'none';
            if (section) section.style.display = 'none';
        }
    });

    // Tell the rest of the website that settings (and avatar) are ready
    window.dispatchEvent(new CustomEvent('sh:settings-ready', { detail: settings }));
})();
