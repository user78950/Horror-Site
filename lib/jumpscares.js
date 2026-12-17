// 점프스케어 사진 목록 (public/jumpscares/jumpscares.json)
// 서버 API(/api/jumpscares)와 본문 정리(sanitize.js)가 같은 목록을 씁니다.
// 파일을 고치면 다음 요청 때 다시 읽으므로 서버를 다시 켤 필요가 없어요.

const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'public', 'jumpscares');
const LIST_FILE = path.join(DIR, 'jumpscares.json');

const ID_RE = /^[a-z0-9_-]{1,40}$/;
const FILE_RE = /^[A-Za-z0-9._-]+\.(jpe?g|png|webp)$/i;

let cache = { mtime: -1, items: [] };

// "50% 30%" 형식으로 정리. 틀리면 가운데
function cleanFocus(v) {
  const m = String(v || '').trim().match(/^(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%$/);
  if (!m) return '50% 50%';
  const clamp = (n) => Math.min(100, Math.max(0, Number(n)));
  return clamp(m[1]) + '% ' + clamp(m[2]) + '%';
}

// 폴더 안에 실제로 있는 사진 파일 이름만 허용 (다른 폴더를 가리키는 이름은 거절)
function cleanFile(name) {
  const f = String(name || '');
  if (!FILE_RE.test(f) || f.startsWith('.')) return null;
  return fs.existsSync(path.join(DIR, f)) ? f : null;
}

function load() {
  let mtime;
  try { mtime = fs.statSync(LIST_FILE).mtimeMs; } catch (err) { cache = { mtime: -1, items: [] }; return cache.items; }
  if (mtime === cache.mtime) return cache.items;

  let raw = [];
  try {
    raw = JSON.parse(fs.readFileSync(LIST_FILE, 'utf8')).jumpscares || [];
  } catch (err) {
    console.warn('[jumpscares] jumpscares.json 형식이 틀렸어요:', err.message);
  }
  const seen = new Set();
  const items = [];
  (Array.isArray(raw) ? raw : []).forEach((x, i) => {
    const where = `jumpscares.json ${i + 1}번째 항목`;
    if (!x || typeof x !== 'object') return;
    const id = String(x.id || '');
    if (!ID_RE.test(id) || id === 'random') { console.warn(`[jumpscares] ${where}: id는 영어 소문자·숫자·-·_ 만 쓸 수 있어요 (random 제외).`); return; }
    if (seen.has(id)) { console.warn(`[jumpscares] ${where}: id "${id}"가 겹쳐요.`); return; }
    const file = cleanFile(x.file);
    if (!file) { console.warn(`[jumpscares] ${where}: 가로용 사진 "${x.file}"을 폴더에서 찾지 못했어요.`); return; }
    const portrait = x.filePortrait ? cleanFile(x.filePortrait) : null;
    if (x.filePortrait && !portrait) console.warn(`[jumpscares] ${where}: 세로용 사진 "${x.filePortrait}"을 찾지 못해 가로용을 대신 써요.`);
    seen.add(id);
    items.push({
      id,
      name: String(x.name || id).slice(0, 40),
      desc: String(x.desc || '').slice(0, 120),
      file: 'jumpscares/' + encodeURIComponent(file),
      filePortrait: portrait ? 'jumpscares/' + encodeURIComponent(portrait) : null,
      focus: cleanFocus(x.focus),
      // cover = 화면을 꽉 채움(잘림), contain = 사진 전체가 보임(남는 곳은 검은색)
      fit: x.fit === 'contain' ? 'contain' : 'cover',
      // focus 지점을 중심으로 확대 (1 = 그대로, 최대 3배)
      zoom: Number.isFinite(Number(x.zoom)) ? Math.min(3, Math.max(1, Number(x.zoom))) : 1,
      tier: x.tier === 'free' ? 'free' : 'paid',
      // 게임 전용 사진: 게임에서만 쓰고 글쓰기 고르기 칸·무작위에는 안 나옴
      game: x.game === true,
      source: String(x.source || ''),
      license: String(x.license || '')
    });
  });
  cache = { mtime, items };
  return items;
}

const list = () => load();
const isValidId = (id) => load().some((x) => x.id === id);

module.exports = { list, isValidId };
