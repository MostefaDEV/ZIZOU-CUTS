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
    fitTitle();
    document.fonts?.ready.then(fitTitle);

    const logo = site.logo
      ? `<img src="${site.logo}" alt="${name.replace(/"/g, '')}" width="116" height="116">`
      : Z.monogram(name);
    $('heroLogo').innerHTML = logo;
    $('topLogo').innerHTML = logo;
    $('heroTagline').textContent = pick(site.brand.tagline);
    $('signCity').textContent = site.brand.city;
    document.querySelector('.sign-kicker').textContent = t('sign.kicker');
    $('shopSign').setAttribute('aria-label', `${t('sign.kicker')} · ${name}`);
    $('footerSub').textContent = `${t('footer.rights', { city: site.brand.city })} · © ${new Date().getFullYear()}`;
    document.title = `${name} · ${site.brand.city}`;
  }

  /** Shrink the big hero title so its longest word fits the screen (e.g. "HAIRSTYLE" on a phone). */
  function fitTitle() {
    const title = $('heroTitle');
    const box = title.parentElement;
    title.style.fontSize = '';
    const avail = box.clientWidth;
    const widest = Math.max(0, ...[...title.querySelectorAll('.word > span')].map((s) => s.getBoundingClientRect().width));
    if (avail && widest > avail) {
      const size = parseFloat(getComputedStyle(title).fontSize);
      title.style.fontSize = `${Math.floor((size * avail * 0.98) / widest)}px`;
    }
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
    el.classList.remove('is-open');
    const open = !!hr && !hr.closed && now.time >= hr.open && now.time < hr.close;
    if (!hr || hr.closed) el.textContent = t('hero.closedToday');
    else if (open) {
      el.textContent = t('hero.openNow', { close: hr.close });
      el.classList.add('is-open');
    } else if (now.time < hr.open) el.textContent = t('hero.closedNow', { open: hr.open });
    else el.textContent = t('hero.openToday', { open: hr.open, close: hr.close });
    // Neon sign: lit while the shop is open.
    const neon = $('neon');
    if (neon.dataset.on !== String(open)) neon.dataset.on = String(open);
    $('neonText').textContent = t(open ? 'neon.open' : 'neon.closed');
  }

  /** Pick a barber tool to illustrate a service from its name (any language). */
  function toolFor(service) {
    const n = Object.values(service.name || {}).join(' ').toLowerCase();
    if (/barbe|beard|لحية|rasage|shave/.test(n)) return 'razor';
    if (/enfant|kid|child|أطفال|طفل/.test(n)) return 'comb';
    if (/d[ée]grad|fade|tondeuse|clipper|تدريج/.test(n)) return 'clipper';
    if (/soin|care|masque|mask|brushing|عناية/.test(n)) return 'brush';
    if (/moustache|mustache|شارب/.test(n)) return 'mustache';
    return 'scissors';
  }

  function renderPrices() {
    const list = $('priceList');
    list.innerHTML = '';
    site.services.forEach((s, i) => {
      const li = h(
        'li.reveal',
        {},
        h('span.p-ico', { 'aria-hidden': 'true' }, icon(toolFor(s))),
        h('span.p-name', {}, pick(s.name)),
        h('span.p-dots', { 'aria-hidden': 'true' }),
        h('span.p-price', {}, Z.fmtPrice(s.price, site.brand.currency))
      );
      li.style.transitionDelay = `${Math.min(i, 6) * 60}ms`;
      list.appendChild(li);
    });
    renderMarquee();
  }

  function renderMarquee() {
    const track = $('marquee');
    track.innerHTML = '';
    const words = [...site.services.map((s) => [pick(s.name), toolFor(s)]), [site.brand.city, 'mustache']];
    // Two identical halves so the loop is seamless (track moves by -50%).
    for (let copy = 0; copy < 2; copy++) {
      for (let rep = 0; rep < 2; rep++) {
        words.forEach(([w, tool]) => track.appendChild(h('span.m-item', { lang: Z.lang }, icon(tool), w)));
      }
    }
  }

  function renderProducts() {
    const box = $('productList');
    box.innerHTML = '';
    site.products.forEach((p, i) => {
      const img = p.image
        ? h('img', { src: p.image, alt: p.name, loading: 'lazy', width: 600, height: 450 })
        : h('div.ph', { 'aria-hidden': 'true' }, p.name.slice(0, 1));
      const card = h(
        'article.product.reveal.tilt',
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
    const hit = [...$('slots').querySelectorAll('.slot')].find((b) => b.firstChild.textContent === time);
    if (hit && !Z.reducedMotion()) {
      hit.classList.remove('is-snipped');
      void hit.offsetWidth;
      hit.classList.add('is-snipped');
    }
    if (navigator.vibrate) navigator.vibrate(12);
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

  const FIELD_ERR = { name: ['fName', 'eName', 'err.name'], familyName: ['fFamily', 'eFamily', 'err.familyName'], phone: ['fPhone', 'ePhone', 'err.invalid_phone'] };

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
    if (!v.familyName.trim()) bad.push('familyName');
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
      familyName: $('fFamily').value,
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
      localStorage.setItem('zz_client', JSON.stringify({ name: values.name, familyName: values.familyName, phone: values.phone }));
      Z.myBookings.add({ token: res.token, date: res.date, time: res.time });
      showSent(res.token);
    } catch (err) {
      btn.classList.remove('is-loading');
      btn.querySelector('.btn-label').textContent = t('book.confirm');
      if (err.code === 'validation') {
        const fields = new Set(err.fields.map((f) => f.path));
        ['name', 'familyName', 'phone'].filter((f) => fields.has(f)).forEach(showFieldError);
        if (!['name', 'familyName', 'phone'].some((f) => fields.has(f))) $('formError').textContent = t('err.generic');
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

  // ---------- Barbershop hero: floating tools, tap-to-snip, swinging sign, tilt ----------
  const TOOLS = [
    // name, left %, top %, size px, rotation, depth, opacity, drift seconds
    ['scissors', 70, 12, 84, -20, 1.4, 0.16, 8],
    ['comb', 84, 46, 96, 28, 0.8, 0.12, 10],
    ['razor', 58, 74, 74, -12, 1.8, 0.14, 9],
    ['clipper', 10, 86, 64, 18, 1.1, 0.1, 11],
    ['mustache', 88, 80, 70, -8, 2.1, 0.13, 7],
    ['brush', 40, 6, 58, 14, 0.6, 0.1, 12],
  ];

  function setupHero() {
    const hero = $('hero');
    const tools = $('heroTools');
    TOOLS.forEach(([name, x, y, size, r, d, o, dur]) => {
      const el = h('span.tool', {}, h('span', {}, icon(name, 'ico')));
      el.style.cssText = `left:${x}%;top:${y}%;--s:${size}px;--r:${r}deg;--d:${d};--o:${o};--t:${dur}s`;
      tools.appendChild(el);
    });

    const reduced = Z.reducedMotion();
    const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;

    // Parallax: tools follow the pointer (desktop) and the scroll (everyone).
    if (!reduced) {
      let px = 0, py = 0, sy = 0, raf = 0;
      const apply = () => {
        raf = 0;
        tools.style.setProperty('--px', px.toFixed(1));
        tools.style.setProperty('--py', (py - sy).toFixed(1));
      };
      const queue = () => raf || (raf = requestAnimationFrame(apply));
      if (finePointer) {
        hero.addEventListener('pointermove', (e) => {
          const r = hero.getBoundingClientRect();
          px = ((e.clientX - r.left) / r.width - 0.5) * 30;
          py = ((e.clientY - r.top) / r.height - 0.5) * 30;
          queue();
        });
      }
      window.addEventListener('scroll', () => {
        if (window.scrollY > window.innerHeight * 1.2) return;
        sy = window.scrollY * 0.12;
        queue();
      }, { passive: true });
    }

    // The hanging sign swings hard when tapped.
    const sign = $('shopSign');
    const kick = () => {
      if (reduced) return;
      sign.classList.remove('is-kicked');
      void sign.offsetWidth;
      sign.classList.add('is-kicked');
    };
    sign.addEventListener('click', kick);
    sign.addEventListener('animationend', (e) => e.animationName === 'swing-hard' && sign.classList.remove('is-kicked'));

    // Tap anywhere on the hero (not on a link or button) for a quick trim.
    hero.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('a, button, input, nav')) return;
      hero.classList.add('has-cut');
      if (reduced) return;
      const r = hero.getBoundingClientRect();
      snip(hero, e.clientX - r.left, e.clientY - r.top);
    });
  }

  const HAIR = ['#2A1D12', '#3B2A1A', '#16110C', '#5A3E25', '#8B6A45'];
  function snip(host, x, y) {
    const sc = h('span.snip', { 'aria-hidden': 'true' }, icon('scissors', 'ico'));
    sc.style.left = `${x}px`;
    sc.style.top = `${y}px`;
    host.appendChild(sc);
    setTimeout(() => sc.remove(), 750);
    for (let i = 0; i < 14; i++) {
      const hr = h('span.hair', { 'aria-hidden': 'true' });
      const dx = (Math.random() - 0.5) * 120;
      hr.style.cssText = `left:${x + (Math.random() - 0.5) * 18}px;top:${y + 6}px;--h:${6 + Math.random() * 12}px;--hc:${HAIR[i % HAIR.length]};--dx:${dx}px;--dy:${90 + Math.random() * 140}px;--r0:${Math.random() * 180}deg;--r1:${Math.random() * 540 - 270}deg;--dur:${0.9 + Math.random() * 0.8}s`;
      host.appendChild(hr);
      setTimeout(() => hr.remove(), 1800);
    }
    if (navigator.vibrate) navigator.vibrate(8);
  }

  /** Cards lean towards the pointer (mouse only, motion allowed). */
  function setupTilt() {
    if (Z.reducedMotion() || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    document.addEventListener('pointermove', (e) => {
      const card = e.target.closest?.('.tilt');
      if (!card) return;
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      card.style.setProperty('--rx', `${(-y * 8).toFixed(2)}deg`);
      card.style.setProperty('--ry', `${(x * 10).toFixed(2)}deg`);
      card.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(0)}%`);
      card.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(0)}%`);
      card.classList.add('is-tilting');
    });
    document.addEventListener('pointerout', (e) => {
      const card = e.target.closest?.('.tilt');
      if (card && !card.contains(e.relatedTarget)) {
        card.classList.remove('is-tilting');
        card.style.removeProperty('--rx');
        card.style.removeProperty('--ry');
      }
    });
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
    setupHero();
    let fitTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(fitTimer);
      fitTimer = setTimeout(() => site && fitTitle(), 120);
    });
    setupTilt();
    document.querySelector('.cta-ico').appendChild(icon('scissors', 'ico'));
    $('step3').addEventListener('submit', submitBooking);
    $('pickedChange').addEventListener('click', () => $('step2').scrollIntoView({ behavior: 'smooth', block: 'start' }));
    $('lookupForm').addEventListener('submit', lookup);
    const errFor = { fName: 'eName', fFamily: 'eFamily', fPhone: 'ePhone' };
    Object.entries(errFor).forEach(([id, err]) =>
      $(id).addEventListener('input', () => {
        $(id).removeAttribute('aria-invalid');
        $(err).textContent = '';
      })
    );
    $('picked').querySelector('.picked-icon').appendChild(icon('clock'));

    // Pre-fill from the client's last booking on this phone.
    try {
      const saved = JSON.parse(localStorage.getItem('zz_client') || 'null');
      if (saved) {
        $('fName').value = saved.name || '';
        $('fFamily').value = saved.familyName || '';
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

    setInterval(() => site && renderHours(), 60_000);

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
