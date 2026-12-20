// DCS Better Camera — Docs Site Interactivity & Auto-Versioning
(function () {
  const html = document.documentElement;
  const themeBtn = document.getElementById('theme-toggle');
  const menuBtn = document.getElementById('menu-toggle');
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  const toast = document.getElementById('toast');

  // --- Theme toggle ---
  const savedTheme = localStorage.getItem('dcs-manual-theme');
  if (savedTheme === 'light' || savedTheme === 'dark') {
    html.setAttribute('data-theme', savedTheme);
  }
  function syncThemeLabel() {
    if (!themeBtn) return;
    const isLight = html.getAttribute('data-theme') === 'light';
    themeBtn.setAttribute('aria-label', isLight ? 'Switch to dark theme' : 'Switch to light theme');
    themeBtn.innerHTML = isLight
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
  }
  syncThemeLabel();
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const next = html.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
      html.setAttribute('data-theme', next);
      localStorage.setItem('dcs-manual-theme', next);
      syncThemeLabel();
    });
  }

  // --- Auto-update latest version from GitHub Releases ---
  const RELEASE_API = 'https://api.github.com/repos/Feeleeps/DCS-Better-Camera/releases/latest';
  const CACHE_KEY = 'dcs-cam-latest-release';
  const CACHE_TTL_MS = 15 * 60 * 1000;

  function compareSemver(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    }
    return 0;
  }

  function getBakedVersion() {
    const el = document.querySelector('[data-version]');
    return el ? String(el.textContent || '').trim().replace(/^v/i, '') : '0.0.0';
  }

  function applyReleaseData(data) {
    if (!data || !data.tag_name) return false;
    const raw = String(data.tag_name).replace(/^v/i, '');
    // Never let a stale cached or CDN-delayed API response downgrade a newer baked-in version.
    if (compareSemver(raw, getBakedVersion()) < 0) return false;
    const tag = 'v' + raw;
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const installer = assets.find((a) => /setup.*\.exe$/i.test(a.name || ''));
    const releaseUrl = data.html_url || 'https://github.com/Feeleeps/DCS-Better-Camera/releases/latest';

    document.querySelectorAll('[data-version]').forEach((el) => {
      el.textContent = tag;
    });
    document.querySelectorAll('[data-version-raw]').forEach((el) => {
      el.textContent = raw;
    });
    document.querySelectorAll('[data-installer-name]').forEach((el) => {
      el.textContent = installer ? installer.name : `DCS-Better-Camera-Setup-${raw}.exe`;
    });
    document.querySelectorAll('[data-installer-url]').forEach((el) => {
      if (installer && installer.browser_download_url) {
        el.setAttribute('href', installer.browser_download_url);
      } else {
        el.setAttribute('href', releaseUrl);
      }
    });
    document.querySelectorAll('[data-release-url]').forEach((el) => {
      el.setAttribute('href', releaseUrl);
    });
    return true;
  }

  function loadLatestVersion() {
    try {
      const cached = sessionStorage.getItem(CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.ts && Date.now() - parsed.ts < CACHE_TTL_MS) {
          if (applyReleaseData(parsed.data)) {
            return;
          }
          sessionStorage.removeItem(CACHE_KEY);
        }
      }
    } catch (_) {
      // ignore storage errors
    }

    fetch(RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !data.tag_name) return;
        if (applyReleaseData(data)) {
          try {
            sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
          } catch (_) {
            // ignore storage errors
          }
        }
      })
      .catch(() => {
        // offline or rate-limited — keep baked-in version
      });
  }
  loadLatestVersion();

  // --- Mobile sidebar drawer ---
  function closeSidebar() {
    sidebar && sidebar.classList.remove('open');
    backdrop && backdrop.classList.remove('open');
  }
  if (menuBtn && sidebar) {
    menuBtn.addEventListener('click', () => {
      const open = sidebar.classList.toggle('open');
      backdrop && backdrop.classList.toggle('open', open);
    });
  }
  if (backdrop) {
    backdrop.addEventListener('click', closeSidebar);
  }
  document.querySelectorAll('.sidebar .nav-link').forEach((link) => {
    link.addEventListener('click', closeSidebar);
  });

  // --- Active section scrollspy (manual page) ---
  const navLinks = Array.from(document.querySelectorAll('.sidebar .nav-link[href^="#"]'));
  if (navLinks.length > 0) {
    const sectionMap = new Map();
    navLinks.forEach((link) => {
      const id = link.getAttribute('href').slice(1);
      const el = document.getElementById(id);
      if (el) sectionMap.set(id, { el, link });
    });

    function updateActiveNav() {
      const scrollPos = window.scrollY + 120;
      let activeId = null;
      for (const [id, { el }] of sectionMap.entries()) {
        if (el.offsetTop <= scrollPos) {
          activeId = id;
        }
      }
      if (!activeId && sectionMap.size > 0) {
        activeId = sectionMap.keys().next().value;
      }
      navLinks.forEach((l) => l.classList.remove('active'));
      if (activeId && sectionMap.has(activeId)) {
        sectionMap.get(activeId).link.classList.add('active');
      }
    }
    window.addEventListener('scroll', updateActiveNav, { passive: true });
    updateActiveNav();
  }

  // --- Anchor copy toast ---
  let toastTimer = null;
  function showToast(msg) {
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  }

  document.querySelectorAll('.anchor-link').forEach((a) => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      const href = a.getAttribute('href');
      if (!href) return;
      history.replaceState(null, '', href);
      const fullUrl = window.location.href;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(fullUrl)
          .then(() => showToast('Link copied'))
          .catch(() => showToast('Updated URL hash'));
      }
      const target = document.querySelector(href);
      if (target) target.scrollIntoView({ behavior: 'smooth' });
    });
  });

  // --- Interactive keybind category filter ---
  const filterPills = document.querySelectorAll('.filter-pill[data-kb-filter]');
  const kbRows = document.querySelectorAll('#keybinds-table tbody tr[data-kb-cat]');
  filterPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const filter = pill.getAttribute('data-kb-filter');
      filterPills.forEach((p) => p.classList.toggle('active', p === pill));
      kbRows.forEach((row) => {
        const cat = row.getAttribute('data-kb-cat');
        row.hidden = filter !== 'all' && cat !== filter;
      });
    });
  });

  // --- Client-side search (on pages with .doc-section) ---
  if (searchInput && searchResults) {
    const searchIndex = [];
    document.querySelectorAll('.doc-section').forEach((section) => {
      const groupTitle = section.querySelector('h2')
        ? section.querySelector('h2').textContent.replace('#', '').trim()
        : 'Manual';
      if (section.id) {
        const firstP = section.querySelector('p');
        searchIndex.push({
          id: section.id,
          group: 'Section',
          title: groupTitle,
          text: (section.textContent || '').replace(/\s+/g, ' ').trim(),
          snippet: firstP ? firstP.textContent.trim() : '',
        });
      }
      section.querySelectorAll('h3[id]').forEach((h3) => {
        const title = h3.textContent.replace('#', '').trim();
        let snippet = '';
        let bodyText = title + ' ';
        let next = h3.nextElementSibling;
        while (next && !['H2', 'H3'].includes(next.tagName)) {
          const t = (next.textContent || '').replace(/\s+/g, ' ').trim();
          bodyText += t + ' ';
          if (!snippet && next.tagName === 'P') snippet = t;
          next = next.nextElementSibling;
        }
        searchIndex.push({
          id: h3.id,
          group: groupTitle,
          title,
          text: bodyText,
          snippet: snippet || groupTitle,
        });
      });
    });

    function escapeHtml(str) {
      return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function renderSearch(query) {
      const q = query.trim().toLowerCase();
      if (!q) {
        searchResults.hidden = true;
        searchResults.innerHTML = '';
        return;
      }
      const tokens = q.split(/\s+/).filter(Boolean);
      const matches = searchIndex
        .map((entry) => {
          const hayTitle = entry.title.toLowerCase();
          const hayText = entry.text.toLowerCase();
          let score = 0;
          for (const tok of tokens) {
            if (hayTitle.includes(tok)) score += 6;
            else if (hayText.includes(tok)) score += 1;
            else return null;
          }
          return { entry, score };
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);

      if (matches.length === 0) {
        searchResults.innerHTML = '<div class="search-result-empty">No matches found.</div>';
        searchResults.hidden = false;
        return;
      }

      searchResults.innerHTML = matches
        .map(({ entry }) => {
          const short = entry.snippet.length > 105
            ? entry.snippet.slice(0, 102).trim() + '…'
            : entry.snippet;
          return `<a class="search-result-item" href="#${entry.id}">
            <div class="search-result-group">${escapeHtml(entry.group)}</div>
            <div class="search-result-title">${escapeHtml(entry.title)}</div>
            <div class="search-result-snippet">${escapeHtml(short)}</div>
          </a>`;
        })
        .join('');
      searchResults.hidden = false;

      searchResults.querySelectorAll('.search-result-item').forEach((item) => {
        item.addEventListener('click', () => {
          searchResults.hidden = true;
          searchInput.blur();
        });
      });
    }

    searchInput.addEventListener('input', (e) => renderSearch(e.target.value));
    searchInput.addEventListener('focus', (e) => {
      if (e.target.value.trim()) renderSearch(e.target.value);
    });
    document.addEventListener('click', (e) => {
      if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
        searchResults.hidden = true;
      }
    });
    document.addEventListener('keydown', (e) => {
      if (
        e.key === '/' &&
        document.activeElement !== searchInput &&
        !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)
      ) {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key === 'Escape' && document.activeElement === searchInput) {
        searchResults.hidden = true;
        searchInput.blur();
      }
    });
  }
})();
