/* =========================================================
   심야 archive — 나폴리탄 규칙 게임 「수칙을 지켜라」 시제품 (shift.js)
   shift.html 에서 씁니다. 대본은 public/games/ 의 JSON 파일에 있어요.
   - shift.html          → 제1장 편의점 (shift-store.json)
   - shift.html?game=bus → 제2장 심야버스 (shift-bus.json)

   녹화 모드 (주소 끝에 &record=1, 예: shift.html?game=bus&record=1)
   - 숏폼 녹화용: 시작할 때 큰 제목 화면(대본의 recordHook), 플레이 중에는 ×·소리 버튼을 숨기고,
     엔딩 뒤에 "직접 해 보기 · 심야 archive" 안내 화면을 보여 줘요. 소리는 자동으로 켜요.
   - 컴퓨터에서는 「세로 녹화 창 열기」로 휴대폰 비율(9:16) 창을 따로 띄워 그 창만 녹화해요.

   2장부터 쓰는 장치
   - 수칙서 손상(damage): 사건이 시작될 때 수칙의 일부 단어가 번지거나(blur),
     누군가 다른 글로 덧써요(rewrite). 번진 단어는 화면에도 코드에도 남기지 않아요
     (복사해서 몰래 읽을 수 없게). 잔잔하게 모드에서는 첫 글자만 보여 줘요.
   - 마지막 추리(deduce): 마지막 사건 뒤에 질문 하나. 맞히면 TRUE, 수칙을 한 번도
     어기지 않고 맞히면 HIDDEN, 틀리면 NORMAL 엔딩이에요.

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
  const RECORD = new URLSearchParams(location.search).get('record') === '1';
  const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const store = {
    get(k) { try { return localStorage.getItem('game:' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('game:' + k, v); } catch (e) { /* 저장 못 해도 게임은 계속 */ } }
  };

  // 주소의 ?game= 값으로 고르는 대본 (정해 둔 이름만 허용)
  const GAMES = { store: 'shift-store', bus: 'shift-bus' };
  // 엔딩 도감 위쪽의 장 고르기 (순서대로)
  const CHAPTERS = [['store', '제1장 · 24시 편의점'], ['bus', '제2장 · 472번 심야버스']];
  const gameUrl = (key, archive) => 'shift.html' + (key === 'store' ? (archive ? '?view=archive' : '') : '?game=' + key + (archive ? '&view=archive' : ''));
  const gameKey = GAMES[new URLSearchParams(location.search).get('game')] ? new URLSearchParams(location.search).get('game') : 'store';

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
  const startTime = () => data.startTime || '23:58';
  let skipTyping = null;
  // 판 번호: 그만하기(×)·다시 시작을 누르면 바뀌어서, 앞 판에서 돌던 대사·타자기 소리가 바로 멈춤
  let run = 0;
  const stopRun = () => { run += 1; if (skipTyping) skipTyping(true); skipTyping = null; };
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
    if (e.normal) list.push({ key: 'normal', kind: 'good', normal: true, label: e.normal.label, title: e.normal.title, desc: e.normal.desc, hint: e.normal.hint });
    e.bad.forEach((b, i) => list.push({
      key: 'bad-' + b.rule, kind: 'bad', rule: b.rule, label: 'BAD ENDING #' + String(i + 1).padStart(2, '0'),
      title: b.title, desc: b.log, hint: b.hint, bg: b.bg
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
      li.append(el('span', 'shift-paper__num', r.n + '.'), ' ');
      appendRuleText(li, r);
      ol.append(li);
    });
    paper.append(ol);
    // 뒷면이 없는 수칙서는 손글씨 메모를 처음부터 보여 줌
    if (!data.paper.back && data.paper.note) paper.append(el('p', 'shift-paper__note', data.paper.note));
    if (state && state.revealed && data.paper.back) {
      paper.append(el('p', 'shift-paper__note', data.paper.note));
      const back = el('div', 'shift-paper__back');
      back.append(el('p', 'shift-paper__back-title', '— 종이 뒷면 —'));
      back.append(el('p', 'shift-paper__back-rule', data.paper.back.n + '. ' + data.paper.back.text));
      paper.append(back);
    }
  }
  // 수칙 한 줄 그리기: 덧쓴 글이면 다른 잉크로, 번진 단어는 얼룩 글자로 바꿔서 넣음
  function appendRuleText(li, r) {
    const dmg = state && state.damage[r.n];
    if (dmg && dmg.rewrite) {
      li.append(el('span', 'shift-ink-other', dmg.rewrite));
      return;
    }
    const blurs = (dmg && dmg.blur) || [];
    let rest = r.text;
    while (rest) {
      // 남은 글에서 가장 먼저 나오는 번진 단어를 찾음
      let at = -1;
      let word = '';
      blurs.forEach((w) => { const i = rest.indexOf(w); if (i >= 0 && (at < 0 || i < at)) { at = i; word = w; } });
      if (at < 0) { li.append(rest); break; }
      if (at > 0) li.append(rest.slice(0, at));
      li.append(smudge(word));
      rest = rest.slice(at + word.length);
    }
  }
  // 번진 단어: 진짜 글자는 넣지 않고 얼룩만 (잔잔하게 모드는 첫 글자만 남김)
  function smudge(word) {
    const keepFirst = !jumpscareOn;
    const shown = Array.from(word).map((ch, i) => (ch === ' ' ? ' ' : keepFirst && i === 0 ? ch : '▒')).join('');
    const s = el('span', 'shift-ink-blur', shown);
    s.setAttribute('aria-label', '번져서 읽을 수 없는 글자');
    return s;
  }
  function applyDamage(ev) {
    let changed = false;
    (ev.damage || []).forEach((d) => {
      if (d.ifFlag && !state.flags[d.ifFlag]) return;
      (d.blur || []).forEach((b) => {
        const cur = state.damage[b.rule] || (state.damage[b.rule] = {});
        cur.blur = (cur.blur || []).concat(b.words);
        changed = true;
      });
      (d.rewrite || []).forEach((w) => {
        state.damage[w.rule] = Object.assign(state.damage[w.rule] || {}, { rewrite: w.text });
        changed = true;
      });
    });
    if (changed) {
      paintPaper();
      paper.classList.add('is-new');
      paperToggle.classList.add('has-new');   // 좁은 화면: 「수칙서」 버튼에 빨간 점
    }
  }

  const ruleText = (n) => {
    const back = data.paper.back;
    const r = data.paper.rules.find((x) => x.n === n) || (back && back.n === n ? back : null);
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
      debugBox.textContent = `위험 ${state.danger} / ${data.dangerMax} · 사건 ${state.index + 1}/${data.events.length} · 단서 ${Object.keys(state.flags).join(', ') || '없음'} · 위반 ${state.violations}`;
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
    const r = run;
    if (line.s !== undefined) {
      const row = el('p', 'shift-line shift-line--talk');
      row.append(el('span', 'shift-tag', line.s));
      const text = el('span', 'shift-line__text');
      row.append(text);
      log.append(row);
      scrollDown();
      await typeInto(text, line.t);
      if (r !== run) return;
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
        if (window.GameAudio) GameAudio.key('typewriter', ch);
        if (i % 12 === 0) scrollDown();
        if (i >= text.length) { finish(); return; }
        timer = setTimeout(tick, '.…?!,'.includes(ch) ? 220 : speed);
      };
      tick();
    });
  }

  async function sayAll(lines) {
    const r = run;
    for (const line of lines || []) { if (r !== run) return; await say(line); }
  }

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
    stopRun();
    const r = run;
    state = { index: 0, danger: 0, flags: {}, damage: {}, usedContinue: false, lastRule: null, lastHint: null, revealed: false, violations: 0, time: startTime() };
    log.textContent = '';
    choicesBox.textContent = '';
    endingBox.hidden = true;
    endingBox.textContent = '';
    stage.classList.remove('is-over');
    paintPaper();
    show('play');
    if (window.GameAudio) GameAudio.start(data.audio || 'store');
    paintStatus(startTime());
    (async () => {
      await sayAll(data.intro);
      await sleep(400);
      if (r === run) playEvent();
    })();
  }

  async function playEvent() {
    const r = run;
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
    applyDamage(ev);
    await sayAll(ev.lines);
    if (r !== run) return;
    if (ev.deduce) showDeduce(); else showChoices(ev);
  }

  /* ---------- 마지막 추리 ---------- */
  function showDeduce() {
    const q = data.endings.deduce;
    choicesBox.textContent = '';
    choicesBox.dataset.locked = '';
    choicesBox.append(el('p', 'shift-deduce__q', q.question));
    q.options.forEach((o) => {
      const btn = el('button', 'shift-choice shift-choice--deduce');
      btn.type = 'button';
      btn.append(el('span', 'shift-choice__text', o.text));
      if (DEBUG) btn.append(el('span', 'game-choice__debug', o.correct ? ' [정답]' : ' [오답]'));
      btn.addEventListener('click', () => pickThen(btn, async () => {
        choicesBox.textContent = '';
        playerDoes('운행일지에 적는다: ' + o.text);
        const r = run;
        await sleep(600);
        if (r !== run) return;
        if (o.correct) return finish(state.violations === 0 ? 'secret' : 'clear');
        state.wrongWhy = o.why || null;
        finish('normal');
      }));
      choicesBox.append(btn);
    });
  }

  // 고른 버튼을 잠깐 빛나게 보여 준 뒤 다음으로 (영상·터치에서도 무엇을 눌렀는지 보이게)
  function pickThen(btn, fn) {
    if (choicesBox.dataset.locked === '1') return;   // 두 번 눌러도 한 번만
    choicesBox.dataset.locked = '1';
    choicesBox.querySelectorAll('button').forEach((b) => b.classList.add(b === btn ? 'is-picked' : 'is-dimmed'));
    setTimeout(fn, reducedMotion() ? 150 : 420);
  }

  function showChoices(ev) {
    choicesBox.textContent = '';
    choicesBox.dataset.locked = '';
    ev.choices.forEach((c) => {
      const btn = el('button', 'shift-choice');
      btn.type = 'button';
      btn.append(el('span', 'shift-choice__text', c.text));
      if (DEBUG) btn.append(el('span', 'game-choice__debug', ` [${c.result}${c.rule ? ' · ' + c.rule + '번' : ''}]`));
      btn.addEventListener('click', () => pickThen(btn, () => choose(ev, c)));
      choicesBox.append(btn);
    });
  }

  async function choose(ev, c) {
    const r = run;
    choicesBox.textContent = '';
    const snapshot = { index: state.index, danger: state.danger, flags: Object.assign({}, state.flags), damage: JSON.parse(JSON.stringify(state.damage)), revealed: state.revealed, violations: state.violations };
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
    if (r !== run) return;

    if (c.end === 'over' || state.danger >= data.dangerMax) return incident(snapshot);
    if (c.end === 'clear' || c.end === 'secret' || c.end === 'normal') return finish(c.end);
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

  function openEnding(kind, nodes, bgOverride) {
    endingBox.textContent = '';
    endingBox.className = 'shift-ending shift-ending--' + kind;
    const bgImg = bgOverride || (kind === 'bad' ? data.badBg : data.bg);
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
    stopRun();
    if (window.GameAudio) GameAudio.stop();
    paintArchive();
    show('archive');
    window.scrollTo(0, 0);
  }

  async function finish(kind) {
    const r = run;
    const ending = data.endings[kind];
    await sayAll(ending.lines);
    if (r !== run) return;
    unlock(kind);
    if (window.GameAudio) { GameAudio.setTension(0); GameAudio.stop(4); }
    await sleep(700);
    if (r !== run) return;

    const badge = el('p', 'shift-badge shift-badge--good', ending.label);
    const title = el('h2', 'shift-ending__title', ending.title);
    const logBox = el('div', 'shift-log-card');
    const logHead = el('div', 'shift-log-card__head');
    logHead.append(el('span', '', '근무 기록 · 퇴근 완료'), el('span', '', 'REC ● ' + state.time));
    logBox.append(logHead, el('p', 'shift-log-card__text', ending.desc));
    if (kind === 'normal' && state.wrongWhy) logBox.append(el('p', 'shift-log-card__note', '추리가 틀렸어요. ' + state.wrongWhy));
    if (ending.message) logBox.append(el('p', 'shift-log-card__note', ending.message));
    const stats = el('dl', 'shift-stats');
    [
      ['근무 시간', startTime() + ' → ' + state.time],
      ['어긴 수칙', state.violations ? state.violations + '번' : '없음'],
      ['모은 엔딩', unlockedCount() + ' / ' + endingList().length]
    ].forEach(([k, v]) => {
      const d = el('div', 'shift-stats__item');
      d.append(el('dt', '', k), el('dd', '', v));
      stats.append(d);
    });
    const buttons = [['처음부터 다시', start, true], ['엔딩 도감 보기', leaveToArchive, false]];
    // 다음 장이 있으면 그쪽을 큰 버튼으로 (1장 퇴근 → 2장 심야버스)
    if (data.nextGame && GAMES[data.nextGame]) {
      buttons[0][2] = false;
      buttons.unshift([data.nextLabel || '다음 이야기', () => { stopRun(); if (window.GameAudio) GameAudio.stop(); location.href = gameUrl(data.nextGame); }, true]);
    }
    openEnding('good', [badge, title, logBox, stats, actionButtons(buttons)]);
    if (RECORD) recordOutro(r);
  }

  async function incident(snapshot) {
    const r = run;
    const over = data.endings.over;
    choicesBox.textContent = '';
    await sayAll(over.last);
    if (r !== run) return;
    // 마지막으로 어긴 수칙의 배드 엔딩 (엔딩마다 점프스케어 사진·배경을 따로 정할 수 있음)
    const bad = data.endings.bad.find((b) => b.rule === state.lastRule);
    if (window.GameAudio) GameAudio.stop(0.15);   // 점프스케어 직전에 배경 소리를 뚝 끊음
    await sleep(300);
    if (jumpscareOn && window.HorrorFX && HorrorFX.isFxOn()) {
      const holder = document.createElement('div');
      holder.dataset.fxImg = (bad && bad.jumpImage) || data.jumpImage || 'random';
      HorrorFX.play('jump', holder);
      await sleep(1000);
    } else {
      stage.classList.add('is-dark');
      await sleep(1200);
      stage.classList.remove('is-dark');
    }
    if (r !== run) return;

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
    openEnding('bad', nodes, bad && bad.bg);
    if (RECORD) recordOutro(r);
  }

  function continueFrom(snapshot) {
    stopRun();
    state.index = snapshot.index;
    state.danger = Math.min(snapshot.danger, data.continueDanger);
    state.flags = snapshot.flags;
    state.damage = snapshot.damage;
    state.revealed = snapshot.revealed;
    state.violations = snapshot.violations;
    state.usedContinue = true;
    endingBox.hidden = true;
    endingBox.textContent = '';
    stage.classList.remove('is-over');
    if (window.GameAudio) GameAudio.start(data.audio || 'store');
    paintPaper();
    log.textContent = '';
    log.append(el('p', 'shift-line shift-line--system', data.continueText || '형광등이 다시 켜졌어요.'));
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

  function paintChapters() {
    const nav = $('#shift-chapters');
    if (!nav) return;
    nav.textContent = '';
    CHAPTERS.forEach(([key, name]) => {
      const a = el('a', 'shift-chapter', name);
      a.href = gameUrl(key, true);
      if (key === gameKey) a.setAttribute('aria-current', 'page');
      nav.append(a);
    });
  }

  function paintArchive() {
    paintChapters();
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
        thumb.style.backgroundImage = asset(x.bg || (x.kind === 'bad' ? data.badBg : data.bg));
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
      if (open) foot.textContent = x.kind === 'bad' ? '어긴 수칙 ' + x.rule + '번' : (x.secret ? '숨은 결말' : x.normal ? '근무는 마쳤어요' : '끝까지 버텼어요');
      else foot.textContent = '힌트: ' + x.hint;
      body.append(foot);
      card.append(body);
      grid.append(card);
    });
    if (!grid.children.length) grid.append(el('p', 'muted', '여기에 들어갈 엔딩이 아직 없어요.'));
  }

  // 장마다 다른 시작 화면 글 (대본 파일의 card 칸). 1장은 HTML에 적힌 글을 그대로 씀
  function paintIntroCard() {
    const c = data.card;
    if (!c) return;
    if (c.tag) $('.shift-intro .game-intro__tag').textContent = c.tag;
    if (c.title) { $('#shift-title').textContent = c.title; document.title = c.title + ' · 심야 archive'; }
    if (c.desc) $('.shift-intro .game-intro__desc').textContent = c.desc;
    if (c.start) { $('#shift-start').textContent = c.start; $('#shift-archive-play').textContent = c.start; }
    const src = $('.shift-intro .game-intro__note');
    if (src) { if (c.source) src.textContent = c.source; else src.remove(); }
    $('#shift-archive .game-intro__tag').textContent = data.chapter || '';
    stage.setAttribute('aria-label', c.stageLabel || data.place);
    paper.setAttribute('aria-label', data.paper.title);
  }

  function paintIntroArchiveButton() {
    $('#shift-open-archive').textContent = `엔딩 도감 (${unlockedCount()} / ${endingList().length})`;
  }

  /* ---------- 녹화 모드 ---------- */
  // 큰 글자 한 장 (시작 제목 / 끝 안내). 글은 모두 textContent 로 넣음
  function recordCard(kind, tag, lines, sub) {
    const card = el('div', 'shift-rec-card shift-rec-card--' + kind);
    if (tag) card.append(el('p', 'shift-rec-card__tag', tag));
    const big = el('p', 'shift-rec-card__big');
    lines.forEach((t, i) => { if (i) big.append(el('br')); big.append(t); });
    card.append(big);
    (Array.isArray(sub) ? sub : [sub]).filter(Boolean).forEach((s, i) => card.append(el('p', i ? 'shift-rec-card__site' : 'shift-rec-card__sub', s)));
    document.body.append(card);
    return card;
  }
  async function recordHook() {
    const hook = String(data.recordHook || (data.card && data.card.title) || data.title);
    const card = recordCard('hook', data.chapter || '', hook.split('\n'), '수칙을 지켜라 · 심야 archive');
    await sleep(2800);
    card.classList.add('is-out');
    await sleep(500);
    card.remove();
  }
  async function recordOutro(r) {
    await sleep(2600);
    if (r !== run) return;
    const card = recordCard('outro', '', ['당신이라면', '뭘 골랐을까요?'], ['직접 해 보기 · 심야 archive', location.host + ' · 로그인 없이 바로']);
    card.append(el('p', 'shift-rec-card__hint', '(녹화를 멈추고 화면을 누르면 닫혀요)'));
    card.addEventListener('click', () => card.remove());
  }
  function setupRecordMode() {
    document.body.classList.add('shift-record');
    $('#shift-warn-msg').textContent = '녹화 모드예요. 화면 녹화를 먼저 켜고 시작 버튼을 누르세요. 제목 화면 → 플레이 → 마지막 "직접 해 보기" 화면이 나오면 녹화를 멈추면 돼요. 앞부분은 잘라 내세요.';
    // 컴퓨터: 휴대폰 비율 창을 따로 띄워서 그 창만 녹화 (좁은 창에서는 게임이 휴대폰 모양으로 보임)
    if (window.innerWidth > 720) {
      const pop = el('button', 'btn btn--ghost', '세로 녹화 창 열기 (컴퓨터용)');
      pop.type = 'button';
      pop.addEventListener('click', () => {
        const h = Math.min(860, screen.availHeight - 60);
        window.open(location.href, 'simya-record', 'width=' + Math.round(h * 9 / 16) + ',height=' + h);
      });
      $('.shift-intro .game-intro__actions').append(pop);
    }
  }
  const begin = () => {
    if (!RECORD) { start(); return; }
    if (window.GameAudio && GameAudio.isMuted()) GameAudio.setMuted(false);   // 녹화에는 소리가 있어야 하니까
    recordHook().then(start);
  };

  /* ---------- 시작 ---------- */
  log.addEventListener('click', () => { if (skipTyping) skipTyping(false); });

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
    begin();
  }
  $('#shift-start').addEventListener('click', beginWithFx);
  $('#shift-archive-play').addEventListener('click', beginWithFx);
  $('#shift-start-calm').addEventListener('click', () => {
    jumpscareOn = false;
    if (window.GameAudio) GameAudio.unlock();   // 점프스케어 없이 해도 배경 소리는 남김
    begin();
  });
  $('#shift-quit').addEventListener('click', () => {
    stopRun();
    if (window.GameAudio) GameAudio.stop();
    paintIntroArchiveButton();
    show('warn');
  });
  $('#shift-open-archive').addEventListener('click', () => { paintArchive(); show('archive'); });
  $('#shift-archive-back').addEventListener('click', () => { paintIntroArchiveButton(); show('warn'); window.scrollTo(0, 0); });

  if (window.GameAudio) GameAudio.bindToggle($('#shift-sound'));

  fetch('/games/' + GAMES[gameKey] + '.json')
    .then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
    .then((json) => {
      data = json;
      // 이 장에서 쓰는 점프스케어 사진을 미리 준비 (터지는 순간 멈추지 않게)
      if (window.HorrorFX) {
        HorrorFX.loadAssets().then(() => {
          if (!HorrorFX.preloadJump) return;
          const ids = new Set([data.jumpImage].concat((data.endings.bad || []).map((b) => b.jumpImage)).filter(Boolean));
          ids.forEach((id) => HorrorFX.preloadJump(id));
        });
      }
      // 배경 그림은 대본 파일에 적힌 주소를 CSS 변수로 넘겨 줌
      document.documentElement.style.setProperty('--shift-bg', asset(data.bg));
      $('#shift-place').textContent = data.chapter || data.place;
      paintIntroCard();
      if (RECORD) setupRecordMode();
      paintIntroArchiveButton();
      ['#shift-start', '#shift-start-calm', '#shift-open-archive'].forEach((s) => { $(s).disabled = false; });
      // 사이트 메뉴 「내 도감」(shift.html?view=archive)으로 들어오면 엔딩 도감을 바로 보여 줌
      if (new URLSearchParams(location.search).get('view') === 'archive') { paintArchive(); show('archive'); }
    })
    .catch(() => { $('#shift-warn-msg').textContent = '게임을 불러오지 못했어요. 새로고침해 주세요.'; });
})();
