/* Public page: renders content from /api/site, runs the booking flow and the loyalty lookup. */
(function () {
  'use strict';
  const { t, pick, h, api, icon } = Z;
  const $ = (id) => document.getElementById(id);

  let site = null;
  const state = { days: [], date: null, time: null, slots: [], loadingSlots: false, card: null };

  // ---------- Content ----------
  function renderBrand() {
    const name = site.brand.name;
    document.querySelectorAll('[data-brand-name]').forEach((el) => {
      if (el.id !== 'heroTitle') el.textContent = name;
    });
    // Hero title: one line per word, each slides up on load.
    const title = $('heroTitle');
    title.innerHTML = '';
    name.split(/\s+/).forEach((w) => title.appendChild(h('span.word', {}, h('span', {}, w))));
    title.setAttribute('aria-label', name);

    const logo = site.logo
      ? `<img src="${site.logo}" alt="${name.replace(/"/g, '')}" width="116" height="116">`
      : Z.monogram(name);
    $('heroLogo').innerHTML = logo;
    $('topLogo').innerHTML = logo;
    $('heroTagline').textContent = pick(site.brand.tagline);
    $('footerSub').textContent = `${t('footer.rights', { city: site.brand.city })} · © ${new Date().getFullYear()}`;
    document.title = `${name} · ${site.brand.city}`;
  }

  function renderSocials() {
    const s = site.socials || {};
    const links = [
      ['instagram', s.instagram, 'Instagram'],
      ['tiktok', s.tiktok, 'TikTok'],
      ['facebook', s.facebook, 'Facebook'],
      ['whatsapp', s.whatsapp ? `https://wa.me/${s.whatsapp}` : '', 'WhatsApp'],
    ].filter((l) => l[1]);
    for (const box of [$('socials'), $('socialsFooter')]) {
      box.innerHTML = '';
      links.forEach(([k, href, label]) =>
        box.appendChild(h('a.social', { href, target: '_blank', rel: 'noopener', 'aria-label': label }, icon(k)))
      );
    }
    const wa = $('waLink');
    wa.hidden = !s.whatsapp;
    if (s.whatsapp) wa.href = `https://wa.me/${s.whatsapp}`;
  }

  function renderHours() {
    const today = Z.weekday(Z.nowAlgiers().date);
    const days = t('days.long');
    const order = [6, 0, 1, 2, 3, 4, 5]; // Algerian week starts Saturday
    const list = $('hoursList');
    list.innerHTML = '';
    order.forEach((d) => {
      const hr = site.hours.find((x) => x.day === d);
      const li = h(
        'li',
        { class: [d === today && 'is-today', hr.closed && 'is-closed'].filter(Boolean).join(' ') },
        h('span.h-day', {}, d === today ? `${days[d]} · ${t('hours.today')}` : days[d]),
        h('span.h-time', {}, hr.closed ? t('hours.closed') : `${hr.open} – ${hr.close}`)
      );
      list.appendChild(li);
    });

    // Hero line: open now / closed
    const now = Z.nowAlgiers();
    const hr = site.hours.find((x) => x.day === today);
    const el = $('heroStatus');
    el.hidden = false;
    el.classList.remove('is-open');
    if (!hr || hr.closed) el.textContent = t('hero.closedToday');
    else if (now.time >= hr.open && now.time < hr.close) {
      el.textContent = t('hero.openNow', { close: hr.close });
      el.classList.add('is-open');
    } else if (now.time < hr.open) el.textContent = t('hero.closedNow', { open: hr.open });
    else el.textContent = t('hero.openToday', { open: hr.open, close: hr.close });
  }

  function renderPrices() {
    const list = $('priceList');
    list.innerHTML = '';
    site.services.forEach((s) =>
      list.appendChild(
        h('li', {}, h('span.p-name', {}, pick(s.name)), h('span.p-dots', { 'aria-hidden': 'true' }), h('span.p-price', {}, Z.fmtPrice(s.price, site.brand.currency)))
      )
    );
  }

  function renderProducts() {
    const box = $('productList');
    box.innerHTML = '';
    site.products.forEach((p, i) => {
      const img = p.image
        ? h('img', { src: p.image, alt: p.name, loading: 'lazy', width: 600, height: 450 })
        : h('div.ph', { 'aria-hidden': 'true' }, p.name.slice(0, 1));
      const card = h(
        'article.product.reveal',
        {},
        h('div.product-img', {}, img),
        h('div.product-body', {}, h('h3.product-name', {}, p.name), h('p.product-desc', {}, pick(p.description)))
      );
      card.style.transitionDelay = `${Math.min(i, 4) * 70}ms`;
      box.appendChild(card);
    });
    $('products').hidden = site.products.length === 0;
  }

  function renderVisit() {
    $('address').textContent = site.address.line;
    const q = encodeURIComponent(site.address.mapQuery || site.address.line);
    $('directions').href = `https://www.google.com/maps/search/?api=1&query=${q}`;
    const map = $('map');
    const src = `https://www.google.com/maps?q=${q}&output=embed&hl=${Z.lang}`;
    if (map.src !== src) map.src = src;
    map.title = site.address.line;
  }

  function renderMyBooking() {
    const now = Z.nowAlgiers();
    const next = Z.myBookings.all().find((b) => `${b.date} ${b.time}` >= `${now.date} ${now.time}`);
    const a = $('heroMyBooking');
    a.hidden = !next;
    if (!next) return;
    a.innerHTML = '';
    a.href = `/b/${next.token}`;
    a.append(icon('clock'), h('span', {}, t('hero.myBooking', { when: `${Z.fmtDay(next.date, { weekday: 'short', day: 'numeric', month: 'short' })} · ${next.time}` })));
  }

  // ---------- Booking ----------
  async function loadDays() {
    const { days } = await api('/api/days');
    state.days = days;
    renderDays();
    const first = days.find((d) => !d.closed);
    if (first && !state.date) selectDay(first.date, false);
  }

  function renderDays() {
    const box = $('days');
    const todayStr = Z.nowAlgiers().date;
    box.innerHTML = '';
    state.days.forEach((d, i) => {
      const label = i === 0 && d.date === todayStr ? t('book.today') : i === 1 ? t('book.tomorrow') : Z.fmtDay(d.date, { weekday: 'short' });
      const btn = h(
        'button.day',
        {
          type: 'button', role: 'option',
          'aria-selected': String(d.date === state.date),
          disabled: d.closed,
          'aria-label': `${Z.fmtDay(d.date)}${d.closed ? ` · ${t('book.closed')}` : ''}`,
          onclick: () => selectDay(d.date, true),
        },
        h('span.d-wd', {}, label),
        h('span.d-num', {}, String(Number(d.date.slice(8, 10)))),
        h('span.d-mo', {}, Z.fmtDay(d.date, { month: 'short' }))
      );
      box.appendChild(btn);
    });
  }

  function selectDay(date, userAction) {
    state.date = date;
    state.time = null;
    $('step3').hidden = true;
    renderDays();
    loadSlots();
    if (userAction) {
      const sel = $('days').querySelector('[aria-selected="true"]');
      sel?.scrollIntoView({ behavior: Z.reducedMotion() ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
    }
  }

  async function loadSlots(quiet = false) {
    const box = $('slots');
    const date = state.date;
    if (!date) return;
    if (!quiet) box.innerHTML = `<p class="slots-msg">${t('book.loading')}</p>`;
    try {
      const data = await api(`/api/slots?date=${date}`);
      if (date !== state.date) return;
      state.slots = data.slots;
      renderSlots(data, quiet);
    } catch (e) {
      if (!quiet) box.innerHTML = `<p class="slots-msg">${t(e.code === 'network' ? 'err.network' : 'err.generic')}</p>`;
    }
  }

  function renderSlots(data, quiet) {
    const box = $('slots');
    box.innerHTML = '';
    const visible = data.slots.filter((s) => s.state !== 'past');
    if (data.closed) return (box.innerHTML = `<p class="slots-msg">${t('book.closedDay')}</p>`);
    if (!visible.some((s) => s.state === 'free')) return (box.innerHTML = `<p class="slots-msg">${t('book.noSlots')}</p>`);
    // If the slot the client picked got taken meanwhile, drop the selection.
    if (state.time && !visible.find((s) => s.time === state.time && s.state === 'free')) {
      state.time = null;
      $('step3').hidden = true;
    }
    visible.forEach((s, i) => {
      const taken = s.state === 'taken';
      const btn = h(
        `button.slot${taken ? '.is-taken' : ''}`,
        {
          type: 'button', role: 'option',
          'aria-selected': String(s.time === state.time),
          'aria-disabled': taken ? 'true' : null,
          'aria-label': taken ? `${s.time} · ${t('book.taken')}` : s.time,
          onclick: taken ? null : () => selectTime(s.time),
        },
        s.time,
        taken ? h('small', {}, t('book.taken')) : null
      );
      if (!quiet) btn.style.animationDelay = `${Math.min(i, 12) * 22}ms`;
      else btn.style.animation = 'none';
      box.appendChild(btn);
    });
  }

  function selectTime(time) {
    state.time = time;
    $('slots').querySelectorAll('.slot').forEach((b) => b.setAttribute('aria-selected', String(b.firstChild.textContent === time)));
    const form = $('step3');
    const wasHidden = form.hidden;
    form.hidden = false;
    $('pickedText').textContent = t('book.summary', { day: Z.fmtDay(state.date), time });
    $('formError').textContent = '';
    if (wasHidden) {
      setTimeout(() => {
        form.scrollIntoView({ behavior: Z.reducedMotion() ? 'auto' : 'smooth', block: 'start' });
        if (!$('fName').value) $('fName').focus({ preventScroll: true });
      }, 60);
    }
  }

  const FIELD_ERR = { name: ['fName', 'eName', 'err.name'], instagram: ['fInsta', 'eInsta', 'err.invalid_instagram'], phone: ['fPhone', 'ePhone', 'err.invalid_phone'] };

  function clearErrors() {
    Object.values(FIELD_ERR).forEach(([inp, err]) => {
      $(inp).removeAttribute('aria-invalid');
      $(err).textContent = '';
    });
    $('formError').textContent = '';
  }

  function showFieldError(field) {
    const [inp, err, msg] = FIELD_ERR[field];
    $(inp).setAttribute('aria-invalid', 'true');
    $(err).textContent = t(msg);
  }

  /** Light client-side check; the server validates everything again. */
  function precheck(v) {
    const bad = [];
    if (!v.name.trim()) bad.push('name');
    if (!/^@?[A-Za-z0-9._]{1,30}$/.test(v.instagram.trim())) bad.push('instagram');
    const digits = v.phone.replace(/[\s\-().]/g, '');
    if (!/^(0[5-7]\d{8}|(\+|00)?213[5-7]\d{8}|\+[1-9]\d{7,14})$/.test(digits)) bad.push('phone');
    return bad;
  }

  async function submitBooking(e) {
    e.preventDefault();
    clearErrors();
    const form = $('step3');
    const values = {
      date: state.date,
      time: state.time,
      name: $('fName').value,
      instagram: $('fInsta').value.trim().replace(/^@+/, ''),
      phone: $('fPhone').value,
      website: form.elements.website.value,
    };
    const bad = precheck(values);
    if (bad.length) {
      bad.forEach(showFieldError);
      $(FIELD_ERR[bad[0]][0]).focus();
      return;
    }
    const btn = $('confirmBtn');
    btn.classList.add('is-loading');
    btn.querySelector('.btn-label').textContent = t('book.sending');
    try {
      const res = await api('/api/bookings', { method: 'POST', body: values });
      localStorage.setItem('zz_client', JSON.stringify({ name: values.name, instagram: values.instagram, phone: values.phone }));
      Z.myBookings.add({ token: res.token, date: res.date, time: res.time });
      showSent(res.token);
    } catch (err) {
      btn.classList.remove('is-loading');
      btn.querySelector('.btn-label').textContent = t('book.confirm');
      if (err.code === 'validation') {
        const fields = new Set(err.fields.map((f) => f.path));
        ['name', 'instagram', 'phone'].filter((f) => fields.has(f)).forEach(showFieldError);
        if (!['name', 'instagram', 'phone'].some((f) => fields.has(f))) $('formError').textContent = t('err.generic');
      } else if (err.code === 'slot_taken' || err.code === 'slot_in_past' || err.code === 'slot_not_offered') {
        $('formError').textContent = t(err.code === 'slot_not_offered' ? 'err.slot_taken' : `err.${err.code}`);
        Z.toast(t(err.code === 'slot_in_past' ? 'err.slot_in_past' : 'err.slot_taken'), 'error');
        state.time = null;
        form.hidden = true;
        await loadSlots();
        $('step2').scrollIntoView({ behavior: Z.reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      } else {
        const key = `err.${err.code}`;
        $('formError').textContent = window.I18N.fr[key] ? t(key) : t('err.generic');
      }
    }
  }

  function showSent(token) {
    ['step1', 'step2', 'step3'].forEach((id) => ($(id).hidden = true));
    const sent = $('sent');
    sent.querySelector('.sent-mark').innerHTML = '';
    sent.querySelector('.sent-mark').appendChild(icon('check'));
    sent.hidden = false;
    sent.scrollIntoView({ behavior: Z.reducedMotion() ? 'auto' : 'smooth', block: 'center' });
    if (navigator.vibrate) navigator.vibrate(30);
    setTimeout(() => (location.href = `/b/${token}`), Z.reducedMotion() ? 600 : 1700);
  }

  // ---------- Loyalty ----------
  function renderCard(card, animate) {
    const goal = card ? card.goal : site.brand.loyaltyGoal;
    const count = card ? card.count : 0;
    const box = $('stamps');
    box.innerHTML = '';
    for (let i = 1; i <= goal; i++) {
      const isGift = i === goal;
      const on = i <= count;
      const st = h(
        'span',
        { class: ['stamp', on && 'is-on', isGift && 'is-gift', isGift && card?.giftDue && 'is-ready'].filter(Boolean).join(' '), 'aria-hidden': 'true' },
        icon(isGift ? 'gift' : 'scissors')
      );
      if (animate && (on || (isGift && card?.giftDue))) st.style.animationDelay = `${150 + (i - 1) * 90}ms`;
      if (!animate) st.style.animation = 'none';
      box.appendChild(st);
    }
    $('cardCount').textContent = t('loyalty.count', { count, goal });
    const prog = $('progress');
    prog.setAttribute('aria-valuemax', String(goal));
    prog.setAttribute('aria-valuenow', String(count));
    prog.setAttribute('aria-valuetext', t('loyalty.count', { count, goal }));
    const fill = $('progressFill');
    const pct = `${(Math.min(count + (card?.giftDue ? 1 : 0), goal) / goal) * 100}%`;
    if (animate) {
      fill.style.width = '0';
      requestAnimationFrame(() => requestAnimationFrame(() => (fill.style.width = pct)));
    } else fill.style.width = pct;

    const msg = $('cardMsg');
    msg.innerHTML = '';
    if (!card) return;
    if (!card.found) msg.textContent = t('loyalty.notFound');
    else {
      const left = goal - 1 - count;
      msg.append(card.giftDue ? t('loyalty.gift') : left === 1 ? t('loyalty.leftOne') : t('loyalty.left', { n: left }));
      if (card.gifts) msg.append(h('small', {}, t('loyalty.gifts', { n: card.gifts })));
    }
    if (animate) {
      const c = $('stampCard');
      c.classList.remove('is-shown');
      void c.offsetWidth;
      c.classList.add('is-shown');
    }
  }

  async function lookup(e) {
    e.preventDefault();
    const input = $('lPhone');
    const err = $('lookupError');
    err.textContent = '';
    input.removeAttribute('aria-invalid');
    const btn = e.target.querySelector('button');
    btn.classList.add('is-loading');
    try {
      state.card = await api('/api/loyalty', { method: 'POST', body: { phone: input.value } });
      renderCard(state.card, true);
    } catch (ex) {
      if (ex.code === 'validation') {
        input.setAttribute('aria-invalid', 'true');
        err.textContent = t('err.invalid_phone');
      } else err.textContent = t(ex.code === 'rate_limited' ? 'err.rate_limited' : ex.code === 'network' ? 'err.network' : 'err.generic');
    } finally {
      btn.classList.remove('is-loading');
    }
  }

  // ---------- Chrome ----------
  function setupChrome() {
    const bar = document.querySelector('.topbar');
    const sticky = $('stickyCta');
    const hero = document.querySelector('.hero');
    const book = $('book');
    let heroVisible = true;
    let bookVisible = false;
    const update = () => {
      const on = !heroVisible && !bookVisible;
      sticky.classList.toggle('is-on', on);
      sticky.setAttribute('aria-hidden', String(!on));
      sticky.querySelector('a').tabIndex = on ? 0 : -1;
    };
    new IntersectionObserver(([e]) => {
      heroVisible = e.isIntersecting;
      update();
    }, { threshold: 0.15 }).observe(hero);
    new IntersectionObserver(([e]) => {
      bookVisible = e.isIntersecting;
      update();
    }, { threshold: 0.05 }).observe(book);
    const onScroll = () => bar.classList.toggle('is-scrolled', window.scrollY > 24);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  function renderAll() {
    renderBrand();
    renderSocials();
    renderHours();
    renderPrices();
    renderProducts();
    renderVisit();
    renderMyBooking();
    renderCard(state.card, false);
    if (state.days.length) renderDays();
    if (state.date) loadSlots(true);
    if (state.time) $('pickedText').textContent = t('book.summary', { day: Z.fmtDay(state.date), time: state.time });
    Z.revealOnScroll();
  }

  async function init() {
    Z.mountLangSwitch(document.querySelector('.lang-switch'));
    Z.applyLang();
    setupChrome();
    $('step3').addEventListener('submit', submitBooking);
    $('pickedChange').addEventListener('click', () => $('step2').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    $('lookupForm').addEventListener('submit', lookup);
    const errFor = { fName: 'eName', fInsta: 'eInsta', fPhone: 'ePhone' };
    Object.entries(errFor).forEach(([id, err]) =>
      $(id).addEventListener('input', () => {
        $(id).removeAttribute('aria-invalid');
        $(err).textContent = '';
      })
    );
    $('fInsta').addEventListener('input', (e) => {
      if (e.target.value.startsWith('@')) e.target.value = e.target.value.replace(/^@+/, '');
    });
    $('picked').querySelector('.picked-icon').appendChild(icon('clock'));

    // Pre-fill from the client's last booking on this phone.
    try {
      const saved = JSON.parse(localStorage.getItem('zz_client') || 'null');
      if (saved) {
        $('fName').value = saved.name || '';
        $('fInsta').value = saved.instagram || '';
        $('fPhone').value = saved.phone || '';
        $('lPhone').value = saved.phone || '';
      }
    } catch { /* ignore */ }

    Z.onLang(renderAll);
    try {
      site = await api('/api/site');
    } catch {
      Z.toast(t('err.network'), 'error');
      return;
    }
    renderAll();
    loadDays().catch(() => Z.toast(t('err.network'), 'error'));

    // Keep the slot grid fresh so taken slots disappear while someone is choosing.
    setInterval(() => {
      if (document.visibilityState === 'visible' && state.date && $('sent').hidden) loadSlots(true);
    }, 30_000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.date && $('sent').hidden) loadSlots(true);
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
