/* =========================================================
   심야 archive — 신고 관리 (admin.js, 관리자 전용)
   서버도 관리자인지 확인하므로, 이 화면을 우회해도 다른 사람은 신고 목록을 볼 수 없어요.
   ========================================================= */

(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const list = $('#admin-list');
  if (!list) return;
  const note = $('#admin-note');
  let status = 'open';

  const el = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const when = (iso) => new Date(iso).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });

  async function api(method, url, body) {
    const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '문제가 생겼어요.');
    return data;
  }

  async function handle(item, newStatus, deleteFirst) {
    note.textContent = '';
    try {
      if (deleteFirst && !item.deleted) {
        const label = item.targetType === 'post' ? '이 글을' : '이 댓글을';
        if (!confirm(`${label} 삭제하고 신고를 처리할까요? 삭제는 되돌릴 수 없어요.`)) return;
        await api('DELETE', item.targetType === 'post' ? `/api/posts/${item.targetId}` : `/api/comments/${item.targetId}`);
      }
      await api('POST', '/api/reports/handle', { targetType: item.targetType, targetId: item.targetId, status: newStatus });
      note.textContent = newStatus === 'dismissed' ? '문제 없음으로 처리했어요.' : (deleteFirst ? '삭제하고 처리했어요.' : '처리했어요.');
      load();
    } catch (err) {
      note.textContent = err.message;
    }
  }

  function card(item) {
    const box = el('article', 'panel' + (item.count >= 3 ? ' panel--red' : ''));
    const head = el('div', 'panel__head');
    const chips = el('div', '');
    chips.style.cssText = 'display: flex; flex-wrap: wrap; gap: 6px; align-items: center';
    chips.append(el('span', 'chip', item.targetType === 'post' ? '글' : '댓글'), el('span', 'chip chip--red', '신고 ' + item.count + '건'));
    if (item.deleted) chips.append(el('span', 'chip chip--amber', '이미 삭제됨'));
    head.append(chips);
    if (item.target) {
      const a = el('a', 'btn btn--ghost btn--sm', '원문 보기');
      a.href = item.target.link;
      a.target = '_blank';
      a.rel = 'noopener';
      head.append(a);
    }
    box.append(head);

    if (item.target) {
      box.append(el('p', 'panel__title', item.target.title));
      box.append(el('p', 'comment__text', item.target.preview));
      box.append(el('p', 'muted', '작성자: ' + item.target.author));
    }

    const ul = el('ul', 'rules');
    item.reports.forEach((r) => {
      const li = el('li', '');
      li.append(el('strong', '', r.reasonLabel));
      if (r.detail) li.append(' — ' + r.detail);
      li.append(el('span', 'muted', ` (${r.reporter}, ${when(r.createdAt)})`));
      ul.append(li);
    });
    box.append(ul);

    if (status === 'open') {
      const actions = el('div', '');
      actions.style.cssText = 'display: flex; flex-wrap: wrap; gap: 8px';
      const del = el('button', 'btn btn--primary btn--sm', item.deleted ? '처리 완료' : '삭제하고 처리');
      del.type = 'button';
      del.addEventListener('click', () => handle(item, 'resolved', true));
      const keep = el('button', 'btn btn--ghost btn--sm', '삭제 없이 처리 완료');
      keep.type = 'button';
      keep.addEventListener('click', () => handle(item, 'resolved', false));
      const ok = el('button', 'btn btn--text btn--sm', '문제 없음');
      ok.type = 'button';
      ok.addEventListener('click', () => handle(item, 'dismissed', false));
      actions.append(del);
      if (!item.deleted) actions.append(keep);
      actions.append(ok);
      box.append(actions);
    }
    return box;
  }

  async function load() {
    try {
      const data = await api('GET', '/api/reports?status=' + status);
      $('#admin-open-count').textContent = data.openCount ? '(' + data.openCount + ')' : '';
      list.textContent = '';
      if (!data.items.length) list.append(el('p', 'muted', status === 'open' ? '처리할 신고가 없어요.' : '아직 없어요.'));
      data.items.forEach((item) => list.append(card(item)));
    } catch (err) {
      list.textContent = '';
      list.append(el('p', 'muted', err.message));
    }
  }

  $$('[data-status]').forEach((b) => b.addEventListener('click', () => { status = b.dataset.status; load(); }));

  /* ---------- 성장 숫자판 ---------- */
  const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');
  const pct = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '-');
  const weekLabel = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    const end = new Date(Date.UTC(y, m - 1, d + 6));
    return `${m}월 ${d}일 ~ ${end.getUTCMonth() + 1}월 ${end.getUTCDate()}일`;
  };
  // 지난주와 비교한 변화 (+3 / -1 / 같음)
  const diff = (now, before) => (now === before ? '' : (now > before ? ' (+' : ' (') + fmt(now - before) + ')');

  function tile(label, value, sub) {
    const box = el('div', 'growth__tile');
    box.append(el('p', 'growth__label', label), el('p', 'growth__num', value));
    if (sub) box.append(el('p', 'growth__sub', sub));
    return box;
  }

  async function loadStats() {
    const rows = $('#growth-rows');
    try {
      const data = await api('GET', '/api/admin/stats');
      const t = data.totals;
      const [cur, prev] = data.weeks;
      $('#growth-time').textContent = when(data.generatedAt) + ' 기준';

      const tiles = $('#growth-tiles');
      tiles.textContent = '';
      tiles.append(
        tile('전체 회원', fmt(t.members) + '명', '이번 주 새 회원 ' + fmt(cur.signups) + '명' + diff(cur.signups, prev.signups)),
        tile('한 번이라도 활동한 회원', fmt(t.activeEver) + '명', '전체의 ' + pct(t.activeEver, t.members) + ' (글·댓글·소름·영화 점수)'),
        tile('글을 써 본 회원', fmt(t.writersEver) + '명', '전체의 ' + pct(t.writersEver, t.members)),
        tile('이번 주 새 글', fmt(cur.posts) + '편', '지난주 ' + fmt(prev.posts) + '편' + diff(cur.posts, prev.posts)),
        tile('제2장 「저도 기다려요」', fmt((data.waiting || {})['shift-bus'] || 0) + '번', '첫 화면 심야버스 카드에서 누른 수 (같은 곳에서는 12시간에 한 번)')
      );

      const hint = $('#growth-hint');
      hint.hidden = !(t.members >= 5 && t.silent / t.members >= 0.5);
      hint.textContent = `가입만 하고 아직 아무 활동도 안 한 회원이 ${fmt(t.silent)}명(${pct(t.silent, t.members)})이에요. 첫 화면이나 글쓰기 안내를 다듬어 볼 때예요.`;

      rows.textContent = '';
      data.weeks.forEach((w) => {
        const tr = el('tr', w.current ? 'growth__current' : '');
        const th = el('th', '', weekLabel(w.start) + (w.current ? ' · 이번 주' : ''));
        th.scope = 'row';
        tr.append(th);
        [w.signups, w.writers, w.posts, w.comments, w.likes].forEach((n) => tr.append(el('td', 'mono', fmt(n))));
        rows.append(tr);
      });
    } catch (err) {
      rows.textContent = '';
      const tr = el('tr', '');
      const td = el('td', '', err.message);
      td.colSpan = 6;
      tr.append(td);
      rows.append(tr);
    }
  }

  HorrorAuth.ready.then((user) => {
    const state = $('#admin-state');
    if (!user) { location.replace(HorrorAuth.loginUrl()); return; }
    if (!user.isAdmin) { state.textContent = '관리자만 볼 수 있는 화면이에요.'; return; }
    state.hidden = true;
    $('#admin-view').hidden = false;
    loadStats();
    load();
  });
})();
