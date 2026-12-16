/* =========================================================
   심야 archive — 나폴리탄 규칙 게임 「수칙을 지켜라」 시제품 (shift.js)
   shift.html 에서 씁니다. 대본은 public/games/shift-store.json 에 있어요.

   규칙 (기획서와 같음)
   - 사건마다 행동을 고름: 정답(ok) / 위반(minor, 위험 +1) / 큰 위반(major, 위험 +2)
   - 위험이 3이 되면 사건 → 점프스케어 → 배드 엔딩 (한 판에 한 번 이어하기)
     배드 엔딩은 "마지막으로 어긴 수칙"마다 하나씩 있어서 엔딩 도감에 모여요
   - 아침 6시 교대까지 버티면 퇴근 엔딩, 7번 수칙을 끝까지 읽으면 숨은 엔딩
   - 위험은 숫자로 보여 주지 않고, 화면 가장자리가 점점 붉어지는 것으로만 알려 줘요
   - 주소 뒤에 ?debug=1 을 붙이면 위험 수치와 선택지 판정이 보여요 (균형 맞추기용)

   화면: 배경 그림 위에 상태 줄(위) + 대사 상자와 선택지(아래), 수칙 종이는
   넓은 화면에서는 오른쪽에 늘 보이고, 좁은 화면에서는 「수칙서」 버튼으로 펼쳐요.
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
  // 그림 주소는 페이지 위치와 상관없이 사이트 맨 위(/) 기준으로 씀
  const asset = (p) => 'url("' + (String(p).startsWith('/') ? p : '/' + p) + '")';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const DEBUG = new URLSearchParams(location.search).get('debug') === '1';
  const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const store = {
    get(k) { try { return localStorage.getItem('game:' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('game:' + k, v); } catch (e) { /* 저장 못 해도 게임은 계속 */ } }
  };

  const screens = { warn: $('#shift-warn'), archive: $('#shift-archive'), play: $('#shift-play') };
  const stage = screens.play;
  const log = $('#shift-log');
  const choicesBox = $('#shift-choices');
  const clock = $('#shift-clock');
  const rec = $('#shift-rec');
  const dangerLayer = $('#shift-danger');
  const debugBox = $('#shift-debug');
  const paper = $('#shift-paper');
  const paperToggle = $('#shift-paper-toggle');
  const endingBox = $('#shift-ending');

  let data = null;
  let state = null;          // { index, danger, flags, usedContinue, lastRule, lastHint, revealed, violations, time }
  let jumpscareOn = true;
  let skipTyping = null;
  let archiveFilter = 'all';

  function show(name) {
    Object.keys(screens).forEach((k) => { screens[k].hidden = k !== name; });
    // 근무 중에는 무대가 화면 전체를 덮으므로 뒤쪽 페이지가 스크롤되지 않게 함
    document.body.classList.toggle('shift-stage-open', name === 'play');
    if (name !== 'play') closePaper();
  }
  const eventIndex = (id) => data.events.findIndex((e) => e.id === id);

  /* ---------- 엔딩 목록 (도감 순서) ---------- */
  function endingList() {
    const e = data.endings;
    const list = [
      { key: 'clear', kind: 'good', label: e.clear.label, title: e.clear.title, desc: e.clear.desc, hint: e.clear.hint },
      { key: 'secret', kind: 'good', secret: true, label: e.secret.label, title: e.secret.title, desc: e.secret.desc, hint: e.secret.hint }
    ];
    e.bad.forEach((b, i) => list.push({
      key: 'bad-' + b.rule, kind: 'bad', rule: b.rule, label: 'BAD ENDING #' + String(i + 1).padStart(2, '0'),
      title: b.title, desc: b.log, hint: b.hint
    }));
    return list;
  }
  const isUnlocked = (key) => store.get(data.id + ':ending:' + key) === '1'
    // 예전 버전에서 퇴근 기록을 남긴 사람도 도감에 반영
    || (key === 'clear' || key === 'secret') && store.get(data.id + ':cleared:' + key) === '1';
  const unlock = (key) => store.set(data.id + ':ending:' + key, '1');
  const unlockedCount = () => endingList().filter((x) => isUnlocked(x.key)).length;

  /* ---------- 수칙 종이 ---------- */
  function paintPaper() {
    paper.textContent = '';
    const head = el('div', 'shift-paper__head');
    head.append(el('p', 'shift-paper__title', data.paper.title));
    const close = el('button', 'shift-paper__close', '닫기');
    close.type = 'button';
    close.addEventListener('click', closePaper);
    head.append(close);
    paper.append(head);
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

  function openPaper() {
    stage.classList.add('is-paper-open');
    paperToggle.setAttribute('aria-expanded', 'true');
    paperToggle.classList.remove('has-new');
    paper.classList.remove('is-new');
  }
  function closePaper() {
    stage.classList.remove('is-paper-open');
    paperToggle.setAttribute('aria-expanded', 'false');
  }

  /* ---------- 상태 표시 ---------- */
  function paintStatus(time) {
    const ratio = state.danger / data.dangerMax;
    // 배경 소리 긴장도: 위험 0 → 0, 1 → 0.33, 2 → 0.67 (2부터 심장 박동, game-audio.js)
    if (window.GameAudio) GameAudio.setTension(ratio);
    // 위험은 숫자 대신 화면 가장자리의 붉은 기운으로만 보여 줌
    dangerLayer.style.opacity = String(Math.min(1, ratio * 1.1));
    if (time) {
      state.time = time;
      clock.textContent = time;
      rec.textContent = 'REC ● ' + time;
    }
    if (DEBUG) {
      debugBox.hidden = false;
      debugBox.textContent = `위험 ${state.danger} / ${data.dangerMax} · 사건 ${state.index + 1}/${data.events.length} · 단서 ${Object.keys(state.flags).join(', ') || '없음'}`;
    }
  }

  /* ---------- 대사 상자 ---------- */
  const scrollDown = () => { log.scrollTop = log.scrollHeight; };

  // 새 사건이 시작되면 바로 앞 사건의 줄은 흐리게 남기고, 그보다 오래된 줄은 지움
  function turnPage() {
    log.querySelectorAll('.is-old').forEach((n) => n.remove());
    Array.from(log.children).forEach((n) => n.classList.add('is-old'));
  }

  async function say(line) {
    if (line.ifFlag && !state.flags[line.ifFlag]) return;
    if (line.s !== undefined) {
      const row = el('p', 'shift-line shift-line--talk');
      row.append(el('span', 'shift-tag', line.s));
      const text = el('span', 'shift-line__text');
      row.append(text);
      log.append(row);
      scrollDown();
      await typeInto(text, line.t);
      await sleep(250);
    } else {
      // 내레이션도 타자기처럼 한 글자씩 (대사보다 조금 빠르게)
      const p = el('p', 'shift-line');
      log.append(p);
      scrollDown();
      await typeInto(p, line.n, 28);
      await sleep(reducedMotion() ? 200 : 450);
    }
  }

  // 글자를 하나씩 찍으면서 타자기 소리 (game-audio.js). 대사 상자를 누르면 바로 다 보여 줌
  function typeInto(node, text, speed = 45) {
    return new Promise((resolve) => {
      if (reducedMotion()) { node.textContent = text; resolve(); return; }
      let i = 0;
      let timer = null;
      const finish = () => { clearTimeout(timer); node.textContent = text; skipTyping = null; scrollDown(); resolve(); };
      skipTyping = finish;
      const tick = () => {
        i += 1;
        node.textContent = text.slice(0, i);
        const ch = text.charAt(i - 1);
        if (window.GameAudio) GameAudio.key('typewriter', ch);
        if (i % 12 === 0) scrollDown();
        if (i >= text.length) { finish(); return; }
        timer = setTimeout(tick, '.…?!,'.includes(ch) ? 220 : speed);
      };
      tick();
    });
  }

  async function sayAll(lines) { for (const line of lines || []) await say(line); }

  function playerDoes(text) {
    const row = el('p', 'shift-line shift-line--me');
    row.append(el('span', 'shift-tag shift-tag--me', '나'), el('span', 'shift-line__text', text));
    log.append(row);
    scrollDown();
  }

  function tremble() {
    if (reducedMotion()) return;
    stage.classList.remove('is-trembling');
    void stage.offsetWidth;
    stage.classList.add('is-trembling');
  }

  /* ---------- 진행 ---------- */
  function start() {
    state = { index: 0, danger: 0, flags: {}, usedContinue: false, lastRule: null, lastHint: null, revealed: false, violations: 0, time: '23:58' };
    log.textContent = '';
    choicesBox.textContent = '';
    endingBox.hidden = true;
    endingBox.textContent = '';
    stage.classList.remove('is-over');
    paintPaper();
    show('play');
    if (window.GameAudio) GameAudio.start('store');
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
    turnPage();
    paintStatus(ev.time);
    if (ev.sfx && window.GameAudio) GameAudio.sfx(ev.sfx);   // 문 종소리, 전화벨
    if (ev.revealPaper && !state.revealed) {
      state.revealed = true;
      paintPaper();
      paper.classList.add('is-new');
      paperToggle.classList.add('has-new');   // 좁은 화면: 「수칙서」 버튼에 빨간 점
    }
    await sayAll(ev.lines);
    showChoices(ev);
  }

  function showChoices(ev) {
    choicesBox.textContent = '';
    ev.choices.forEach((c) => {
      const btn = el('button', 'shift-choice');
      btn.type = 'button';
      btn.append(el('span', 'shift-choice__text', c.text));
      if (DEBUG) btn.append(el('span', 'game-choice__debug', ` [${c.result}${c.rule ? ' · ' + c.rule + '번' : ''}]`));
      btn.addEventListener('click', () => choose(ev, c));
      choicesBox.append(btn);
    });
  }

  async function choose(ev, c) {
    choicesBox.textContent = '';
    const snapshot = { index: state.index, danger: state.danger, flags: Object.assign({}, state.flags), revealed: state.revealed, violations: state.violations };
    playerDoes(c.text);
    if (c.sets) state.flags[c.sets] = true;
    const add = c.result === 'major' ? 2 : c.result === 'minor' ? 1 : 0;
    if (add) {
      state.danger += add;
      state.violations += 1;
      state.lastRule = c.rule || null;
      state.lastHint = c.hint || null;
      tremble();
      // 잘못 고르면 효과음: 위반은 낮게 가라앉는 불협화음, 큰 위반은 쿵 + 쇠 긁는 소리 (game-audio.js)
      if (window.GameAudio) GameAudio.sfx(add === 2 ? 'wrongBig' : 'wrong');
    }
    paintStatus();
    await sleep(450);
    await sayAll(c.reaction);
    await sleep(600);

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

  /* ---------- 결말 화면 ---------- */
  function actionButtons(list) {
    const row = el('div', 'shift-ending__actions');
    list.forEach(([label, fn, primary]) => {
      const b = el('button', 'btn ' + (primary ? 'btn--primary btn--lg' : 'btn--ghost'), label);
      b.type = 'button';
      b.addEventListener('click', fn);
      row.append(b);
    });
    return row;
  }

  function openEnding(kind, nodes) {
    endingBox.textContent = '';
    endingBox.className = 'shift-ending shift-ending--' + kind;
    const bgImg = kind === 'bad' ? data.badBg : data.bg;
    const bg = el('div', 'shift-ending__bg');
    bg.style.backgroundImage = asset(bgImg);   // 대본 파일에 적힌 우리 사이트 그림 주소
    endingBox.append(bg, el('div', 'shift-ending__shade'));
    const inner = el('div', 'shift-ending__inner');
    nodes.forEach((n) => inner.append(n));
    endingBox.append(inner);
    endingBox.hidden = false;
    stage.classList.add('is-over');
    closePaper();
    const first = endingBox.querySelector('.btn--primary');
    if (first) first.focus({ preventScroll: true });
  }

  function leaveToArchive() {
    if (window.GameAudio) GameAudio.stop();
    paintArchive();
    show('archive');
    window.scrollTo(0, 0);
  }

  async function finish(kind) {
    const ending = data.endings[kind];
    await sayAll(ending.lines);
    unlock(kind);
    if (window.GameAudio) { GameAudio.setTension(0); GameAudio.stop(4); }
    await sleep(700);

    const badge = el('p', 'shift-badge shift-badge--good', ending.label);
    const title = el('h2', 'shift-ending__title', ending.title);
    const logBox = el('div', 'shift-log-card');
    const logHead = el('div', 'shift-log-card__head');
    logHead.append(el('span', '', '근무 기록 · 퇴근 완료'), el('span', '', 'REC ● ' + state.time));
    logBox.append(logHead, el('p', 'shift-log-card__text', ending.desc));
    if (ending.message) logBox.append(el('p', 'shift-log-card__note', ending.message));
    const stats = el('dl', 'shift-stats');
    [
      ['근무 시간', '23:58 → ' + state.time],
      ['어긴 수칙', state.violations ? state.violations + '번' : '없음'],
      ['모은 엔딩', unlockedCount() + ' / ' + endingList().length]
    ].forEach(([k, v]) => {
      const d = el('div', 'shift-stats__item');
      d.append(el('dt', '', k), el('dd', '', v));
      stats.append(d);
    });
    openEnding('good', [badge, title, logBox, stats, actionButtons([
      ['처음부터 다시', start, true],
      ['엔딩 도감 보기', leaveToArchive, false]
    ])]);
  }

  async function incident(snapshot) {
    const over = data.endings.over;
    choicesBox.textContent = '';
    await sayAll(over.last);
    if (window.GameAudio) GameAudio.stop(0.15);   // 점프스케어 직전에 배경 소리를 뚝 끊음
    await sleep(300);
    if (jumpscareOn && window.HorrorFX && HorrorFX.isFxOn()) {
      const holder = document.createElement('div');
      holder.dataset.fxImg = data.jumpImage || 'random';
      HorrorFX.play('jump', holder);
      await sleep(1000);
    } else {
      stage.classList.add('is-dark');
      await sleep(1200);
      stage.classList.remove('is-dark');
    }

    // 마지막으로 어긴 수칙의 배드 엔딩
    const bad = data.endings.bad.find((b) => b.rule === state.lastRule);
    const no = bad ? data.endings.bad.indexOf(bad) + 1 : 0;
    if (bad) unlock('bad-' + bad.rule);

    const badge = el('p', 'shift-badge shift-badge--bad', bad ? 'BAD ENDING #' + String(no).padStart(2, '0') : 'BAD ENDING');
    const title = el('h2', 'shift-ending__title', bad ? bad.title : '수칙을 너무 많이 어겼다');
    const nodes = [badge, title];
    if (state.lastRule) {
      const rule = el('div', 'shift-rule-callout');
      rule.append(el('span', 'shift-rule-callout__label', '어긴 수칙 ' + state.lastRule + '번'));
      rule.append(el('p', 'shift-rule-callout__text', state.lastHint || '「' + ruleText(state.lastRule) + '」'));
      nodes.push(rule);
    }
    const logBox = el('div', 'shift-log-card shift-log-card--bad');
    const logHead = el('div', 'shift-log-card__head');
    logHead.append(el('span', '', '근무 기록 · 연락 두절'), el('span', '', 'REC ● ' + state.time));
    logBox.append(logHead, el('p', 'shift-log-card__text', bad ? bad.log : over.after.map((l) => l.n).join(' ')));
    nodes.push(logBox);

    const buttons = [];
    if (!state.usedContinue) {
      // 이어하기: 사건이 일어난 바로 그 장면부터, 위험은 낮춰서 (시제품에서는 무료, 한 판에 한 번)
      buttons.push(['이어하기 (' + data.events[snapshot.index].time + ' 그 사건부터)', () => continueFrom(snapshot), true]);
    }
    buttons.push(['처음부터 다시', start, state.usedContinue]);
    buttons.push(['엔딩 도감 보기', leaveToArchive, false]);
    nodes.push(actionButtons(buttons));
    if (state.usedContinue) nodes.push(el('p', 'shift-ending__note', '이어하기는 한 판에 한 번만 할 수 있어요.'));
    openEnding('bad', nodes);
  }

  function continueFrom(snapshot) {
    state.index = snapshot.index;
    state.danger = Math.min(snapshot.danger, data.continueDanger);
    state.flags = snapshot.flags;
    state.revealed = snapshot.revealed;
    state.violations = snapshot.violations;
    state.usedContinue = true;
    endingBox.hidden = true;
    endingBox.textContent = '';
    stage.classList.remove('is-over');
    if (window.GameAudio) GameAudio.start('store');
    paintPaper();
    log.textContent = '';
    log.append(el('p', 'shift-line shift-line--system', '형광등이 다시 켜졌어요.'));
    playEvent();
  }

  /* ---------- 엔딩 도감 ---------- */
  function lockIcon() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '30');
    svg.setAttribute('height', '30');
    svg.setAttribute('aria-hidden', 'true');
    const body = document.createElementNS(NS, 'rect');
    [['x', '5'], ['y', '11'], ['width', '14'], ['height', '10'], ['rx', '2']].forEach(([k, v]) => body.setAttribute(k, v));
    const arc = document.createElementNS(NS, 'path');
    arc.setAttribute('d', 'M8 11V8a4 4 0 0 1 8 0v3');
    [body, arc].forEach((n) => { n.setAttribute('fill', 'none'); n.setAttribute('stroke', 'currentColor'); n.setAttribute('stroke-width', '1.6'); svg.append(n); });
    return svg;
  }

  function paintArchive() {
    const list = endingList();
    const total = list.length;
    const got = list.filter((x) => isUnlocked(x.key)).length;
    $('#shift-progress-text').textContent = `모은 엔딩 ${got} / ${total} (${Math.round((got / total) * 100)}%)`;
    $('#shift-progress-fill').style.width = (got / total) * 100 + '%';

    const tabs = $('#shift-tabs');
    tabs.textContent = '';
    const counts = {
      all: total,
      good: list.filter((x) => x.kind === 'good').length,
      bad: list.filter((x) => x.kind === 'bad').length,
      locked: total - got
    };
    [['all', '전체'], ['good', '퇴근 엔딩'], ['bad', '배드 엔딩'], ['locked', '아직 못 본 엔딩']].forEach(([key, name]) => {
      const b = el('button', 'shift-tab', `${name} ${counts[key]}`);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(archiveFilter === key));
      b.addEventListener('click', () => { archiveFilter = key; paintArchive(); });
      tabs.append(b);
    });

    const grid = $('#shift-cards');
    grid.textContent = '';
    list.forEach((x) => {
      const open = isUnlocked(x.key);
      if (archiveFilter === 'locked' && open) return;
      if ((archiveFilter === 'good' || archiveFilter === 'bad') && x.kind !== archiveFilter) return;
      const card = el('article', 'shift-card shift-card--' + (open ? x.kind : 'locked'));
      const thumb = el('div', 'shift-card__thumb');
      if (open) {
        thumb.style.backgroundImage = asset(x.kind === 'bad' ? data.badBg : data.bg);
      } else {
        const lock = el('div', 'shift-card__lock');
        lock.append(lockIcon(), el('span', '', '잠긴 기록'));
        thumb.append(lock);
      }
      thumb.append(el('span', 'shift-card__badge', x.label));
      card.append(thumb);
      const body = el('div', 'shift-card__body');
      body.append(el('h2', 'shift-card__title', open ? x.title : '??? (아직 못 본 엔딩)'));
      body.append(el('p', 'shift-card__desc', open ? x.desc : (x.kind === 'bad' ? x.rule + '번 수칙과 관련된 결말이에요.' : '수칙을 지키면 만날 수 있는 결말이에요.')));
      const foot = el('p', 'shift-card__foot');
      if (open) foot.textContent = x.kind === 'bad' ? '어긴 수칙 ' + x.rule + '번' : (x.secret ? '숨은 결말' : '아침까지 버텼어요');
      else foot.textContent = '힌트: ' + x.hint;
      body.append(foot);
      card.append(body);
      grid.append(card);
    });
    if (!grid.children.length) grid.append(el('p', 'muted', '여기에 들어갈 엔딩이 아직 없어요.'));
  }

  function paintIntroArchiveButton() {
    $('#shift-open-archive').textContent = `엔딩 도감 (${unlockedCount()} / ${endingList().length})`;
  }

  /* ---------- 시작 ---------- */
  log.addEventListener('click', () => { if (skipTyping) skipTyping(); });

  paperToggle.addEventListener('click', () => {
    if (stage.classList.contains('is-paper-open')) closePaper(); else openPaper();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stage.classList.contains('is-paper-open')) closePaper();
  });

  function beginWithFx() {
    jumpscareOn = true;
    if (window.HorrorFX) HorrorFX.enableSound();   // 이 클릭이 소리 허용 역할
    if (window.GameAudio) GameAudio.unlock();
    start();
  }
  $('#shift-start').addEventListener('click', beginWithFx);
  $('#shift-archive-play').addEventListener('click', beginWithFx);
  $('#shift-start-calm').addEventListener('click', () => {
    jumpscareOn = false;
    if (window.GameAudio) GameAudio.unlock();   // 점프스케어 없이 해도 배경 소리는 남김
    start();
  });
  $('#shift-quit').addEventListener('click', () => {
    if (window.GameAudio) GameAudio.stop();
    paintIntroArchiveButton();
    show('warn');
  });
  $('#shift-open-archive').addEventListener('click', () => { paintArchive(); show('archive'); });
  $('#shift-archive-back').addEventListener('click', () => { paintIntroArchiveButton(); show('warn'); window.scrollTo(0, 0); });

  if (window.GameAudio) GameAudio.bindToggle($('#shift-sound'));

  fetch('/games/shift-store.json')
    .then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
    .then((json) => {
      data = json;
      if (window.HorrorFX) HorrorFX.loadAssets();
      // 배경 그림은 대본 파일에 적힌 주소를 CSS 변수로 넘겨 줌
      document.documentElement.style.setProperty('--shift-bg', asset(data.bg));
      $('#shift-place').textContent = data.chapter || data.place;
      paintIntroArchiveButton();
      ['#shift-start', '#shift-start-calm', '#shift-open-archive'].forEach((s) => { $(s).disabled = false; });
      // 사이트 메뉴 「내 도감」(shift.html?view=archive)으로 들어오면 엔딩 도감을 바로 보여 줌
      if (new URLSearchParams(location.search).get('view') === 'archive') { paintArchive(); show('archive'); }
    })
    .catch(() => { $('#shift-warn-msg').textContent = '게임을 불러오지 못했어요. 새로고침해 주세요.'; });
})();
