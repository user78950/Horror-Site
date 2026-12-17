/* =========================================================
   심야 archive — 탈출 게임 시제품 (game.js)
   game.html 에서 씁니다. 대본은 public/games/yeonhwa.json 에 있어요.

   규칙 (기획서와 같음)
   - 목표 게이지(준우: 우호도, 주연: 기세)가 100이 되면 승리
   - 원한 게이지가 100이 되면 게임 오버 (점프스케어)
   - 촛불(턴)이 다 꺼지면 새벽 패배
   - 한 턴이 끝날 때 판정 순서: 원한 → 목표 → 촛불
   - 게이지 숫자는 숨김. 주소 뒤에 ?debug=1 을 붙이면 숫자와 선택지 성격이 보여요 (균형 맞추기용)

   점프스케어·효과음은 연출 엔진(effects.js)을 그대로 써서, 화면 깜빡임 제한도 엔진이 지켜요.
   화면에 넣는 글자는 모두 textContent 로 넣어요.
   ========================================================= */

(function () {
  'use strict';

  const root = document.getElementById('game');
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

  // 화면 조각
  const screens = {
    warn: $('#game-warn'),
    select: $('#game-select'),
    chat: $('#game-chat')
  };
  const log = $('#game-log');
  const choicesBox = $('#game-choices');
  const candlesBox = $('#game-candles');
  const debugBox = $('#game-debug');
  const titleBox = $('#game-room');

  let data = null;
  let route = null;            // 고른 캐릭터의 대본
  let routeKey = '';
  let state = null;            // { goal, rage, candles, turn, flags, warnIndex, usedContinue, worst }
  let jumpscareOn = true;
  let skipTyping = null;       // 글자 타이핑을 건너뛰는 함수 (화면을 누르면)
  // 판 번호: 그만하기(×)·다시 시작을 누르면 바뀌어서, 앞 판에서 돌던 대사·자판 소리가 바로 멈춤
  let run = 0;
  const stopRun = () => { run += 1; if (skipTyping) skipTyping(true); skipTyping = null; };

  const show = (name) => Object.keys(screens).forEach((k) => { screens[k].hidden = k !== name; });

  /* ---------- 채팅 화면 ---------- */
  function paintStatus() {
    // 배경 소리 긴장도: 원한이 높을수록 울림이 거칠어지고, 50부터 심장 박동 (game-audio.js)
    if (window.GameAudio && state) GameAudio.setTension(state.rage / 100);
    candlesBox.textContent = '';
    for (let i = 0; i < data.start.candles; i += 1) {
      const c = el('span', 'game-candle' + (i < state.candles ? ' is-lit' : ''));
      c.setAttribute('aria-hidden', 'true');
      candlesBox.append(c);
    }
    candlesBox.setAttribute('aria-label', `남은 촛불 ${state.candles}개`);
    if (DEBUG) {
      debugBox.hidden = false;
      debugBox.textContent = `${route.goalName} ${state.goal} · 원한 ${state.rage} · 촛불 ${state.candles} · ${state.turn + 1}턴`;
    }
  }

  const scrollDown = () => { log.scrollTop = log.scrollHeight; };

  // 말풍선 하나: 연화(g)는 한 글자씩, 내레이션(n)은 서서히 나타남
  async function say(line) {
    const isGhost = line.g !== undefined;
    const text = String(isGhost ? line.g : line.n).replace('{name}', route ? route.name : '');
    if (isGhost) {
      const row = el('div', 'game-msg game-msg--ghost');
      row.append(el('span', 'game-msg__name', data.ghostName));
      const bubble = el('p', 'game-bubble game-bubble--ghost');
      row.append(bubble);
      log.append(row);
      scrollDown();
      const r = run;
      await typeInto(bubble, text);
      if (r !== run) return;
      await sleep(250);
    } else {
      const p = el('p', 'game-narration', text);
      log.append(p);
      scrollDown();
      await sleep(reducedMotion() ? 200 : 700);
    }
  }

  function typeInto(node, text) {
    const r = run;
    return new Promise((resolve) => {
      if (reducedMotion()) { node.textContent = text; resolve(); return; }
      let i = 0;
      let timer = null;
      // cancelled = true 이면 그만하기로 멈춘 것 (글자를 채우지 않고 조용히 끝냄)
      const finish = (cancelled) => { clearTimeout(timer); if (!cancelled) { node.textContent = text; scrollDown(); } skipTyping = null; resolve(); };
      skipTyping = finish;
      const tick = () => {
        if (r !== run) { finish(true); return; }
        i += 1;
        node.textContent = text.slice(0, i);
        const ch = text.charAt(i - 1);
        if (window.GameAudio) GameAudio.key('keyboard', ch);   // 귀신이 자판을 두드리는 소리 (game-audio.js)
        if (i % 8 === 0) scrollDown();
        if (i >= text.length) { finish(); return; }
        timer = setTimeout(tick, '.…?!,'.includes(ch) ? 220 : 45);
      };
      tick();
    });
  }

  async function sayAll(lines) {
    const r = run;
    for (const line of lines || []) { if (r !== run) return; await say(line); }
  }

  function playerSays(text) {
    const row = el('div', 'game-msg game-msg--me');
    row.append(el('p', 'game-bubble game-bubble--me', text));
    log.append(row);
    scrollDown();
  }

  // 원한이 높을 때: 채팅 화면이 살짝 흔들림 (깜빡임 없음)
  function tremble() {
    if (reducedMotion()) return;
    screens.chat.classList.remove('is-trembling');
    void screens.chat.offsetWidth;
    screens.chat.classList.add('is-trembling');
  }

  /* ---------- 진행 ---------- */
  function startRoute(key) {
    stopRun();
    const r = run;
    routeKey = key;
    route = data.routes[key];
    state = {
      goal: data.start.goal,
      rage: data.start.rage,
      candles: data.start.candles,
      turn: 0,
      flags: {},
      warnIndex: 0,
      usedContinue: false,
      worst: null          // 원한을 가장 크게 올린 선택 (게임 오버 힌트용)
    };
    log.textContent = '';
    choicesBox.textContent = '';
    titleBox.textContent = data.roomTitle;
    show('chat');
    // 대화 중에는 휴대폰에서 사이트 메뉴를 숨기고 채팅 화면을 한 화면에 꽉 채움 (style.css 의 game-playing)
    document.body.classList.add('game-playing');
    if (window.GameAudio) GameAudio.start('school');
    screens.chat.scrollIntoView({ block: 'start' });
    paintStatus();
    (async () => {
      await sayAll(data.intro);
      await sleep(400);
      if (r === run) playTurn();
    })();
  }

  async function playTurn() {
    const r = run;
    const turn = route.turns[state.turn];
    choicesBox.textContent = '';
    paintStatus();
    // 원한 경고: 80 이상이면 위험 대사, 60 이상이면 경고 대사를 순서대로 하나씩
    if (state.rage >= 80) {
      tremble();
      if (window.HorrorFX && jumpscareOn) HorrorFX.play('knock');
      await sayAll(route.danger);
    } else if (state.rage >= 60) {
      tremble();
      await sayAll(route.warnings[state.warnIndex % route.warnings.length]);
      state.warnIndex += 1;
    }
    await sayAll(turn.scene);
    await sayAll(turn.ghost);
    if (r !== run) return;
    showChoices(turn);
  }

  // 고른 버튼을 잠깐 빛나게 보여 준 뒤 다음으로 (영상·터치에서도 무엇을 눌렀는지 보이게)
  function pickThen(btn, fn) {
    if (choicesBox.dataset.locked === '1') return;
    choicesBox.dataset.locked = '1';
    choicesBox.querySelectorAll('button').forEach((b) => b.classList.add(b === btn ? 'is-picked' : 'is-dimmed'));
    setTimeout(fn, reducedMotion() ? 150 : 420);
  }

  function showChoices(turn) {
    choicesBox.textContent = '';
    choicesBox.dataset.locked = '';
    turn.choices
      .filter((c) => !c.requires || state.flags[c.requires])
      .forEach((c) => {
        const btn = el('button', 'game-choice', c.text);
        btn.type = 'button';
        if (DEBUG) btn.append(el('span', 'game-choice__debug', ` [${c.kind} ${c.goal >= 0 ? '+' : ''}${c.goal} / 원한 ${c.rage >= 0 ? '+' : ''}${c.rage}]`));
        btn.addEventListener('click', () => pickThen(btn, () => choose(c)));
        choicesBox.append(btn);
      });
    const first = choicesBox.querySelector('button');
    if (first) first.focus({ preventScroll: true });
    scrollDown();
  }

  async function choose(c) {
    const r = run;
    choicesBox.textContent = '';
    const snapshot = { goal: state.goal, rage: state.rage, candles: state.candles, turn: state.turn, flags: Object.assign({}, state.flags) };
    playerSays(c.text);
    if (c.sets) state.flags[c.sets] = true;
    state.goal = Math.max(0, state.goal + c.goal);
    state.rage = Math.max(0, state.rage + c.rage);
    state.candles -= 1;
    if (c.rage > 0 && (!state.worst || c.rage >= state.worst.rage)) state.worst = c;
    // 함정 선택지를 고르면 효과음 (세게 나가기는 최주연 쪽 정답일 수 있어서 소리를 내지 않음)
    if (c.kind === '함정' && window.GameAudio) GameAudio.sfx(c.rage >= 30 ? 'wrongBig' : 'wrong');
    paintStatus();
    await sleep(500);
    await sayAll(c.reaction);
    await sleep(300);
    if (r !== run) return;

    // 판정 순서: 원한 → 목표 → 촛불
    if (state.rage >= 100) return gameOver(snapshot);
    if (state.goal >= 100) return win();
    if (state.candles <= 0) return dawn();
    state.turn += 1;
    playTurn();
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

  const again = () => startRoute(routeKey);
  const other = () => startRoute(routeKey === 'junwoo' ? 'juyeon' : 'junwoo');
  const toSelect = () => { stopRun(); if (window.GameAudio) GameAudio.stop(); document.body.classList.remove('game-playing'); show('select'); };

  async function win() {
    const lowRage = state.rage < 40;
    const ending = (lowRage || !route.endings.winHighRage) ? route.endings.win : route.endings.winHighRage;
    const r = run;
    await sayAll(ending.lines);
    if (r !== run) return;
    store.set(data.id + ':cleared:' + routeKey, '1');
    if (window.GameAudio) { GameAudio.setTension(0); GameAudio.stop(4); }
    endPanel('win', ending.badge, ending.message + ' 2단계는 아직 준비 중이에요.', [
      ['다른 캐릭터로 하기', other, true],
      ['처음부터 다시', again, false]
    ]);
  }

  async function dawn() {
    const r = run;
    await sayAll(route.endings.dawn.lines);
    if (r !== run) return;
    if (window.GameAudio) GameAudio.stop(3);
    endPanel('dawn', '새벽', route.endings.dawn.message, [
      ['처음부터 다시', again, true],
      ['캐릭터 다시 고르기', toSelect, false]
    ]);
  }

  async function gameOver(snapshot) {
    const over = route.endings.over;
    const r = run;
    await sayAll(over.last);
    if (r !== run) return;
    if (window.GameAudio) GameAudio.stop(0.15);
    await sleep(300);
    if (jumpscareOn && window.HorrorFX && HorrorFX.isFxOn()) {
      // 연출 엔진의 점프스케어: 사진은 jumpscares.json 의 id (없으면 엔진이 고른 사진)
      const holder = document.createElement('div');
      holder.dataset.fxImg = data.jumpImage || 'random';
      HorrorFX.play('jump', holder);
      await sleep(1000);
    } else {
      // 점프스케어 없이: 화면이 천천히 어두워짐
      screens.chat.classList.add('is-dark');
      await sleep(1200);
      screens.chat.classList.remove('is-dark');
    }
    await sayAll(over.after);
    if (r !== run) return;
    const hint = (state.worst && (state.worst.hint || data.defaultHints[state.worst.kind])) || '원한이 너무 커졌어요.';
    // 이어하기를 이미 썼다면 "처음부터 다시"가 주 버튼
    const buttons = [['처음부터 다시', again, state.usedContinue]];
    if (!state.usedContinue) {
      // 이어하기: 진 턴을 처음부터 다시, 원한은 낮춰서 (시제품에서는 무료, 한 판에 한 번)
      buttons.unshift(['이어하기 (촛불 1개 더)', () => continueFrom(snapshot), true]);
    }
    buttons.push(['캐릭터 다시 고르기', toSelect, false]);
    endPanel('over', '게임 오버', '힌트: ' + hint, buttons);
  }

  function continueFrom(snapshot) {
    stopRun();
    state.goal = snapshot.goal;
    state.rage = Math.min(snapshot.rage, data.continueRage);
    state.candles = snapshot.candles;
    state.turn = snapshot.turn;
    state.flags = snapshot.flags;
    state.usedContinue = true;
    if (window.GameAudio) GameAudio.start('school');
    log.append(el('p', 'game-narration game-narration--system', '— 꺼졌던 촛불 하나가 다시 켜졌어요 —'));
    playTurn();
  }

  /* ---------- 시작 ---------- */
  // 글자가 써지는 중에 채팅 화면을 누르면 바로 다 보이게
  log.addEventListener('click', () => { if (skipTyping) skipTyping(false); });

  $('#game-start').addEventListener('click', () => {
    jumpscareOn = true;
    if (window.HorrorFX) HorrorFX.enableSound();   // 이 클릭이 소리 허용 역할
    if (window.GameAudio) GameAudio.unlock();
    show('select');
  });
  $('#game-start-calm').addEventListener('click', () => {
    jumpscareOn = false;
    if (window.GameAudio) GameAudio.unlock();   // 점프스케어 없이 해도 배경 소리는 남김
    show('select');
  });
  root.querySelectorAll('[data-route]').forEach((b) => b.addEventListener('click', () => startRoute(b.dataset.route)));
  $('#game-quit').addEventListener('click', toSelect);
  if (window.GameAudio) GameAudio.bindToggle($('#game-sound'));

  fetch('/games/yeonhwa.json')
    .then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
    .then((json) => {
      data = json;
      // 점프스케어 사진 목록을 미리 불러 둠 (게임 오버 때 사진이 늦게 뜨지 않게)
      // 점프스케어 사진을 미리 준비 (터지는 순간 멈추지 않게)
      if (window.HorrorFX) HorrorFX.loadAssets().then(() => { if (HorrorFX.preloadJump) HorrorFX.preloadJump(data.jumpImage || null); });
      root.querySelectorAll('[data-route]').forEach((b) => {
        if (store.get(data.id + ':cleared:' + b.dataset.route)) b.append(el('span', 'game-pick__done', '탈출 성공'));
      });
      $('#game-start').disabled = false;
      $('#game-start-calm').disabled = false;
    })
    .catch(() => {
      $('#game-warn-msg').textContent = '게임을 불러오지 못했어요. 새로고침해 주세요.';
    });
})();
