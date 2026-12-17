/* =========================================================
   심야 archive — 첫 화면 (home.js, index.html 에서만 씀)
   - 내 엔딩 도감: 수칙 게임(shift.js)이 이 브라우저에 남긴 엔딩 기록을 셈
   - 괴담 아카이브: 소름이 많은 글(없으면 최신 글) 4편
   - 「저도 기다려요」: 준비 중인 시리즈를 기다리는 사람 수를 셈 (누가 눌렀는지는 저장 안 함)
   화면에 넣는 글자는 모두 textContent 로 넣어요.
   ========================================================= */

(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const el = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 저장 못 해도 괜찮음 */ } }
  };
  const fmt = (n) => Number(n || 0).toLocaleString('ko-KR');

  /* ---------- 내 엔딩 도감 ---------- */
  // 엔딩 목록은 게임 대본에서 읽어서, 엔딩이 늘어나도 숫자가 저절로 맞게 함 (shift.js 의 endingList 와 같은 규칙)
  // 1장·2장 엔딩을 합쳐서 셈
  const getGame = (id) => fetch('/games/' + id + '.json').then((r) => (r.ok ? r.json() : Promise.reject(new Error('load'))));
  Promise.all([getGame('shift-store'), getGame('shift-bus')])
    .then((games) => {
      const keys = [];
      games.forEach((data) => {
        const own = ['clear', 'secret'].concat(data.endings.normal ? ['normal'] : [], (data.endings.bad || []).map((b) => 'bad-' + b.rule));
        own.forEach((k) => keys.push({ id: data.id, k }));
      });
      const got = keys.filter(({ id, k }) => store.get('game:' + id + ':ending:' + k) === '1'
        || ((k === 'clear' || k === 'secret') && store.get('game:' + id + ':cleared:' + k) === '1')).length;
      $('#home-dex-got').textContent = String(got);
      $('#home-dex-total').textContent = String(keys.length);
      $('#home-dex-fill').style.width = Math.max(got ? 0 : 3, (got / keys.length) * 100) + '%';
      if (got) {
        $('#home-dex-text').textContent = got === keys.length
          ? '모든 결말을 모았어요. 대단해요!'
          : `결말 ${got}개를 봤어요. 아직 ${keys.length - got}개가 남아 있어요.`;
      }
    })
    .catch(() => { /* 못 불러와도 기본 문구 그대로 */ });

  /* ---------- 괴담 아카이브: 지금 소름 돋는 글 ---------- */
  const CATEGORY = { intl: '해외 번역', real: '국내 실화', novel: '단편 창작', legend: '도시전설·오컬트', film: '공포영화 리뷰' };
  const picks = $('#home-picks');

  function pickCard(p) {
    const a = el('a', 'pick-card');
    a.href = '/post/' + p.id;
    a.append(el('span', 'pick-card__tag', (p.isBest ? 'BEST · ' : '') + (CATEGORY[p.category] || '괴담')));
    a.append(el('span', 'pick-card__title', p.title));
    a.append(el('span', 'pick-card__meta', '소름 ' + fmt(p.likes) + ' · 댓글 ' + fmt(p.comments)));
    return a;
  }

  (async () => {
    try {
      const get = async (q) => (await (await fetch('/api/posts' + q)).json()).posts || [];
      let list = (await get('?sort=hot')).filter((p) => p.likes > 0);
      if (list.length < 4) {
        // 소름 받은 글이 적으면 최신 글로 채움
        const seen = new Set(list.map((p) => p.id));
        list = list.concat((await get('')).filter((p) => !seen.has(p.id)));
      }
      picks.textContent = '';
      if (!list.length) {
        const empty = el('div', 'pick-empty');
        empty.append(el('p', '', '아직 아카이브에 글이 없어요. 첫 괴담을 남겨 주세요.'));
        const go = el('a', 'btn btn--ghost', '괴담 쓰기');
        go.href = 'write.html';
        empty.append(go);
        picks.append(empty);
        return;
      }
      list.slice(0, 4).forEach((p) => picks.append(pickCard(p)));
    } catch (e) {
      picks.textContent = '';
      picks.append(el('p', 'muted', '글을 불러오지 못했어요. 괴담 아카이브에서 확인해 주세요.'));
    }
  })();

  /* ---------- 「저도 기다려요」 ---------- */
  const wait = $('#home-wait');
  if (wait) {
    const key = wait.dataset.wait;
    const msg = $('#home-wait-msg');
    const done = () => {
      wait.disabled = true;
      wait.setAttribute('aria-pressed', 'true');
      wait.textContent = '기다리는 중이에요';
      msg.textContent = '알려 주셔서 고마워요. 기다리는 분이 많으면 먼저 만들게요.';
    };
    if (store.get('home:wait:' + key) === '1') done();
    wait.addEventListener('click', () => {
      wait.disabled = true;
      fetch('/api/stats/wait/' + encodeURIComponent(key), { method: 'POST' })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('fail'))))
        .then(() => { store.set('home:wait:' + key, '1'); done(); })
        .catch(() => { wait.disabled = false; msg.textContent = '지금은 전하지 못했어요. 잠시 후 다시 눌러 주세요.'; });
    });
  }
})();
