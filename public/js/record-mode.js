/* =========================================================
   심야 archive — 녹화용 화면 (record-mode.js)
   글 주소 뒤에 ?record=1 을 붙이면 (예: /post/12?record=1)
   메뉴·버튼·댓글을 숨기고 세로 화면에 본문만 크게 보여 주면서
   한 문단씩 자동으로 내려가요. 연출은 평소처럼 문단이 화면에 들어올 때 재생돼요
   (연출 엔진 effects.js 는 그대로라 깜빡임 제한도 그대로 지켜져요).
   화면 녹화(휴대폰 기본 녹화, 윈도우 Win+G 등)로 찍으면 바로 숏폼이 돼요.
   ========================================================= */

(function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  const article = document.getElementById('article');
  if (!article) return;

  const el = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  /* ---------- 평소 글 화면: "녹화용 화면" 링크만 준비 ---------- */
  if (params.get('record') !== '1') {
    const link = document.getElementById('record-open');
    if (link) {
      document.addEventListener('post:loaded', () => {
        link.href = location.pathname + '?record=1';
        link.hidden = false;
      });
    }
    return;
  }

  /* ---------- 녹화 모드 ---------- */
  document.body.classList.add('record-mode', 'record-waiting');
  // 사이트 전체에 켜 둔 "부드러운 스크롤"을 끔 (녹화 모드는 스크롤을 직접 조금씩 움직이므로)
  document.documentElement.style.scrollBehavior = 'auto';

  const SPEED = { slow: 1.35, normal: 1, fast: 0.75 };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let post = null;
  let speed = 1;

  // 시작 화면 (녹화 프로그램을 켠 뒤 누르는 화면)
  const cover = el('div', 'record-overlay');
  const panel = el('div', 'record-panel');
  const heading = el('p', 'record-panel__title', '녹화용 화면');
  const name = el('p', 'record-panel__post', '글을 불러오는 중…');
  const steps = el('ol', 'record-panel__steps');
  [
    '휴대폰 화면 녹화(또는 윈도우 Win + G)를 먼저 켜 주세요. 소리도 함께 녹음되게 설정해요.',
    '아래 "시작"을 누르면 제목 화면 뒤에 본문이 한 문단씩 자동으로 넘어가요.',
    '마지막 "원작 전체는 심야 archive에서" 화면이 나오면 녹화를 멈춰요. 시작 버튼을 누른 앞부분은 잘라 내세요.'
  ].forEach((t) => steps.append(el('li', '', t)));

  const speedRow = el('div', 'record-panel__speed');
  speedRow.append(el('span', '', '넘기는 속도'));
  [['slow', '느리게'], ['normal', '보통'], ['fast', '빠르게']].forEach(([value, label]) => {
    const lab = el('label', '');
    const input = el('input');
    input.type = 'radio';
    input.name = 'record-speed';
    input.value = value;
    input.checked = value === 'normal';
    lab.append(input, ' ' + label);
    speedRow.append(lab);
  });

  const start = el('button', 'btn btn--primary btn--lg', '시작');
  start.type = 'button';
  start.disabled = true;
  const exit = el('a', 'record-panel__exit', '녹화 모드 나가기');
  exit.href = location.pathname;
  panel.append(heading, name, steps, speedRow, start, exit);
  cover.append(panel);
  document.body.append(cover);

  document.addEventListener('post:loaded', (e) => {
    post = e.detail;
    name.textContent = post.title;
    start.disabled = false;
  });

  // 제목 화면·끝 화면 (영상의 처음과 끝)
  function card(kind) {
    const box = el('div', 'record-card record-card--' + kind);
    const brand = el('p', 'record-card__brand', '심야 archive');
    if (kind === 'intro') {
      box.append(brand, el('p', 'record-card__title', post.title));
      const tag = (post.tags || []).at(0);
      if (tag) box.append(el('p', 'record-card__tag', tag));
    } else {
      box.append(
        el('p', 'record-card__title', '원작 전체는 심야 archive에서'),
        el('p', 'record-card__sub', '「' + post.title + '」'),
        el('p', 'record-card__host', location.host)
      );
    }
    return box;
  }

  // 부드럽게 스크롤 (녹화 영상에서 일정한 속도로 보이게 직접 움직임)
  function scrollToY(target, ms) {
    const from = window.scrollY;
    const dist = target - from;
    if (Math.abs(dist) < 2) return Promise.resolve();
    const t0 = performance.now();
    return new Promise((resolve) => {
      const step = (now) => {
        const p = Math.min(1, (now - t0) / ms);
        const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        window.scrollTo(0, from + dist * ease);
        if (p < 1) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  // 문단마다 머무는 시간: 글자 수 + 연출 종류에 따라
  function dwell(block) {
    const len = block.textContent.replace(/\s+/g, '').length;
    const fxEl = block.matches('[data-fx]') ? block : block.querySelector('[data-fx]');
    const fx = fxEl ? fxEl.dataset.fx : '';
    if (block.matches('figure') || block.querySelector('figure')) return 3800;
    let ms = 1200 + Math.min(len * 60, 7000);
    if (fx === 'type') ms += len * 65;              // 한 글자씩 써지는 시간
    if (fx === 'whisper') ms += len * 120;          // 목소리가 읽는 시간
    if (['jump', 'blackout', 'flash', 'scream'].includes(fx)) ms += 1500;
    if (fx === 'vanish') ms += 1200;
    return ms;
  }

  async function run() {
    const blocks = Array.from(article.children).filter((b) => b.offsetHeight > 0);
    for (const block of blocks) {
      const r = block.getBoundingClientRect();
      // 문단 가운데가 화면 45% 높이에 오도록
      const target = window.scrollY + r.top + r.height / 2 - window.innerHeight * 0.45;
      await scrollToY(Math.max(0, target), 900 * speed);
      // 흐리게 가린 증거 사진은 화면에 오면 자동으로 보이게
      const reveal = block.querySelector('.evidence-photo__reveal');
      if (reveal) setTimeout(() => reveal.click(), 900);
      await sleep(dwell(block) * speed);
    }
    await sleep(800);
    const end = card('end');
    document.body.append(end);
    requestAnimationFrame(() => end.classList.add('is-in'));
  }

  start.addEventListener('click', async () => {
    if (!post) return;
    const picked = document.querySelector('input[name="record-speed"]:checked');
    speed = SPEED[picked ? picked.value : 'normal'] || 1;
    // 이 클릭이 소리 허용 역할 (브라우저는 사용자가 누른 뒤에만 소리를 냄)
    if (window.HorrorFX) {
      HorrorFX.enableSound();
      // 이 브라우저에서 "연출 꺼짐"으로 해 뒀다면 녹화 때는 켬 (평소 화면의 켜기/끄기 버튼과 같은 동작)
      const toggle = document.getElementById('fx-toggle');
      if (!HorrorFX.isFxOn() && toggle) toggle.click();
    }
    cover.remove();
    const intro = card('intro');
    document.body.append(intro);
    requestAnimationFrame(() => intro.classList.add('is-in'));
    await sleep(2800 * speed);
    intro.classList.remove('is-in');
    await sleep(600);
    intro.remove();
    window.scrollTo(0, 0);
    document.body.classList.remove('record-waiting');
    await sleep(400);
    run();
  });

  // Esc 를 누르면 평소 글 화면으로
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') location.href = location.pathname; });
})();
