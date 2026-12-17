/* Zizu's admin side. */
(function () {
  'use strict';
  const { t, h, icon, pick } = Z;
  const $ = (id) => document.getElementById(id);
  const GOAL = 10;

  const state = { tab: 'schedule', bookings: [], today: null, day: null, clients: [], settings: null, openClient: null };

  async function api(path, opts) {
    try {
      return await Z.api(path, opts);
    } catch (e) {
      if (e.status === 401) showLogin();
      throw e;
    }
  }

  function errMsg(e) {
    const key = `admin.err.${e.code}`;
    if (window.I18N.fr[key]) return t(key);
    if (window.I18N.fr[`err.${e.code}`]) return t(`err.${e.code}`);
    return t(e.code === 'network' ? 'err.network' : 'err.generic');
  }
  const fail = (e) => Z.toast(errMsg(e), 'error');

  async function busy(btn, fn) {
    btn.classList.add('is-loading');
    btn.disabled = true;
    try {
      return await fn();
    } finally {
      btn.classList.remove('is-loading');
      btn.disabled = false;
    }
  }

  // ---------- Auth ----------
  function showLogin() {
    $('app').hidden = true;
    $('login').hidden = false;
    $('password').focus();
  }

  async function showApp() {
    $('login').hidden = true;
    $('app').hidden = false;
    switchTab(state.tab);
  }

  async function login(e) {
    e.preventDefault();
    $('loginError').textContent = '';
    const btn = e.target.querySelector('button[type=submit]');
    try {
      await busy(btn, () => Z.api('/api/admin/login', { method: 'POST', body: { password: $('password').value } }));
      $('password').value = '';
      showApp();
    } catch (ex) {
      $('loginError').textContent = ex.code === 'wrong_password' ? t('admin.wrongPassword') : errMsg(ex);
    }
  }

  // ---------- Tabs ----------
  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    document.querySelectorAll('.panel').forEach((p) => (p.hidden = p.id !== `tab-${tab}`));
    if (tab === 'schedule') loadBookings();
    if (tab === 'clients') loadClients();
    if (tab === 'site') loadSettings();
    if (tab === 'qr') loadQr();
  }

  // ---------- Schedule ----------
  async function loadBookings() {
    try {
      const data = await api('/api/admin/bookings');
      state.bookings = data.bookings;
      state.today = data.today;
      if (!state.day) state.day = data.today;
      renderSchedule();
    } catch (e) {
      if (e.status !== 401) fail(e);
    }
  }

  function addDays(d, n) {
    const x = new Date(`${d}T12:00:00Z`);
    x.setUTCDate(x.getUTCDate() + n);
    return x.toISOString().slice(0, 10);
  }

  function renderSchedule() {
    const pending = state.bookings.filter((b) => b.status === 'pending');
    const badge = $('pendingBadge');
    badge.hidden = !pending.length;
    badge.textContent = String(pending.length);

    const strip = $('aDays');
    strip.innerHTML = '';
    for (let i = 0; i <= 14; i++) {
      const d = addDays(state.today, i);
      const dayB = state.bookings.filter((b) => b.date === d && (b.status === 'pending' || b.status === 'accepted'));
      const hasPending = dayB.some((b) => b.status === 'pending');
      strip.appendChild(
        h('button.a-day', { type: 'button', 'aria-pressed': String(d === state.day), onclick: () => { state.day = d; renderSchedule(); } },
          hasPending ? h('span.dot', { 'aria-hidden': 'true' }) : null,
          h('span.wd', {}, i === 0 ? t('book.today') : Z.fmtDay(d, { weekday: 'short' })),
          h('span.dn', {}, String(Number(d.slice(8)))),
          h('span.cnt', {}, dayB.length ? `${dayB.length} ✂` : '·'))
      );
    }

    const list = $('aBookings');
    list.innerHTML = '';
    const items = state.bookings.filter((b) => b.date === state.day);
    const head = h('p.a-summary', {}, Z.fmtDay(state.day), pending.length ? ` · ${t('admin.pendingCount', { n: pending.length })}` : '');
    list.appendChild(head);
    if (!items.length) return list.appendChild(h('p.a-empty', {}, t('admin.noBookings')));
    items.forEach((b) => list.appendChild(bookingCard(b)));
  }

  function bookingCard(b) {
    const wa = `https://wa.me/${b.phone.replace(/^\+/, '')}`;
    const actions = h('div.bk-actions');
    const act = (label, cls, fn) => {
      const btn = h(`button.btn.${cls}`, { type: 'button' }, h('span.btn-label', {}, label), h('span.spinner', { 'aria-hidden': 'true' }));
      btn.addEventListener('click', () => busy(btn, fn).catch(fail));
      return btn;
    };
    const decide = (action) => async () => {
      try {
        await api(`/api/admin/bookings/${b.id}/${action}`, { method: 'POST' });
      } catch (e) {
        if (e.code !== 'not_changed') throw e;
        Z.toast(t('admin.err.not_changed'));
      }
      await loadBookings();
    };
    if (b.status === 'pending') {
      actions.append(act(t('admin.accept'), 'btn-ok', decide('accept')), act(t('admin.decline'), 'btn-danger', decide('decline')));
    }
    if (b.status === 'accepted') {
      if (b.haircut_logged) actions.append(h('span.pill.pill-accepted', {}, `✓ ${t('admin.logged')}`));
      else if (b.gift_due) {
        const g = h('button.btn.btn-primary', { type: 'button' }, icon('gift'), t('admin.giveGift'));
        g.addEventListener('click', () => openClient(b.client_id));
        actions.append(g);
      } else {
        actions.append(act(t('admin.done'), 'btn-primary', async () => {
          const r = await api(`/api/admin/bookings/${b.id}/done`, { method: 'POST' });
          Z.toast(`${b.name}: ${r.count} / ${GOAL}${r.giftDue ? ' 🎁' : ''}`);
          await loadBookings();
        }));
      }
      actions.append(act(t('admin.cancel'), 'btn-danger', async () => {
        if (!confirm(t('admin.confirmCancel'))) return;
        await decide('decline')();
      }));
    }
    return h(`article.bk.st-${b.status}`, {},
      h('div.bk-time', {}, b.time),
      h('div.bk-head', {},
        h('button.link-btn.bk-name', { type: 'button', onclick: () => openClient(b.client_id) }, fullName(b)),
        h(`span.pill.pill-${b.status}`, {}, t(`status.${b.status}`)),
        b.gift_due ? h('span.pill.pill-gift', {}, `🎁 ${t('admin.giftDue')}`) : null),
      h('div.bk-meta', {},
        h('a', { href: `tel:${b.phone}`, dir: 'ltr' }, Z.fmtPhone(b.phone)),
        b.instagram ? h('a', { href: `https://instagram.com/${b.instagram}`, target: '_blank', rel: 'noopener', dir: 'ltr' }, `@${b.instagram}`) : null,
        h('a', { href: wa, target: '_blank', rel: 'noopener' }, 'WhatsApp'),
        h('span.loy', {}, `${b.haircut_count} / ${GOAL}`)),
      actions);
  }

  const fullName = (x) => [x.name, x.family_name].filter(Boolean).join(' ');

  // ---------- Clients ----------
  let searchTimer = null;
  async function loadClients() {
    try {
      const q = $('cSearch').value;
      const data = await api(`/api/admin/clients?q=${encodeURIComponent(q)}`);
      state.clients = data.clients;
      renderClients();
    } catch (e) {
      if (e.status !== 401) fail(e);
    }
  }

  function ring(count) {
    return h('span.ring', { style: `--p:${(count / GOAL) * 100}`, 'aria-label': `${count} / ${GOAL}` }, h('span', {}, `${count}/${GOAL}`));
  }

  function renderClients() {
    const list = $('cList');
    list.innerHTML = '';
    if (!state.clients.length) return list.appendChild(h('p.a-empty', {}, t('admin.noClients')));
    state.clients.forEach((c) =>
      list.appendChild(
        h(`button.cl${c.gift_due ? '.is-gift' : ''}`, { type: 'button', onclick: () => openClient(c.id) },
          ring(c.haircut_count),
          h('span.cl-main', {}, h('span.cl-name', {}, fullName(c)), h('span.cl-sub', {}, `${Z.fmtPhone(c.phone)}${c.instagram ? ` · @${c.instagram}` : ''}`)),
          c.gift_due ? h('span.pill.pill-gift', {}, `🎁 ${t('admin.giftDue')}`) : null)
      )
    );
  }

  async function addClient(e) {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button');
    try {
      await busy(btn, () => api('/api/admin/clients', { method: 'POST', body: { name: f.name.value, familyName: f.familyName.value, phone: f.phone.value } }));
      f.reset();
      f.hidden = true;
      await loadClients();
    } catch (ex) {
      if (ex.code === 'validation') {
        const p = ex.fields.map((x) => x.path);
        Z.toast(p.includes('phone') ? t('err.invalid_phone') : p.includes('familyName') ? t('err.familyName') : t('err.name'), 'error');
      } else fail(ex);
    }
  }

  // Client sheet
  async function openClient(id) {
    state.openClient = id;
    try {
      const data = await api(`/api/admin/clients/${id}`);
      renderSheet(data);
      const sheet = $('sheet');
      if (sheet.hidden) {
        sheet.hidden = false;
        document.body.style.overflow = 'hidden';
        sheet.querySelector('.sheet-close').focus();
      }
    } catch (e) {
      fail(e);
    }
  }

  function closeSheet() {
    $('sheet').hidden = true;
    document.body.style.overflow = '';
    state.openClient = null;
    if (state.tab === 'clients') loadClients();
    if (state.tab === 'schedule') loadBookings();
  }

  function fmtWhen(iso) {
    return new Intl.DateTimeFormat({ fr: 'fr-DZ', en: 'en-GB', ar: 'ar-DZ' }[Z.lang], {
      timeZone: 'Africa/Algiers', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(new Date(iso));
  }

  function renderSheet({ client: c, history, bookings }) {
    const box = $('sheetContent');
    box.innerHTML = '';
    const reload = () => openClient(c.id);
    const act = (label, cls, fn, ico) => {
      const btn = h(`button.btn.${cls}`, { type: 'button' }, ico ? icon(ico) : null, h('span.btn-label', {}, label), h('span.spinner', { 'aria-hidden': 'true' }));
      btn.addEventListener('click', () => busy(btn, fn).then(reload).catch(fail));
      return btn;
    };

    const stamps = h('div.mini-stamps', { 'aria-hidden': 'true' });
    for (let i = 1; i <= GOAL; i++) {
      const s = h('span', { class: i === GOAL ? `gift${c.gift_due ? ' ready' : ''}` : i <= c.haircut_count ? 'on' : '' });
      if (i <= c.haircut_count) s.style.animationDelay = `${i * 40}ms`;
      stamps.appendChild(s);
    }

    const card = h(`div.cd-card${c.gift_due ? '.is-gift' : ''}`, {});
    if (c.gift_due) card.appendChild(h('div.gift-flag', {}, icon('gift'), t('admin.giftDue')));
    card.append(h('p.cd-count', {}, `${c.haircut_count} / ${GOAL}`), stamps);

    const actions = h('div.cd-actions');
    if (c.gift_due) {
      actions.appendChild(giftPicker(c, reload));
    } else {
      actions.appendChild(act(t('admin.plusOne'), 'btn-primary.btn-xl', () => api(`/api/admin/clients/${c.id}/haircut`, { method: 'POST' }), 'scissors'));
    }
    if (c.haircut_count > 0) actions.appendChild(act(t('admin.undo'), 'btn-ghost', () => api(`/api/admin/clients/${c.id}/undo`, { method: 'POST' })));
    card.appendChild(actions);

    const hist = h('ul.hist');
    history.forEach((e) => {
      const label = e.type === 'gift' ? t('admin.ev.gift', { gift: e.gift }) : t(`admin.ev.${e.type}`, { n: e.count_after, goal: GOAL });
      hist.appendChild(h('li', {}, h('span', { class: `ev-${e.type}` }, label), h('span.when', {}, fmtWhen(e.created_at))));
    });

    const bk = h('ul.hist');
    bookings.forEach((b) =>
      bk.appendChild(h('li', {}, h('span', {}, `${Z.fmtDay(b.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${b.time}`), h(`span.pill.pill-${b.status}`, {}, t(`status.${b.status}`))))
    );

    box.append(
      h('h2.cd-name', { id: 'sheetTitle' }, fullName(c)),
      h('p.cd-sub', {},
        h('a', { href: `tel:${c.phone}`, dir: 'ltr' }, Z.fmtPhone(c.phone)),
        c.instagram ? h('a', { href: `https://instagram.com/${c.instagram}`, target: '_blank', rel: 'noopener', dir: 'ltr' }, `@${c.instagram}`) : null),
      card,
      history.length ? h('h3.cd-h', {}, t('admin.history')) : null,
      history.length ? hist : null,
      bookings.length ? h('h3.cd-h', {}, t('admin.bookings')) : null,
      bookings.length ? bk : null
    );
  }

  function giftPicker(c, reload) {
    const wrap = h('div.gift-picker', { style: 'flex-basis:100%' });
    const suggestions = pick(state.settings?.giftSuggestions) || ['Coupe offerte', 'Protéine', 'Créatine'];
    let chosen = '';
    const other = h('input', { maxlength: 80, placeholder: t('admin.giftOther'), hidden: true });
    const giveBtn = h('button.btn.btn-primary.btn-xl', { type: 'button', disabled: true }, icon('gift'), h('span.btn-label', {}, t('admin.giveGift')), h('span.spinner', { 'aria-hidden': 'true' }));
    const opts = h('div.gift-options', { role: 'group', 'aria-label': t('admin.giftChoose') });
    const choose = (val, btn) => {
      opts.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      other.hidden = val !== null;
      chosen = val ?? other.value.trim();
      giveBtn.disabled = !chosen;
      if (val === null) other.focus();
    };
    suggestions.forEach((s) => {
      const b = h('button.btn.btn-ghost.btn-s', { type: 'button', 'aria-pressed': 'false' }, s);
      b.addEventListener('click', () => choose(s, b));
      opts.appendChild(b);
    });
    const ob = h('button.btn.btn-ghost.btn-s', { type: 'button', 'aria-pressed': 'false' }, t('admin.giftOther'));
    ob.addEventListener('click', () => choose(null, ob));
    opts.appendChild(ob);
    other.addEventListener('input', () => {
      chosen = other.value.trim();
      giveBtn.disabled = !chosen;
    });
    giveBtn.addEventListener('click', () =>
      busy(giveBtn, () => api(`/api/admin/clients/${c.id}/gift`, { method: 'POST', body: { gift: chosen } }))
        .then(() => {
          Z.toast(t('admin.giftGiven', { gift: chosen }));
          reload();
        })
        .catch(fail)
    );
    wrap.append(h('p.cd-h', {}, t('admin.giftChoose')), opts, other, giveBtn);
    return wrap;
  }

  // ---------- Site settings ----------
  async function loadSettings() {
    try {
      state.settings = await api('/api/admin/settings');
      renderSettings();
    } catch (e) {
      if (e.status !== 401) fail(e);
    }
  }

  const TIMES = [];
  for (let m = 6 * 60; m <= 24 * 60 - 30; m += 30) TIMES.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  const timeSelect = (value, label) => {
    const s = h('select', { 'aria-label': label, dir: 'ltr' });
    TIMES.forEach((tm) => s.appendChild(h('option', { value: tm, selected: tm === value }, tm)));
    return s;
  };

  function renderSettings() {
    const s = state.settings;
    // Hours
    const he = $('hoursEdit');
    he.innerHTML = '';
    const days = t('days.long');
    [6, 0, 1, 2, 3, 4, 5].forEach((d) => {
      const hr = s.hours.find((x) => x.day === d);
      const open = timeSelect(hr.open, `${days[d]} open`);
      const close = timeSelect(hr.close, `${days[d]} close`);
      const chk = h('input', { type: 'checkbox', checked: !hr.closed });
      const row = h(`div.h-row${hr.closed ? '.is-closed' : ''}`, { dataset: { day: String(d) } },
        h('span.h-name', {}, days[d]),
        h('label.toggle', {}, chk, t('admin.open')),
        h('div.h-times', {}, open, h('span', { 'aria-hidden': 'true' }, '–'), close));
      chk.addEventListener('change', () => row.classList.toggle('is-closed', !chk.checked));
      he.appendChild(row);
    });

    // Services
    const se = $('servicesEdit');
    se.innerHTML = '';
    s.services.forEach((svc) => se.appendChild(serviceRow(svc)));

    // Products
    const pe = $('productsEdit');
    pe.innerHTML = '';
    s.products.forEach((p) => pe.appendChild(productRow(p)));

    // Socials & address
    const sf = $('socialsForm');
    ['instagram', 'tiktok', 'facebook', 'whatsapp'].forEach((k) => (sf.elements[k].value = s.socials?.[k] || ''));
    $('adLine').value = s.address?.line || '';
    $('adQuery').value = s.address?.mapQuery || '';

    // Logo
    $('logoPreview').innerHTML = s.logo ? `<img src="${s.logo}" alt="">` : Z.monogram(document.querySelector('.a-brand').textContent);
    $('logoRemove').hidden = !s.logo;
  }

  const i18nInputs = (obj, max, multiline) =>
    ['fr', 'ar', 'en'].map((l) =>
      h('div', {}, h('p.lang-tag', {}, l.toUpperCase()),
        h(multiline ? 'textarea' : 'input', { 'data-lang': l, maxlength: max, dir: l === 'ar' ? 'rtl' : 'ltr', lang: l, 'aria-label': l }, multiline ? obj?.[l] || '' : null))
    ).map((el) => {
      const inp = el.querySelector('[data-lang]');
      if (!multiline) inp.value = obj?.[el.querySelector('[data-lang]').dataset.lang] || '';
      return el;
    });
  const readI18n = (root) => Object.fromEntries([...root.querySelectorAll('[data-lang]')].map((i) => [i.dataset.lang, i.value.trim()]));

  function serviceRow(svc) {
    const isNew = !svc.id;
    const names = h('div.row-line', {}, ...i18nInputs(svc.name, 60));
    const price = h('input', { type: 'number', min: 0, max: 1000000, step: 50, inputmode: 'numeric', value: svc.price ?? '', 'aria-label': t('admin.price'), dir: 'ltr' });
    const active = h('input', { type: 'checkbox', checked: svc.active !== false });
    const save = h('button.btn.btn-primary.btn-s', { type: 'button' }, h('span.btn-label', {}, t('admin.save')), h('span.spinner'));
    const del = h('button.btn.btn-danger.btn-s', { type: 'button' }, t('admin.delete'));
    const row = h('div.row-card', {}, names,
      h('div.row-foot', {}, h('label.field', { style: 'max-width:180px' }, h('span', {}, t('admin.price')), price),
        h('label.toggle', {}, active, t('admin.visible')), h('div.btns', {}, del, save)));
    save.addEventListener('click', () =>
      busy(save, async () => {
        const body = { name: readI18n(names), price: Number(price.value), sort_order: svc.sort_order ?? state.settings.services.length, active: active.checked };
        if (isNew) await api('/api/admin/services', { method: 'POST', body });
        else await api(`/api/admin/services/${svc.id}`, { method: 'PUT', body });
        Z.toast(t('admin.saved'));
        await loadSettings();
      }).catch(fail));
    del.addEventListener('click', async () => {
      if (!confirm(t('admin.confirmDelete'))) return;
      if (!isNew) await api(`/api/admin/services/${svc.id}`, { method: 'DELETE' }).catch(fail);
      await loadSettings();
    });
    return row;
  }

  function productRow(p) {
    const isNew = !p.id;
    const name = h('input', { maxlength: 60, value: p.name || '', 'aria-label': 'Name', placeholder: 'Nom / Name' });
    const descs = h('div.row-line', {}, ...i18nInputs(p.description, 240, true));
    const img = h('div.prod-img', {}, p.image ? h('img', { src: p.image, alt: '' }) : t('admin.photo'));
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
    const fileBtn = h('label.btn.btn-ghost.btn-s.file-btn', { hidden: isNew }, h('span', {}, t('admin.changePhoto')), file);
    const active = h('input', { type: 'checkbox', checked: p.active !== false });
    const save = h('button.btn.btn-primary.btn-s', { type: 'button' }, h('span.btn-label', {}, t('admin.save')), h('span.spinner'));
    const del = h('button.btn.btn-danger.btn-s', { type: 'button' }, t('admin.delete'));
    const row = h('div.row-card', {},
      h('div.prod-top', {}, img, h('div', { style: 'display:grid;gap:.5rem' }, name, fileBtn)),
      descs,
      h('div.row-foot', {}, h('label.toggle', {}, active, t('admin.visible')), h('div.btns', {}, del, save)));
    file.addEventListener('change', async () => {
      if (!file.files[0]) return;
      const form = new FormData();
      form.append('image', file.files[0]);
      try {
        await api(`/api/admin/products/${p.id}/image`, { method: 'POST', form });
        Z.toast(t('admin.saved'));
        await loadSettings();
      } catch (e) {
        fail(e);
      }
    });
    save.addEventListener('click', () =>
      busy(save, async () => {
        const body = { name: name.value, description: readI18n(descs), sort_order: p.sort_order ?? state.settings.products.length, active: active.checked };
        if (isNew) await api('/api/admin/products', { method: 'POST', body });
        else await api(`/api/admin/products/${p.id}`, { method: 'PUT', body });
        Z.toast(t('admin.saved'));
        await loadSettings();
      }).catch(fail));
    del.addEventListener('click', async () => {
      if (!confirm(t('admin.confirmDelete'))) return;
      if (!isNew) await api(`/api/admin/products/${p.id}`, { method: 'DELETE' }).catch(fail);
      await loadSettings();
    });
    return row;
  }

  async function saveHours(e) {
    const rows = [...$('hoursEdit').querySelectorAll('.h-row')];
    const hours = rows.map((r) => {
      const [open, close] = r.querySelectorAll('select');
      return { day: Number(r.dataset.day), open: open.value, close: close.value, closed: !r.querySelector('input[type=checkbox]').checked };
    });
    await busy(e.currentTarget, () => api('/api/admin/settings/hours', { method: 'PUT', body: hours }))
      .then(() => Z.toast(t('admin.saved')))
      .catch(fail);
  }

  async function saveForm(e, key, read) {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    await busy(btn, () => api(`/api/admin/settings/${key}`, { method: 'PUT', body: read(e.target) }))
      .then(() => Z.toast(t('admin.saved')))
      .catch((ex) => Z.toast(ex.code === 'validation' ? t('admin.err.validation') : errMsg(ex), 'error'));
  }

  async function uploadLogo() {
    const f = $('logoFile').files[0];
    if (!f) return;
    const form = new FormData();
    form.append('image', f);
    try {
      await api('/api/admin/logo', { method: 'POST', form });
      Z.toast(t('admin.saved'));
      $('logoFile').value = '';
      await loadSettings();
    } catch (e) {
      fail(e);
    }
  }

  // ---------- QR ----------
  async function loadQr() {
    if (!state.settings) await loadSettings();
    $('qrImg').src = `/api/admin/qr.png?v=${Date.now()}`;
    $('qrLead').textContent = t('admin.qrLead', { url: `${state.settings?.publicUrl || location.origin}/` });
  }

  // ---------- Boot ----------
  function init() {
    document.querySelectorAll('.lang-switch').forEach((el) => Z.mountLangSwitch(el));
    Z.applyLang();
    document.querySelectorAll('[data-ico]').forEach((el) => el.appendChild(icon(el.dataset.ico, 'tab-ico-svg')));
    Z.onLang(() => {
      document.querySelectorAll('.lang-switch').forEach((el) => Z.mountLangSwitch(el));
      Z.applyLang();
      if ($('app').hidden) return;
      if (state.tab === 'schedule') renderSchedule();
      if (state.tab === 'clients') renderClients();
      if (state.tab === 'site' && state.settings) renderSettings();
      if (state.tab === 'qr') loadQr();
      if (state.openClient) openClient(state.openClient);
    });

    $('loginForm').addEventListener('submit', login);
    $('logout').addEventListener('click', async () => {
      await Z.api('/api/admin/logout', { method: 'POST' }).catch(() => {});
      showLogin();
    });
    document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    $('cSearch').addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadClients, 220);
    });
    $('cAdd').addEventListener('click', () => {
      $('cNew').hidden = !$('cNew').hidden;
      if (!$('cNew').hidden) $('cNew').elements.name.focus();
    });
    $('cNew').addEventListener('submit', addClient);
    $('sheet').addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) closeSheet();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('sheet').hidden) closeSheet();
    });
    $('saveHours').addEventListener('click', saveHours);
    $('addService').addEventListener('click', () => $('servicesEdit').appendChild(serviceRow({ name: {}, price: '', active: true })));
    $('addProduct').addEventListener('click', () => $('productsEdit').appendChild(productRow({ name: '', description: {}, active: true })));
    $('socialsForm').addEventListener('submit', (e) =>
      saveForm(e, 'socials', (f) => ({
        instagram: f.instagram.value.trim(), tiktok: f.tiktok.value.trim(), facebook: f.facebook.value.trim(), whatsapp: f.whatsapp.value.replace(/\D/g, ''),
      })));
    $('addressForm').addEventListener('submit', (e) => saveForm(e, 'address', (f) => ({ line: f.line.value, mapQuery: f.mapQuery.value })));
    $('logoFile').addEventListener('change', uploadLogo);
    $('logoRemove').addEventListener('click', async () => {
      await api('/api/admin/logo', { method: 'DELETE' }).catch(fail);
      await loadSettings();
    });

    // Live refresh of the schedule (new requests arrive from Telegram / the site).
    setInterval(() => {
      if (!$('app').hidden && state.tab === 'schedule' && document.visibilityState === 'visible') loadBookings();
    }, 20_000);

    Z.api('/api/admin/me').then((r) => (r.authed ? showApp() : showLogin())).catch(showLogin);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
