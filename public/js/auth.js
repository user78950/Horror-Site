/* =========================================================
   심야 archive — 로그인 상태 (auth.js)
   - 모든 페이지: 헤더에 "로그인 / 회원가입" 또는 "내 닉네임 / 로그아웃" 표시
   - 다른 스크립트(posts.js)는 HorrorAuth.ready 로 로그인한 사람을 받아 씀
   ========================================================= */

(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const params = new URLSearchParams(location.search);

  async function call(method, url, body) {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'same-origin'
      });
    } catch (e) {
      throw new Error('서버에 연결하지 못했어요. 터미널에서 npm start로 서버가 켜져 있는지 확인해 주세요.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '문제가 생겼어요. 잠시 후 다시 시도해 주세요.');
    return data;
  }

  // 로그인 후 돌아갈 곳: 우리 사이트의 페이지 이름 또는 글 주소(post/12)만 허용 (다른 사이트로 빼돌리기 방지)
  function safeNext(raw) {
    const v = String(raw || '');
    return /^(?:[a-z0-9_-]+\.html(\?[a-z0-9_=&%-]*)?|post\/\d+)$/i.test(v) ? v : 'index.html';
  }
  const here = () => (location.pathname.replace(/^\/+/, '') || 'index.html') + location.search;
  const loginUrl = () => 'login.html?next=' + encodeURIComponent(here());

  // 지금 로그인한 사람 (없으면 null). 페이지가 열릴 때 한 번 물어봄
  const ready = call('GET', '/api/auth/me').then((d) => d.user).catch(() => null);

  async function logout() {
    await call('POST', '/api/auth/logout').catch(() => {});
    // Firebase 쪽 로그인도 끝냄 (Firebase 모듈이 있는 페이지라면 바로, 아니면 다음에 로그인 화면에서 정리됨)
    if (window.HorrorFirebase) await window.HorrorFirebase.signOut().catch(() => {});
    location.href = 'index.html';
  }

  window.HorrorAuth = { ready, logout, loginUrl };

  /* ---------- 사이트 공지 띠 (모든 페이지, 헤더 바로 아래) ----------
     - 공지를 끄려면 text를 '' 로 비우세요.
     - 새 공지를 올릴 때는 id도 바꾸세요. 예전 공지를 닫은 사람에게도 다시 보여요.
     - 닫으면 이 브라우저에 기억해서 다시 안 보여요. */
  const SITE_NOTICE = {
    id: 'beta-2026-12',
    text: '지금은 베타 기간이에요. "유료" 표시가 붙은 연출도 모두 무료로 쓸 수 있어요.'
  };
  (function showNotice() {
    const header = $('.site-header');
    if (!SITE_NOTICE.text || !header) return;
    const key = 'site-notice-closed';
    try { if (localStorage.getItem(key) === SITE_NOTICE.id) return; } catch (e) { /* 저장소를 못 쓰면 그냥 보여 줌 */ }

    const bar = document.createElement('div');
    bar.className = 'site-notice';
    bar.setAttribute('role', 'note');
    bar.setAttribute('aria-label', '사이트 공지');
    const inner = document.createElement('div');
    inner.className = 'container site-notice__inner';
    const chip = document.createElement('span');
    chip.className = 'chip chip--amber site-notice__chip';
    chip.textContent = 'BETA';
    const text = document.createElement('p');
    text.className = 'site-notice__text';
    text.textContent = SITE_NOTICE.text;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'site-notice__close';
    close.setAttribute('aria-label', '공지 닫기');
    close.textContent = '×';
    close.addEventListener('click', () => {
      try { localStorage.setItem(key, SITE_NOTICE.id); } catch (e) { /* 이번에만 닫힘 */ }
      bar.remove();
    });
    inner.append(chip, text, close);
    bar.append(inner);
    header.after(bar);
  })();

  /* ---------- 헤더 표시 ---------- */
  ready.then((user) => {
    document.querySelectorAll('[data-auth-slot]').forEach((slot) => {
      slot.textContent = '';
      if (user) {
        const avatar = document.createElement('span');
        avatar.className = 'avatar';
        avatar.setAttribute('aria-hidden', 'true');
        avatar.textContent = user.nickname.charAt(0);
        const name = document.createElement('a');
        name.href = 'profile.html';
        name.className = 'user__name';
        name.title = '내 프로필';
        name.textContent = user.nickname;
        slot.append(avatar, name);
        if (user.isAdmin) {
          const chip = document.createElement('a');
          chip.className = 'chip chip--amber';
          chip.href = 'admin.html';
          chip.textContent = '관리자 · 신고 관리';
          chip.style.textDecoration = 'none';
          slot.append(chip);
        }
        const out = document.createElement('button');
        out.type = 'button';
        out.className = 'btn btn--text btn--sm';
        out.textContent = '로그아웃';
        out.addEventListener('click', logout);
        slot.append(out);
      } else {
        const login = document.createElement('a');
        login.className = 'btn btn--ghost btn--sm';
        login.href = loginUrl();
        login.textContent = '로그인';
        const join = document.createElement('a');
        join.className = 'btn btn--text btn--sm';
        join.href = 'signup.html?next=' + encodeURIComponent(here());
        join.textContent = '회원가입';
        slot.append(login, join);
      }
    });
  });

  /* ---------- 내 계정 화면 ---------- */
  if ($('#account-view')) {
    ready.then((user) => {
      if (!user) { location.replace(loginUrl()); return; }
      $('#account-state').hidden = true;
      $('#account-view').hidden = false;
      $('#account-nickname').textContent = user.nickname;
      $('#account-verified').textContent = user.emailVerified ? '완료' : '아직 안 했어요 (글쓰기 화면에서 인증 메일을 다시 받을 수 있어요)';
    });
  }

  /* ---------- 내 계정 화면: 닉네임 바꾸기 (7일에 한 번) ---------- */
  const nickForm = $('#nickname-form');
  if (nickForm) {
    const input = $('#nickname-input');
    const submit = $('#nickname-submit');
    const msg = $('#nickname-msg');
    const say = (text, ok) => { msg.textContent = text || ''; msg.classList.toggle('auth-msg--ok', !!ok); };
    const whenText = (iso) => new Date(iso).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const lock = (nextAt) => {
      input.disabled = true;
      submit.disabled = true;
      say(whenText(nextAt) + '부터 다시 바꿀 수 있어요.');
    };

    ready.then((user) => {
      if (!user) return;
      call('GET', '/api/auth/me/nickname')
        .then((d) => { if (d.nextChangeAt) lock(d.nextChangeAt); })
        .catch(() => {});
    });

    nickForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nickname = input.value.trim();
      if (!nickname) { say('새 닉네임을 입력해 주세요.'); input.focus(); return; }
      if (!confirm('닉네임을 "' + nickname + '"(으)로 바꿀까요?\n바꾼 뒤 7일 동안은 다시 바꿀 수 없어요.')) return;
      submit.disabled = true;
      try {
        await call('PATCH', '/api/auth/me/nickname', { nickname });
        say('닉네임을 바꿨어요. 잠시 후 화면을 새로 불러올게요.', true);
        setTimeout(() => location.reload(), 1200);
      } catch (err) {
        say(err.message);
        submit.disabled = false;
      }
    });
  }

  // 로그인·회원가입 화면의 폼은 firebase-auth.js 가 처리합니다
})();
