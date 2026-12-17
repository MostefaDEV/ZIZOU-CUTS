/* Booking status page: polls until Zizu answers. */
(function () {
  'use strict';
  const { t, h, api, icon } = Z;
  const $ = (id) => document.getElementById(id);
  const token = location.pathname.split('/').pop();
  let data = null;
  let timer = null;

  const ICON = { pending: 'hourglass', accepted: 'check', declined: 'x', expired: 'clock', missing: 'x' };

  function ics(b) {
    // Africa/Algiers is UTC+1 all year (no daylight saving).
    const [y, mo, d] = b.date.split('-').map(Number);
    const [hh, mm] = b.time.split(':').map(Number);
    const start = new Date(Date.UTC(y, mo - 1, d, hh - 1, mm));
    const end = new Date(start.getTime() + 30 * 60000);
    const f = (x) => x.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const name = document.querySelector('.s-brand').textContent.trim();
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//zizu//booking//FR', 'BEGIN:VEVENT', `UID:${token}@zizu`, `DTSTAMP:${f(new Date())}`,
      `DTSTART:${f(start)}`, `DTEND:${f(end)}`, `SUMMARY:${name}`, `URL:${location.href}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`;
  }

  function render() {
    const ticket = $('ticket');
    const status = data ? data.status : 'missing';
    const prev = ticket.dataset.status;
    ticket.dataset.status = status;
    if (prev !== status) {
      $('mark').innerHTML = '';
      $('mark').appendChild(icon(ICON[status]));
    }
    $('hello').textContent = data?.name ? t('status.hello', { name: data.name }) : '';
    $('statusText').textContent = data ? t(`status.${status}`) : t('status.notFound');
    $('statusLead').textContent = data ? t(`status.${status}Lead`) : '';
    $('note').hidden = !data;
    if (data) {
      $('day').textContent = Z.fmtDay(data.date);
      $('time').textContent = data.time;
      document.title = `${t(`status.${status}`)} · ${data.time}`;
    }
    const actions = $('actions');
    actions.innerHTML = '';
    if (status === 'accepted') {
      actions.appendChild(h('a.btn.btn-primary.btn-xl', { href: ics(data), download: 'rendez-vous.ics' }, t('status.calendar')));
    }
    if (['declined', 'expired', 'missing'].includes(status)) {
      actions.appendChild(h('a.btn.btn-primary.btn-xl', { href: '/#book' }, t('status.rebook')));
    }
    actions.appendChild(h('a.btn.btn-ghost', { href: '/' }, t('status.home')));
  }

  async function load() {
    try {
      data = await api(`/api/bookings/${encodeURIComponent(token)}`);
    } catch (e) {
      if (e.status === 404) data = null;
      else return; // network hiccup: keep showing the last known state
    }
    render();
    clearTimeout(timer);
    if (data && data.status === 'pending') timer = setTimeout(load, 8000);
  }

  document.addEventListener('DOMContentLoaded', () => {
    Z.mountLangSwitch(document.querySelector('.lang-switch'));
    Z.applyLang();
    Z.onLang(() => (data !== undefined ? render() : null));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && data?.status === 'pending') load();
    });
    load();
  });
})();
