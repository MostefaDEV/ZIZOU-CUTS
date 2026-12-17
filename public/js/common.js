/* Shared helpers: language, translations, API calls, dates, icons. */
(function () {
  'use strict';
  const LANGS = ['fr', 'ar', 'en'];
  const DEFAULT = document.documentElement.getAttribute('data-default-lang') || 'fr';
  const LOCALES = { fr: 'fr-DZ', en: 'en-GB', ar: 'ar-DZ' };

  let lang = localStorage.getItem('zz_lang');
  if (!LANGS.includes(lang)) lang = DEFAULT;
  const listeners = [];

  function t(key, vars) {
    const dict = window.I18N[lang] || window.I18N.fr;
    let s = dict[key] ?? window.I18N.fr[key] ?? key;
    if (typeof s === 'string' && vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
    return s;
  }

  /** Pick the right language from a {fr, en, ar} object, falling back to French. */
  function pick(obj) {
    if (!obj || typeof obj !== 'object') return obj || '';
    return obj[lang] || obj.fr || obj.en || obj.ar || '';
  }

  function applyLang() {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => (el.placeholder = t(el.dataset.i18nPh)));
    document.querySelectorAll('[data-i18n-label]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nLabel)));
    document.querySelectorAll('.lang-switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  }

  function setLang(l) {
    if (!LANGS.includes(l) || l === lang) return;
    lang = l;
    localStorage.setItem('zz_lang', l);
    applyLang();
    listeners.forEach((fn) => fn(l));
  }

  function mountLangSwitch(container) {
    container.innerHTML = '';
    const labels = { fr: 'FR', ar: 'ع', en: 'EN' };
    LANGS.forEach((l) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.lang = l;
      b.lang = l;
      b.textContent = labels[l];
      b.setAttribute('aria-label', window.I18N[l]['lang.name']);
      b.addEventListener('click', () => setLang(l));
      container.appendChild(b);
    });
  }

  async function api(path, { method = 'GET', body, form } = {}) {
    const opts = { method, headers: { 'X-Requested-With': 'zizu' }, credentials: 'same-origin' };
    if (form) opts.body = form;
    else if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(path, opts);
    } catch {
      const e = new Error('network');
      e.code = 'network';
      throw e;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(data.error || 'error');
      e.code = data.error || 'generic';
      e.status = res.status;
      e.fields = data.fields || [];
      e.data = data;
      throw e;
    }
    return data;
  }

  // Dates are "YYYY-MM-DD" calendar dates already in Algiers time: format them in UTC.
  const asDate = (d) => new Date(`${d}T12:00:00Z`);
  function fmtDay(d, opts = { weekday: 'long', day: 'numeric', month: 'long' }) {
    return new Intl.DateTimeFormat(LOCALES[lang], { ...opts, timeZone: 'UTC' }).format(asDate(d));
  }
  function weekday(d) {
    return asDate(d).getUTCDay();
  }

  /** Current date/time in Algiers. */
  function nowAlgiers() {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date()).map((x) => [x.type, x.value])
    );
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  }

  function fmtPhone(p) {
    const m = /^\+213(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(p || '');
    return m ? `0${m[1]}${m[2]} ${m[3]} ${m[4]} ${m[5]}` : p;
  }

  function fmtPrice(n, currency = 'DA') {
    return `${new Intl.NumberFormat(LOCALES[lang]).format(n)} ${lang === 'ar' && currency === 'DA' ? 'دج' : currency}`;
  }

  /** Small element builder: h('a.btn', {href}, 'text', child) */
  function h(tag, attrs, ...children) {
    const [name, ...classes] = tag.split('.');
    const el = document.createElement(name || 'div');
    if (classes.length) el.className = classes.join(' ');
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
    return el;
  }

  const ICONS = {
    instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none"/></svg>',
    tiktok: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.6 2h-3.3v13.1a2.9 2.9 0 1 1-2.9-2.9c.3 0 .6 0 .9.1V8.9a6.3 6.3 0 1 0 5.3 6.2V8.4a7.9 7.9 0 0 0 4.4 1.4V6.5a4.5 4.5 0 0 1-4.4-4.5z"/></svg>',
    facebook: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 22v-8.2h2.8l.4-3.2h-3.2V8.5c0-.9.3-1.6 1.6-1.6h1.7V4.1c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3v2.4H7.3v3.2h2.8V22h3.4z"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 20l1.3-3.9A8.5 8.5 0 1 1 8.2 19z"/><path d="M9 8.3c.3-.4.8-.4 1 0l.7 1.5c.1.3 0 .6-.2.8l-.5.5c.6 1.2 1.6 2.2 2.8 2.8l.5-.5c.2-.2.5-.3.8-.2l1.5.7c.4.2.4.7 0 1-.6.7-1.5 1-2.4.7-2.3-.8-4.1-2.6-4.9-4.9-.3-.9 0-1.8.7-2.4z" fill="currentColor" stroke="none"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path class="draw" d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5V20h14v-7.5M12 8.5V20"/><path d="M12 8.5c-1.5-3.5-5.5-3.5-5-1 .3 1.3 2.5 1 5 1zm0 0c1.5-3.5 5.5-3.5 5-1-.3 1.3-2.5 1-5 1z"/></svg>',
    scissors: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><g class="blade-a"><circle cx="6" cy="6" r="3"/><path d="M8.6 7.6L20 18"/></g><g class="blade-b"><circle cx="6" cy="18" r="3"/><path d="M8.6 16.4L20 6"/></g></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    razor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M3 15.5L14.5 4a2 2 0 0 1 2.8 0l.7.7-9.6 9.6z"/><path d="M8.4 14.3l2.3 2.3"/><path d="M10.7 16.6l6.8 3.9a1.5 1.5 0 0 0 2-2l-3.9-6.8"/></svg>',
    comb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="5" rx="1.5"/><path d="M5 10v8M8 10v8M11 10v8M14 10v8M17 10v6M20 10v4"/></svg>',
    clipper: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5h8l1 4H7z"/><path d="M7 6.5h10l-1.2 13a2 2 0 0 1-2 1.8h-3.6a2 2 0 0 1-2-1.8z"/><path d="M10 10.5h4M10 13.5h4"/><path d="M9 2.5V1.5M12 2.5V1.5M15 2.5V1.5"/></svg>',
    mustache: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 11.2c1.3-2.3 3.9-3 5.8-1.6 1.2.9 1.6 2.4 3.2 2.3.6 0 1-.5 1-.5s-.2 3.4-3.6 4.1c-2.7.6-4.9-.8-6.4-2.4-1.5 1.6-3.7 3-6.4 2.4C2.2 14.8 2 11.4 2 11.4s.4.5 1 .5c1.6.1 2-1.4 3.2-2.3 1.9-1.4 4.5-.7 5.8 1.6z"/></svg>',
    brush: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5c0-1 1-1.5 2-1.5h6c1 0 2 .5 2 1.5 0 3-2 5-5 5s-5-2-5-5z"/><path d="M9.5 8.3v2.2h5V8.3"/><path d="M9 10.5h6l-.6 9a1.5 1.5 0 0 1-1.5 1.4h-1.8a1.5 1.5 0 0 1-1.5-1.4z"/></svg>',
    qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1"/><path d="M14 14h2.5v2.5H14zM18 18h2.5v2.5H18zM14 18.5h1.5M18.5 14h2" fill="currentColor"/></svg>',
    hourglass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/></svg>',
  };
  function icon(name, cls = 'icon') {
    const span = document.createElement('span');
    span.className = cls;
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = ICONS[name] || '';
    return span;
  }

  /** Placeholder logo: a brass ring with the brand initials. */
  function monogram(name) {
    const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
    return `<svg viewBox="0 0 120 120" role="img" aria-label="${name}"><circle cx="60" cy="60" r="56" fill="none" stroke="var(--brass)" stroke-width="3"/><circle cx="60" cy="60" r="48" fill="none" stroke="var(--brass)" stroke-width="1" opacity=".5"/><text x="60" y="61" text-anchor="middle" dominant-baseline="central" font-family="Big Shoulders Display, sans-serif" font-weight="800" font-size="52" fill="var(--cream)" letter-spacing="1">${initials}</text></svg>`;
  }

  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Fade/slide elements in as they scroll into view (skipped with reduced motion). */
  function revealOnScroll(root = document) {
    const els = root.querySelectorAll('.reveal:not(.is-in)');
    if (reducedMotion() || !('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('is-in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      }),
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
    );
    els.forEach((el) => io.observe(el));
  }

  function toast(msg, kind = 'info') {
    let box = document.getElementById('toasts');
    if (!box) {
      box = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' });
      document.body.appendChild(box);
    }
    const el = h(`div.toast.toast-${kind}`, {}, msg);
    box.appendChild(el);
    setTimeout(() => el.classList.add('out'), 3200);
    setTimeout(() => el.remove(), 3700);
  }

  /** Remember the client's own bookings on this phone, to link back to their status page. */
  const myBookings = {
    all() {
      try {
        return JSON.parse(localStorage.getItem('zz_bookings') || '[]');
      } catch {
        return [];
      }
    },
    add(b) {
      const list = this.all().filter((x) => x.token !== b.token);
      list.unshift(b);
      localStorage.setItem('zz_bookings', JSON.stringify(list.slice(0, 6)));
    },
  };

  window.Z = {
    t, pick, h, api, icon, monogram, toast, fmtDay, weekday, fmtPhone, fmtPrice, nowAlgiers, reducedMotion,
    revealOnScroll, mountLangSwitch, applyLang, myBookings,
    get lang() { return lang; },
    onLang: (fn) => listeners.push(fn),
  };
})();
