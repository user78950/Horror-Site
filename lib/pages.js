// HTML 페이지를 서버가 보내면서 빈칸 채우기 (검색·공유 미리보기용)
//
//   {{ORIGIN}}       사이트 주소 (예: https://simya-archive.onrender.com)
//                    og:url, og:image 는 https 로 시작하는 전체 주소여야 카톡·SNS가 읽어요.
//   {{TITLE}} 등     글 보기(/post/:id)에서 글 제목·요약을 넣는 자리
//
// 사용자 글(제목·요약)은 반드시 escapeHtml 로 바꾼 뒤 넣습니다.

const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// 서버가 빈칸을 채워 보내는 고정 페이지 (이름은 영문 소문자만)
const PAGES = new Set(['index', 'movies', 'guidelines', 'privacy', 'profile', 'write', 'login', 'signup', 'account', 'admin', 'game', 'shift', 'archive']);

const SITE_NAME = '심야 archive';

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 사이트 주소: .env 의 SITE_URL 이 있으면 그것, 없으면 요청이 들어온 주소
function siteOrigin(req) {
  const fixed = String(process.env.SITE_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\/[^\s/]+$/i.test(fixed)) return fixed;
  return req.protocol + '://' + req.get('host');
}

// 공백·줄바꿈을 정리하고 max 자에서 자름
function shorten(text, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

// public/<file> 을 읽어 {{이름}} 자리를 values 로 바꿈. values 의 값은 이미 안전하게 바꾼 글자여야 함
function render(file, req, values = {}) {
  const html = fs.readFileSync(path.join(PUBLIC_DIR, file), 'utf8');
  const all = { ORIGIN: escapeHtml(siteOrigin(req)), ...values };
  // 한 번에 바꿈: 넣은 글 안에 "{{...}}"나 "$&"가 있어도 다시 해석되지 않음
  return html.replace(/\{\{([A-Z_]+)\}\}/g, (whole, key) => (Object.prototype.hasOwnProperty.call(all, key) ? String(all[key]) : whole));
}

module.exports = { PAGES, SITE_NAME, escapeHtml, siteOrigin, shorten, render };
