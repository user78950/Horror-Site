/* =========================================================
   심야 archive — 공유 카드 이미지 만들기 (share-card.js)
   글 화면(post.html)에서 인스타·틱톡에 올릴 이미지를 브라우저가 직접 그려요.
   - 대표 카드 1장: 제목 + 한 문장
   - 수칙 카드뉴스: "1. …" 처럼 번호로 시작하는 문단을 한 장에 하나씩 (나폴리탄 괴담용)
   이미지는 이 브라우저 안에서만 만들어지고 서버로 보내지 않아요.
   점프스케어 사진은 쓰지 않아요 (미리 보이면 놀라는 효과가 사라지니까요).
   ========================================================= */

(function () {
  'use strict';

  const openBtn = document.getElementById('card-open');
  if (!openBtn) return;

  const SIZES = { story: [1080, 1920], square: [1080, 1080] };
  const BG_PHOTO = '/images/home-hero.jpg';
  const RED = '#ff2a4b';
  const FONT = '"Noto Sans KR", sans-serif';

  let post = null;
  let parsed = null;          // { lead, rules: [{ n, text }] }
  let dialog = null;
  let urls = [];              // 만든 이미지 주소 (다시 만들 때 정리)

  const el = (tag, className, text) => {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  };

  /* ---------- 글에서 글자만 뽑기 ---------- */
  // 서버가 정리한 본문 HTML을 화면에 넣지 않고 읽기만 함 (스크립트가 실행되지 않음)
  function parse(p) {
    const doc = new DOMParser().parseFromString('<div>' + (p.content || '') + '</div>', 'text/html');
    const texts = Array.from(doc.querySelectorAll('p'))
      .map((node) => node.textContent.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const rules = [];
    texts.forEach((t) => {
      const m = t.match(/^(\d{1,2})\.\s+(.+)$/);
      if (m) rules.push({ n: Number(m[1]), text: m[2] });
    });
    // 대표 문장: 번호 문단이 아닌 첫 문단 중 너무 짧지 않은 것
    const lead = texts.find((t) => !/^\d{1,2}\.\s/.test(t) && t.length >= 15) || p.excerpt || '';
    return { lead: shorten(lead, 90), rules };
  }

  function shorten(text, max) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const end = cut.lastIndexOf('. ');   // 문장이 끝나는 곳에서 자르면 자연스러움
    return (end > max * 0.5 ? cut.slice(0, end + 1) : cut.trimEnd() + '…');
  }

  /* ---------- 그리기 도우미 ---------- */
  async function fontsReady() {
    try {
      await Promise.all([
        document.fonts.load(`900 80px ${FONT}`),
        document.fonts.load(`700 40px ${FONT}`),
        document.fonts.load(`500 40px ${FONT}`)
      ]);
    } catch (e) { /* 글꼴을 못 불러오면 기본 글꼴로 그림 */ }
  }

  let photo = null;
  function loadPhoto() {
    if (photo) return photo;
    photo = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = BG_PHOTO;
    });
    return photo;
  }

  // 글자를 maxWidth 안에서 줄바꿈 (띄어쓰기 기준, 너무 긴 낱말은 글자 단위로 자름)
  function wrap(ctx, text, maxWidth, maxLines) {
    const words = String(text).split(' ');
    const lines = [];
    let line = '';
    const push = (s) => { lines.push(s); };
    words.forEach((word) => {
      const tryLine = line ? line + ' ' + word : word;
      if (ctx.measureText(tryLine).width <= maxWidth) { line = tryLine; return; }
      if (line) push(line);
      if (ctx.measureText(word).width <= maxWidth) { line = word; return; }
      let part = '';
      Array.from(word).forEach((ch) => {
        if (ctx.measureText(part + ch).width > maxWidth) { push(part); part = ch; } else part += ch;
      });
      line = part;
    });
    if (line) push(line);
    if (lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      let last = kept[maxLines - 1];
      while (last && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
      kept[maxLines - 1] = last + '…';
      return kept;
    }
    return lines;
  }

  // 사이트 로고 (빨간 원과 별), header 의 SVG와 같은 모양
  function drawLogo(ctx, x, y, size) {
    const s = size / 30;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(15, 15, 13, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(15, 3); ctx.lineTo(22, 25); ctx.lineTo(4, 11); ctx.lineTo(26, 11); ctx.lineTo(8, 25); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = RED;
    ctx.beginPath(); ctx.arc(15, 15, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  async function background(ctx, W, H, usePhoto) {
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(0, 0, W, H);
    const img = usePhoto ? await loadPhoto() : null;
    if (img) {
      // 사진 아래쪽 14%(녹화 화면의 REC·시각 글자)는 빼고, 나머지로 꽉 채운 뒤 어둡게 덮음
      const sh = img.height * 0.86;
      const scale = Math.max(W / img.width, H / sh);
      const w = img.width * scale, h = sh * scale;
      ctx.drawImage(img, 0, 0, img.width, sh, (W - w) / 2, (H - h) / 2, w, h);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(10,10,12,0.72)');
      g.addColorStop(0.45, 'rgba(10,10,12,0.55)');
      g.addColorStop(1, 'rgba(10,10,12,0.95)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else {
      const g = ctx.createRadialGradient(W * 0.15, H * 0.1, 0, W * 0.15, H * 0.1, Math.max(W, H) * 0.8);
      g.addColorStop(0, 'rgba(255,42,75,0.22)');
      g.addColorStop(1, 'rgba(10,10,12,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function brand(ctx, pad, y) {
    drawLogo(ctx, pad, y - 34, 46);
    ctx.fillStyle = '#f4f4f6';
    ctx.font = `700 36px ${FONT}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('심야 archive', pad + 62, y);
  }

  function footer(ctx, W, H, pad, line1) {
    ctx.fillStyle = RED;
    ctx.font = `700 38px ${FONT}`;
    ctx.fillText(line1, pad, H - pad - 52);
    ctx.fillStyle = '#9a9aa6';
    ctx.font = `500 30px ${FONT}`;
    ctx.fillText(location.host, pad, H - pad);
  }

  function newCanvas(size) {
    const [W, H] = SIZES[size];
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return { c, ctx: c.getContext('2d'), W, H };
  }

  /* ---------- 카드 종류 ---------- */
  // 제목 앞의 [나폴리탄] 같은 머리표는 카드에서 뺌 (태그로 따로 보여 주니까)
  const cardTitle = () => String(post.title).replace(/^\[[^\]]{1,12}\]\s*/, '');

  // 카드마다 위아래 여백: 위 = 로고 아래, 아래 = 하단 문구 위
  const frame = (size, H) => (size === 'story'
    ? { pad: 96, brandY: 150, top: 230, bottom: H - 300, bias: 0.42 }
    : { pad: 80, brandY: 120, top: 170, bottom: H - 200, bias: 0.5 });

  // 여러 덩어리(작은 표, 제목, 문장)를 재서 화면 가운데쯤에 세로로 배치
  // parts: [{ font, color, size, lh, text, maxLines, gap }]
  function drawBlock(ctx, parts, x, maxW, top, bottom, bias) {
    const laid = parts.filter((p) => p.text).map((p) => {
      ctx.font = p.font;
      return Object.assign({}, p, { lines: wrap(ctx, p.text, maxW, p.maxLines) });
    });
    const height = laid.reduce((h, p, i) => h + (i ? p.gap : 0) + p.lines.length * p.lh, 0);
    let y = top + Math.max(0, (bottom - top - height) * bias);
    laid.forEach((p, i) => {
      if (i) y += p.gap;
      ctx.font = p.font;
      ctx.fillStyle = p.color;
      // 줄 상자 안에서 글자가 가운데쯤 오도록 기준선을 잡음
      p.lines.forEach((line, k) => ctx.fillText(line, x, y + k * p.lh + (p.lh + p.size * 0.7) / 2));
      y += p.lines.length * p.lh;
    });
  }

  // 대표 카드: 제목 + 한 문장
  async function mainCard(size, usePhoto, sentence, label, plain) {
    const { c, ctx, W, H } = newCanvas(size);
    const story = size === 'story';
    const f = frame(size, H);
    await background(ctx, W, H, usePhoto);
    brand(ctx, f.pad, f.brandY);
    const t = story ? 84 : 66, q = story ? 44 : 36;
    drawBlock(ctx, [
      { font: `700 34px ${FONT}`, color: RED, size: 34, lh: 56, text: label, maxLines: 1, gap: 0 },
      { font: `900 ${t}px ${FONT}`, color: '#ffffff', size: t, lh: t * 1.28, text: cardTitle(), maxLines: story ? 4 : 3, gap: story ? 20 : 14 },
      { font: `500 ${q}px ${FONT}`, color: '#d4d4dc', size: q, lh: q * 1.6, text: sentence ? (plain ? sentence : '“' + sentence + '”') : '', maxLines: story ? 6 : 3, gap: story ? 64 : 40 }
    ], f.pad, W - f.pad * 2, f.top, f.bottom, f.bias);
    footer(ctx, W, H, f.pad, '원작 전체는 심야 archive에서');
    return c;
  }

  // 수칙 카드 한 장
  async function ruleCard(size, usePhoto, rule, index, total) {
    const { c, ctx, W, H } = newCanvas(size);
    const story = size === 'story';
    const f = frame(size, H);
    await background(ctx, W, H, usePhoto);
    brand(ctx, f.pad, f.brandY);
    ctx.fillStyle = '#9a9aa6';
    ctx.font = `500 30px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${index} / ${total}`, W - f.pad, f.brandY);
    ctx.textAlign = 'left';

    const n = story ? 72 : 60, r = story ? 58 : 44;
    drawBlock(ctx, [
      { font: `900 ${n}px ${FONT}`, color: RED, size: n, lh: n * 1.3, text: `수칙 ${rule.n}`, maxLines: 1, gap: 0 },
      { font: `700 ${r}px ${FONT}`, color: '#ffffff', size: r, lh: r * 1.5, text: rule.text, maxLines: story ? 10 : 7, gap: story ? 36 : 24 }
    ], f.pad, W - f.pad * 2, f.top, f.bottom, f.bias);

    ctx.fillStyle = '#9a9aa6';
    ctx.font = `500 30px ${FONT}`;
    ctx.fillText(shorten(cardTitle(), 34), f.pad, H - f.pad);
    return c;
  }

  // 마지막 장: 사이트로 데려오기
  async function endCard(size, usePhoto, heldBack) {
    const { c, ctx, W, H } = newCanvas(size);
    const story = size === 'story';
    const f = frame(size, H);
    await background(ctx, W, H, usePhoto);
    brand(ctx, f.pad, f.brandY);
    const h = story ? 76 : 60, t = story ? 42 : 34;
    drawBlock(ctx, [
      { font: `900 ${h}px ${FONT}`, color: '#ffffff', size: h, lh: h * 1.3, text: heldBack ? '마지막 수칙은 사이트에서 확인하세요' : '이 이야기의 전체는 사이트에서', maxLines: 3, gap: 0 },
      { font: `500 ${t}px ${FONT}`, color: '#d4d4dc', size: t, lh: t * 1.5, text: '「' + cardTitle() + '」', maxLines: 3, gap: 40 }
    ], f.pad, W - f.pad * 2, f.top, f.bottom, f.bias);
    footer(ctx, W, H, f.pad, '심야 archive에서 검색해 보세요');
    return c;
  }

  /* ---------- 창 (만들기 옵션 + 미리보기) ---------- */
  function radio(name, value, label, checked) {
    const row = el('label', 'card-option');
    const input = el('input');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    input.checked = !!checked;
    row.append(input, ' ' + label);
    return row;
  }

  function build() {
    dialog = el('dialog', 'report-dialog card-dialog');
    dialog.setAttribute('aria-labelledby', 'card-title');
    const form = el('form', 'report-form');
    form.method = 'dialog';

    const h = el('h2', 'panel__title', '카드 이미지 만들기');
    h.id = 'card-title';
    const intro = el('p', 'muted', '인스타·틱톡에 올릴 이미지를 만들어요. 이미지는 이 브라우저에서만 만들어지고 서버로 보내지 않아요.');
    intro.style.fontSize = '13px';

    const kind = el('fieldset', 'card-group');
    kind.append(el('legend', 'field-label', '종류'));
    kind.append(radio('card-kind', 'main', '대표 카드 1장 (제목 + 한 문장)', true));
    const rulesRow = radio('card-kind', 'rules', '수칙 카드뉴스', false);
    kind.append(rulesRow);

    const size = el('fieldset', 'card-group');
    size.append(el('legend', 'field-label', '크기'));
    size.append(radio('card-size', 'story', '세로 1080×1920 (릴스·스토리·틱톡)', true));
    size.append(radio('card-size', 'square', '정사각형 1080×1080 (인스타 게시물)', false));

    const bg = el('fieldset', 'card-group');
    bg.append(el('legend', 'field-label', '배경'));
    bg.append(radio('card-bg', 'dark', '어두운 바탕', true));
    bg.append(radio('card-bg', 'photo', '심야 사진 (첫 화면 엘리베이터 사진)', false));

    const sentenceLabel = el('label', 'field-label card-sentence', '카드에 넣을 문장 (고쳐 쓸 수 있어요, 90자까지)');
    const sentence = el('textarea', 'text-input');
    sentence.rows = 3;
    sentence.maxLength = 90;
    sentenceLabel.append(sentence);

    const holdRow = el('label', 'card-option card-hold');
    const hold = el('input');
    hold.type = 'checkbox';
    hold.checked = true;
    holdRow.append(hold, ' 마지막 수칙은 빼고 "사이트에서 확인하세요"로 끝내기');

    const msg = el('p', 'auth-msg');
    msg.setAttribute('role', 'status');

    const actions = el('div', 'report-actions');
    const close = el('button', 'btn btn--ghost', '닫기');
    close.type = 'button';
    close.addEventListener('click', () => dialog.close());
    const make = el('button', 'btn btn--primary', '만들기');
    make.type = 'submit';
    actions.append(close, make);

    const previews = el('div', 'card-previews');
    previews.setAttribute('aria-live', 'polite');

    form.append(h, intro, kind, size, bg, sentenceLabel, holdRow, msg, actions, previews);
    dialog.append(form);
    document.body.append(dialog);

    const value = (name) => (form.querySelector(`input[name="${name}"]:checked`) || {}).value;
    const sync = () => {
      const rules = value('card-kind') === 'rules';
      sentenceLabel.hidden = rules;
      holdRow.hidden = !rules;
    };
    form.addEventListener('change', sync);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      make.disabled = true;
      msg.textContent = '만드는 중…';
      msg.classList.remove('auth-msg--ok');
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls = [];
      previews.textContent = '';
      try {
        await fontsReady();
        const sz = value('card-size');
        const usePhoto = value('card-bg') === 'photo';
        const canvases = [];
        if (value('card-kind') === 'rules' && parsed.rules.length >= 2) {
          const list = hold.checked ? parsed.rules.slice(0, -1) : parsed.rules;
          const total = list.length + 2;
          canvases.push(await mainCard(sz, usePhoto, `수칙 ${parsed.rules.length}개 · 옆으로 넘겨 보세요 →`, (post.tags || []).at(0) || '', true));
          for (let i = 0; i < list.length; i += 1) canvases.push(await ruleCard(sz, usePhoto, list.at(i), i + 2, total));
          canvases.push(await endCard(sz, usePhoto, hold.checked));
        } else {
          const tag = (post.tags || []).at(0) || '';
          canvases.push(await mainCard(sz, usePhoto, sentence.value.trim(), tag));
        }
        for (let i = 0; i < canvases.length; i += 1) {
          const blob = await new Promise((resolve) => canvases.at(i).toBlob(resolve, 'image/png'));
          const url = URL.createObjectURL(blob);
          urls.push(url);
          const fig = el('figure', 'card-preview');
          const img = el('img');
          img.src = url;
          img.alt = `카드 이미지 ${i + 1}장`;
          const a = el('a', 'btn btn--ghost btn--sm', `${i + 1}장 저장`);
          a.href = url;
          a.download = `simya-${post.id}-${i + 1}.png`;
          fig.append(img, a);
          previews.append(fig);
        }
        if (canvases.length > 1) {
          const all = el('button', 'btn btn--primary btn--sm', `${canvases.length}장 모두 저장`);
          all.type = 'button';
          all.addEventListener('click', () => {
            // 브라우저가 "여러 파일 내려받기 허용"을 물어볼 수 있어요
            Array.from(previews.querySelectorAll('a[download]')).forEach((a, i) => setTimeout(() => a.click(), i * 400));
          });
          previews.prepend(all);
        }
        msg.textContent = `${canvases.length}장을 만들었어요. 저장한 이미지를 인스타·틱톡에 올려 보세요.`;
        msg.classList.add('auth-msg--ok');
      } catch (err) {
        msg.textContent = '이미지를 만들지 못했어요. 새로고침한 뒤 다시 시도해 주세요.';
        msg.classList.remove('auth-msg--ok');
      }
      make.disabled = false;
    });

    dialog._fill = () => {
      sentence.value = parsed.lead;
      const n = parsed.rules.length;
      rulesRow.hidden = n < 2;
      rulesRow.lastChild.textContent = ` 수칙 카드뉴스 (수칙 ${n}개를 한 장에 하나씩)`;
      if (n < 2) form.querySelector('input[value="main"]').checked = true;
      sync();
    };
  }

  document.addEventListener('post:loaded', (e) => {
    post = e.detail;
    parsed = parse(post);
    openBtn.hidden = false;
  });

  openBtn.addEventListener('click', () => {
    if (!post) return;
    if (!dialog) build();
    dialog._fill();
    dialog.showModal();
  });
})();
