// Mobile menu, light/dark theme toggle, interactive tabs, and lightbox.
// The page remains fully functional without JavaScript.
(() => {
  // Mobile menu
  const menuBtn = document.querySelector('.menu-btn');
  const menu = document.getElementById('menu');
  const setOpen = (open) => {
    menu?.classList.toggle('open', open);
    menuBtn?.setAttribute('aria-expanded', String(open));
  };
  menuBtn?.addEventListener('click', () => setOpen(!menu?.classList.contains('open')));
  menu?.addEventListener('click', (e) => e.target.closest('a') && setOpen(false));

  // Close the "Οδηγοί / Guides" dropdown on outside click or Escape
  const navDd = document.querySelector('.nav-dd');
  if (navDd) {
    document.addEventListener('click', (e) => {
      if (navDd.open && !navDd.contains(e.target)) navDd.open = false;
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && navDd.open) navDd.open = false;
    });
  }

  // Theme toggle (no cookies, localStorage only)
  const themeBtn = document.getElementById('theme-toggle');
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  };
  themeBtn?.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.classList.add('no-trans');
    document.documentElement.dataset.theme = next;
    void document.documentElement.offsetWidth;
    document.documentElement.classList.remove('no-trans');
    try {
      localStorage.setItem('ruru-theme', next);
    } catch {}
  });

  // Helper: switch tabs using keyboard arrow keys (← / →)
  const wireArrows = (tabs) => {
    tabs.forEach((tab, i) => {
      tab.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
        next.focus();
        next.click();
      });
    });
  };

  // Interactive hero showcase (5 tabs)
  const stage = document.querySelector('[data-hero-stage]');
  if (stage) {
    const tabs = [...stage.querySelectorAll('.stage-tab')];
    wireArrows(tabs);
    const img = document.getElementById('hero-img');
    const zoomBtn = document.getElementById('hero-zoom');
    const caption = document.getElementById('hero-caption');
    for (const tab of tabs) {
      tab.addEventListener('click', () => {
        for (const t of tabs) {
          const active = t === tab;
          t.classList.toggle('is-active', active);
          t.setAttribute('aria-selected', String(active));
        }
        const src = tab.dataset.src;
        const alt = tab.dataset.alt || '';
        if (img && src) {
          img.src = src;
          img.alt = alt;
        }
        if (zoomBtn && src) zoomBtn.dataset.full = src;
        if (caption) caption.textContent = tab.dataset.caption || '';
      });
    }
  }

  // Section tabs (Analysis & Training)
  for (const wb of document.querySelectorAll('[data-tabs]')) {
    const tabs = [...wb.querySelectorAll('[data-tab-idx]')];
    wireArrows(tabs);
    const panels = [...wb.querySelectorAll('[data-panel-idx]')];
    for (const tab of tabs) {
      tab.addEventListener('click', () => {
        const idx = tab.dataset.tabIdx;
        for (const t of tabs) {
          const active = t.dataset.tabIdx === idx;
          t.classList.toggle('is-active', active);
          t.setAttribute('aria-selected', String(active));
        }
        for (const p of panels) {
          const active = p.dataset.panelIdx === idx;
          p.classList.toggle('is-active', active);
          p.hidden = !active;
        }
      });
    }
  }

  // Install guide (Windows SmartScreen / macOS Gatekeeper) shown right when Download is clicked
  const wireDlModal = (modalId, triggerSel) => {
    const modal = document.getElementById(modalId);
    if (!modal?.showModal) return;
    for (const a of document.querySelectorAll(triggerSel)) {
      a.addEventListener('click', () => {
        setTimeout(() => {
          if (!modal.open) modal.showModal();
        }, 120);
      });
    }
    modal.addEventListener('click', (e) => {
      if (e.target === modal || e.target.closest('[data-dl-close]')) modal.close();
    });
  };
  wireDlModal('dl-modal', '[data-dl-guide]');
  wireDlModal('dl-modal-mac', '[data-dl-mac]');

  // Copy Terminal command in the macOS modal
  for (const btn of document.querySelectorAll('[data-copy-cmd]')) {
    btn.addEventListener('click', async () => {
      const cmd = btn.dataset.copyCmd || '';
      const label = btn.querySelector('span');
      const prev = label?.textContent || '';
      let ok = false;
      try {
        await navigator.clipboard.writeText(cmd);
        ok = true;
      } catch {
        const ta = document.createElement('textarea');
        ta.value = cmd;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          ok = document.execCommand('copy');
        } catch {}
        ta.remove();
      }
      if (ok && label) {
        label.textContent = btn.dataset.copied || 'Copied';
        btn.classList.add('is-copied');
        setTimeout(() => {
          label.textContent = prev;
          btn.classList.remove('is-copied');
        }, 2000);
      }
    });
  }

  // Image lightbox
  const box = document.getElementById('lightbox');
  if (!box?.showModal) return;
  const big = box.querySelector('img');
  for (const z of document.querySelectorAll('.zoom')) {
    z.addEventListener('click', () => {
      if (!big) return;
      big.src = z.dataset.full || z.querySelector('img')?.src || '';
      big.alt = z.querySelector('img')?.alt || '';
      box.showModal();
    });
  }
  box.addEventListener('click', (e) => {
    if (e.target === box || e.target.closest('.lightbox-close')) box.close();
  });
})();
