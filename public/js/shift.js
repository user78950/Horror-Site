/* =========================================================
   심야 archive — 나폴리탄 규칙 게임 「수칙을 지켜라」 시제품 (shift.js)
   shift.html 에서 씁니다. 대본은 public/games/shift-store.json 에 있어요.

   규칙 (기획서와 같음)
   - 사건마다 행동을 고름: 정답(ok) / 위반(minor, 위험 +1) / 큰 위반(major, 위험 +2)
   - 위험이 3이 되면 사건 → 점프스케어 → 근무 실패 (한 판에 한 번 이어하기)
   - 아침 6시 교대까지 버티면 클리어, 7번 수칙을 끝까지 읽으면 숨은 퇴근
   - 주소 뒤에 ?debug=1 을 붙이면 위험 수치와 선택지 판정이 보여요 (균형 맞추기용)

   채팅 화면 모양은 처녀귀신 게임(game.js)과 같은 스타일(game-*)을 써요.
   점프스케어는 연출 엔진(effects.js)을 그대로 써서 화면 깜빡임 제한도 엔진이 지켜요.
   화면에 넣는 글자는 모두 textContent 로 넣어요.
   ========================================================= */

(function () {
  'use strict';

  const root = document.getElementById('shift');
  if (!root) return;

  const $ = (sel, r = document) => r.querySelector(sel);
  const el = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const DEBUG = new URLSearchParams(location.search).get('debug') === '1';
  const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const store = {
    get(k) { try { return localStorage.getItem('game:' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('game:' + k, v); } catch (e) { /* 저장 못 해도 게임은 계속 */ } }
  };

  const screens = { warn: $('#shift-warn'), play: $('#shift-play') };
  const chat = $('#shift-chat');
  const log = $('#shift-log');
  const choicesBox = $('#shift-choices');
  const timeBox = $('#shift-time');
  const lamps = $('#shift-lamps');
  const debugBox = $('#shift-debug');
  const paper = $('#shift-paper');
  const paperToggle = $('#shift-paper-toggle');

  let data = null;
  let state = null;          // { index, danger, flags, usedContinue, lastRule, lastHint, revealed }
  let jumpscareOn = true;
  let skipTyping = null;

  const show = (name) => Object.keys(screens).forEach((k) => { screens[k].hidden = k !== name; });
  const eventIndex = (id) => data.events.findIndex((e) => e.id === id);

  /* ---------- 수칙 종이 ---------- */
  function paintPaper() {
    paper.textContent = '';
    paper.append(el('p', 'shift-paper__title', data.paper.title));
    const ol = el('ol', 'shift-paper__rules');
    data.paper.rules.forEach((r) => {
      // 번호는 글자로 직접 붙임 (사이트 공통 스타일이 목록 번호를 숨기므로)
      const li = el('li', '');
      li.append(el('span', 'shift-paper__num', r.n + '.'), ' ' + r.text);
      ol.append(li);
    });
    paper.append(ol);
    if (state && state.revealed) {
      paper.append(el('p', 'shift-paper__note', data.paper.note));
      const back = el('div', 'shift-paper__back');
      back.append(el('p', 'shift-paper__back-title', '— 종이 뒷면 —'));
      back.append(el('p', 'shift-paper__back-rule', data.paper.back.n + '. ' + data.paper.back.text));
      paper.append(back);
    }
  }
  const ruleText = (n) => {
    const r = data.paper.rules.find((x) => x.n === n) || (data.paper.back.n === n ? data.paper.back : null);
    return r ? r.text : '';
  };

  /* ---------- 상태 표시 ---------- */
  function paintStatus(time) {
    if (time) timeBox.textContent = data.place + ' · ' + time;
    lamps.textContent = '';
    for (let i = 0; i < data.dangerMax; i += 1) {
      const l = el('span', 'shift-lamp' + (i < state.danger ? ' is-on' : ''));
      l.setAttribute('aria-hidden', 'true');
      lamps.append(l);
    }
    lamps.setAttribute('aria-label', `위험 ${state.danger} / ${data.dangerMax}`);
    if (DEBUG) {
      debugBox.hidden = false;
      debugBox.textContent = `위험 ${state.danger} / ${data.dangerMax} · 사건 ${state.index + 1}/${data.events.length} · 단서 ${Object.keys(state.flags).join(', ') || '없음'}`;
    }
  }

  /* ---------- 채팅 ---------- */
  const scrollDown = () => { log.scrollTop = log.scrollHeight; };

  async function say(line) {
    if (line.ifFlag && !state.flags[line.ifFlag]) return;
    if (line.s !== undefined) {
      const row = el('div', 'game-msg game-msg--ghost');
      row.append(el('span', 'game-msg__name', line.s));
      const bubble = el('p', 'game-bubble game-bubble--ghost');
      row.append(bubble);
      log.append(row);
      scrollDown();
      await typeInto(bubble, line.t);
      await sleep(250);
    } else {
      log.append(el('p', 'game-narration', line.n));
      scrollDown();
      await sleep(reducedMotion() ? 200 : 750);
    }
  }

  function typeInto(node, text) {
    return new Promise((resolve) => {
      if (reducedMotion()) { node.textContent = text; resolve(); return; }
      let i = 0;
      let timer = null;
      const finish = () => { clearTimeout(timer); node.textContent = text; skipTyping = null; scrollDown(); resolve(); };
      skipTyping = finish;
      const tick = () => {
        i += 1;
        node.textContent = text.slice(0, i);
        if (i >= text.length) { finish(); return; }
        const ch = text.charAt(i - 1);
        timer = setTimeout(tick, '.…?!,'.includes(ch) ? 220 : 45);
      };
      tick();
    });
  }

  async function sayAll(lines) { for (const line of lines || []) await say(line); }

  function playerDoes(text) {
    const row = el('div', 'game-msg game-msg--me');
    row.append(el('p', 'game-bubble game-bubble--me', text));
    log.append(row);
    scrollDown();
  }

  function flicker() {
    if (reducedMotion()) return;
    chat.classList.remove('is-trembling');
    void chat.offsetWidth;
    chat.classList.add('is-trembling');
  }

  /* ---------- 진행 ---------- */
  function start() {
    state = { index: 0, danger: 0, flags: {}, usedContinue: false, lastRule: null, lastHint: null, revealed: false };
    log.textContent = '';
    choicesBox.textContent = '';
    paintPaper();
    show('play');
    document.body.classList.add('game-playing');
    screens.play.scrollIntoView({ block: 'start' });
    paintStatus('23:58');
    (async () => {
      await sayAll(data.intro);
      await sleep(400);
      playEvent();
    })();
  }

  async function playEvent() {
    const ev = data.events[state.index];
    choicesBox.textContent = '';
    paintStatus(ev.time);
    log.append(el('p', 'game-narration game-narration--system', '— ' + ev.time + ' —'));
    if (ev.revealPaper && !state.revealed) {
      state.revealed = true;
      paintPaper();
      paper.classList.add('is-new');
    }
    await sayAll(ev.lines);
    showChoices(ev);
  }

  function showChoices(ev) {
    choicesBox.textContent = '';
    ev.choices.forEach((c) => {
      const btn = el('button', 'game-choice', c.text);
      btn.type = 'button';
      if (DEBUG) btn.append(el('span', 'game-choice__debug', ` [${c.result}${c.rule ? ' · ' + c.rule + '번' : ''}]`));
      btn.addEventListener('click', () => choose(ev, c));
      choicesBox.append(btn);
    });
    scrollDown();
  }

  async function choose(ev, c) {
    choicesBox.textContent = '';
    const snapshot = { index: state.index, danger: state.danger, flags: Object.assign({}, state.flags), revealed: state.revealed };
    playerDoes(c.text);
    if (c.sets) state.flags[c.sets] = true;
    const add = c.result === 'major' ? 2 : c.result === 'minor' ? 1 : 0;
    if (add) {
      state.danger += add;
      state.lastRule = c.rule || null;
      state.lastHint = c.hint || null;
      flicker();
    }
    paintStatus();
    await sleep(450);
    await sayAll(c.reaction);
    await sleep(300);

    if (c.end === 'over' || state.danger >= data.dangerMax) return incident(snapshot);
    if (c.end === 'clear' || c.end === 'secret') return finish(c.end);
    // 다음 사건: 이어지는 사건(next)이 있으면 그것, 없으면 목록의 다음 (이어지는 사건은 건너뜀)
    if (c.next) {
      state.index = eventIndex(c.next);
    } else {
      let i = state.index + 1;
      const followUps = new Set(data.events.flatMap((e) => e.choices.map((x) => x.next)).filter(Boolean));
      while (i < data.events.length && followUps.has(data.events[i].id)) i += 1;
      state.index = i;
    }
    if (state.index < 0 || state.index >= data.events.length) return finish('clear');
    playEvent();
  }

  /* ---------- 결말 ---------- */
  function endPanel(kind, title, message, buttons) {
    const panel = el('div', 'game-end game-end--' + kind);
    panel.append(el('p', 'game-end__title', title));
    if (message) panel.append(el('p', 'game-end__msg', message));
    const row = el('div', 'game-end__actions');
    buttons.forEach(([label, fn, primary]) => {
      const b = el('button', 'btn btn--sm ' + (primary ? 'btn--primary' : 'btn--ghost'), label);
      b.type = 'button';
      b.addEventListener('click', fn);
      row.append(b);
    });
    panel.append(row);
    choicesBox.textContent = '';
    choicesBox.append(panel);
    scrollDown();
  }

  async function finish(kind) {
    const ending = data.endings[kind];
    await sayAll(ending.lines);
    store.set(data.id + ':cleared:' + kind, '1');
    endPanel('win', ending.title, ending.message, [['처음부터 다시', start, true]]);
  }

  async function incident(snapshot) {
    const over = data.endings.over;
    await sayAll(over.last);
    await sleep(300);
    if (jumpscareOn && window.HorrorFX && HorrorFX.isFxOn()) {
      const holder = document.createElement('div');
      holder.dataset.fxImg = data.jumpImage || 'random';
      HorrorFX.play('jump', holder);
      await sleep(1000);
    } else {
      chat.classList.add('is-dark');
      await sleep(1200);
      chat.classList.remove('is-dark');
    }
    await sayAll(over.after);
    const hint = state.lastHint || (state.lastRule ? `${state.lastRule}번 수칙을 어겼어요: 「${ruleText(state.lastRule)}」` : '수칙을 너무 많이 어겼어요.');
    const buttons = [];
    if (!state.usedContinue) {
      // 이어하기: 사건이 일어난 바로 그 장면부터, 위험은 낮춰서 (시제품에서는 무료, 한 판에 한 번)
      buttons.push(['이어하기 (그 사건부터)', () => continueFrom(snapshot), true]);
    }
    buttons.push(['처음부터 다시', start, state.usedContinue]);
    endPanel('over', '근무 실패', '힌트: ' + hint, buttons);
  }

  function continueFrom(snapshot) {
    state.index = snapshot.index;
    state.danger = Math.min(snapshot.danger, data.continueDanger);
    state.flags = snapshot.flags;
    state.revealed = snapshot.revealed;
    state.usedContinue = true;
    paintPaper();
    log.append(el('p', 'game-narration game-narration--system', '— 형광등이 다시 켜졌어요 —'));
    playEvent();
  }

  /* ---------- 시작 ---------- */
  log.addEventListener('click', () => { if (skipTyping) skipTyping(); });

  // 휴대폰: 수칙 종이를 펼치고 닫기 (컴퓨터에서는 항상 옆에 보임)
  paperToggle.addEventListener('click', () => {
    const open = root.classList.toggle('is-paper-open');
    paperToggle.setAttribute('aria-expanded', String(open));
    paperToggle.textContent = open ? '수칙 닫기' : '수칙 보기';
    paper.classList.remove('is-new');
  });

  $('#shift-start').addEventListener('click', () => {
    jumpscareOn = true;
    if (window.HorrorFX) HorrorFX.enableSound();   // 이 클릭이 소리 허용 역할
    start();
  });
  $('#shift-start-calm').addEventListener('click', () => { jumpscareOn = false; start(); });
  $('#shift-quit').addEventListener('click', () => {
    document.body.classList.remove('game-playing');
    root.classList.remove('is-paper-open');
    show('warn');
  });

  fetch('/games/shift-store.json')
    .then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
    .then((json) => {
      data = json;
      if (window.HorrorFX) HorrorFX.loadAssets();
      const done = ['clear', 'secret'].filter((k) => store.get(data.id + ':cleared:' + k));
      if (done.length) $('#shift-record').textContent = done.includes('secret') ? '기록: 숨은 퇴근까지 찾았어요.' : '기록: 무사히 퇴근했어요. 숨은 퇴근도 있어요.';
      $('#shift-start').disabled = false;
      $('#shift-start-calm').disabled = false;
    })
    .catch(() => { $('#shift-warn-msg').textContent = '게임을 불러오지 못했어요. 새로고침해 주세요.'; });
})();
