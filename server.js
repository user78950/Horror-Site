// 심야 archive — Express 서버
// 지금은 public 폴더의 화면을 그대로 보여 줍니다.
// 다음 단계에서 아래 "API" 자리에 SQLite와 연결된 라우트를 붙이면 됩니다.

const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// 로그인: 모든 요청에서 지금 로그인한 사람을 확인하고, API는 다른 사이트에서 온 쓰기 요청을 거절
const auth = require('./lib/auth');
app.set('trust proxy', 1);   // 배포 서버 앞단(프록시)을 거쳐도 접속자 IP를 바르게 읽도록
app.use(auth.loadUser);
app.use('/api', auth.sameOriginOnly);

// 사진 올리기는 큰 요청을 받으므로 일반 JSON 처리보다 먼저 연결 (routes/uploads.js)
app.use('/api/uploads', require('./routes/uploads'));

app.use(express.json({ limit: '1mb' }));
// 올린 사진: UPLOAD_DIR 에서 /uploads/... 주소로 제공 (배포에서는 영구 디스크)
app.use('/uploads', express.static(require('./lib/paths').UPLOAD_DIR, { maxAge: '7d', immutable: true }));

// ---------- HTML 페이지: 서버가 사이트 주소·글 제목을 채워서 보냄 (검색·공유 미리보기용, lib/pages.js) ----------
const pages = require('./lib/pages');
const db = require('./db/database');

// 예전 글 주소 post.html?id=12 → 새 주소 /post/12 (주소 끝의 #cm 같은 부분은 브라우저가 그대로 붙여 줌)
app.get('/post.html', (req, res) => {
  const id = String(req.query.id || '');
  res.redirect(301, /^\d+$/.test(id) ? '/post/' + id : '/');
});

// 글 보기: 제목·요약을 title, 메타 설명, 공유 미리보기에 넣어 보냄. 본문·연출은 지금처럼 posts.js 가 불러옴
const POST_FALLBACK_DESC = '회원이 직접 쓴 괴담을 읽어 보세요. 소리와 화면 연출이 들어간 이야기도 있어요. 다 읽었다면 소름을 누르고 댓글로 비슷한 경험을 남겨 주세요.';
app.get('/post/:id', (req, res) => {
  const id = /^\d+$/.test(req.params.id) ? Number(req.params.id) : null;
  const row = id && db.prepare('SELECT id, title, excerpt FROM posts WHERE id = ?').get(id);   // 조회수는 올리지 않음
  const e = pages.escapeHtml;
  const title = row ? row.title + ' · ' + pages.SITE_NAME : '글을 찾을 수 없어요 · ' + pages.SITE_NAME;
  const desc = (row && pages.shorten(row.excerpt, 110)) || POST_FALLBACK_DESC;
  const html = pages.render('post.html', req, {
    TITLE: e(title),
    OG_TITLE: e(row ? row.title : title),
    DESCRIPTION: e(desc),
    PATH: row ? '/post/' + row.id : '/',
    ROBOTS: row ? 'index, follow' : 'noindex'
  });
  res.status(row ? 200 : 404).type('html').send(html);
});

// robots.txt: 검색엔진에게 볼 곳·안 볼 곳과 sitemap 위치를 알려 줌
// (로그인·내 계정·글쓰기·관리자 화면과 API는 검색 결과에 나올 필요가 없어서 뺌)
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send([
    'User-agent: *',
    'Disallow: /api/',
    'Disallow: /admin.html',
    'Disallow: /account.html',
    'Disallow: /write.html',
    'Disallow: /login.html',
    'Disallow: /signup.html',
    '',
    'Sitemap: ' + pages.siteOrigin(req) + '/sitemap.xml',
    ''
  ].join('\n'));
});

// sitemap.xml: 검색엔진에게 알려 줄 페이지 목록. 글이 새로 올라오거나 고쳐지면 자동으로 반영됨
app.get('/sitemap.xml', (req, res) => {
  const origin = pages.escapeHtml(pages.siteOrigin(req));
  const url = (loc, lastmod) => '  <url><loc>' + origin + loc + '</loc>' + (lastmod ? '<lastmod>' + pages.escapeHtml(lastmod.slice(0, 10)) + '</lastmod>' : '') + '</url>';
  const latest = db.prepare('SELECT MAX(COALESCE(updated_at, created_at)) AS t FROM posts').get().t;
  const posts = db.prepare('SELECT id, COALESCE(updated_at, created_at) AS t FROM posts ORDER BY id DESC LIMIT 45000').all();   // 한 파일 최대 5만 개
  const lines = [
    url('/', latest),
    url('/archive.html', latest),
    url('/shift.html'),
    url('/shift.html?game=bus'),
    url('/game.html'),
    url('/movies.html'),
    url('/guidelines.html'),
    url('/privacy.html'),
    ...posts.map((p) => url('/post/' + p.id, p.t))
  ];
  res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + lines.join('\n') + '\n</urlset>\n');
});

// 고정 페이지: 정해 둔 이름만 (다른 파일을 읽지 못하게 영문 소문자만 허용)
app.get(['/', '/:name.html'], (req, res, next) => {
  const name = req.params.name || 'index';
  if (!/^[a-z]+$/.test(name) || !pages.PAGES.has(name)) return next();
  // 예전 첫 화면 주소(index.html?tab=hof 같은 글 목록)는 글 목록이 옮겨 간 괴담 아카이브로 보냄
  if (name === 'index' && (req.query.tab || req.query.deleted)) {
    const q = req.originalUrl.indexOf('?');
    return res.redirect(301, '/archive.html' + (q >= 0 ? req.originalUrl.slice(q) : ''));
  }
  const extra = name === 'shift' ? pages.shiftMeta(req.query.game) : {};
  res.type('html').send(pages.render(name + '.html', req, extra));
});

app.use(express.static(path.join(__dirname, 'public')));

// ---------- API (다음 단계) ----------
// 서버가 살아 있는지 확인용
app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// 회원가입·로그인 (routes/auth.js)
app.use('/api/auth', require('./routes/auth'));

// 댓글 (routes/comments.js)
const { postComments, comments } = require('./routes/comments');
app.use('/api/posts/:postId/comments', postComments);
app.use('/api/comments', comments);

// 관리자 도구: DB 백업 (routes/admin.js)
app.use('/api/admin', require('./routes/admin'));

// 프로필 (routes/users.js)
app.use('/api/users', require('./routes/users'));

// 신고 (routes/reports.js)
app.use('/api/reports', require('./routes/reports'));

// 홈 화면 숫자 (routes/stats.js)
app.use('/api/stats', require('./routes/stats'));

// 공포영화 순위·무서움 점수 (routes/movies.js)
app.use('/api/movies', require('./routes/movies'));

// 임시 저장 글: 본인만 보고 이어 쓰기 (routes/drafts.js)
app.use('/api/drafts', require('./routes/drafts'));

// 괴담 글 쓰기·보기·수정·삭제 (routes/posts.js)
app.use('/api/posts', require('./routes/posts'));

// 직접 넣은 효과음 목록: public/sounds 폴더의 소리 파일을 찾아 알려 줌
// 이름·등급·설명은 public/sounds/sounds.json 에 적으면 반영되고, 없으면 파일 이름을 씀
app.get('/api/sounds', (req, res) => {
  const dir = path.join(__dirname, 'public', 'sounds');
  let meta = [];
  try {
    meta = JSON.parse(fs.readFileSync(path.join(dir, 'sounds.json'), 'utf8')).sounds || [];
  } catch (err) { /* sounds.json 이 없거나 형식이 틀리면 파일 이름만으로 표시 */ }
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => /\.(mp3|ogg|wav|m4a)$/i.test(f));
  } catch (err) { /* sounds 폴더가 없으면 빈 목록 */ }
  const sounds = files.map((file, i) => {
    const m = meta.find((x) => x.file === file) || {};
    const base = file.replace(/\.[^.]+$/, '');
    // 연출 이름은 영문·숫자만 씀. 한글 파일 이름처럼 남는 글자가 없으면 순번으로 대신함
    let slug = String(m.id || base).replace(/[^a-z0-9_-]/gi, '-').toLowerCase().replace(/^-+|-+$/g, '');
    if (!slug) slug = 'sound-' + (i + 1);
    return {
      id: 'snd-' + slug,
      name: m.name || '효과음 · ' + base,
      tier: m.tier === 'free' ? 'free' : 'paid',
      desc: m.desc || '직접 추가한 효과음',
      file: 'sounds/' + encodeURIComponent(file),
      volume: typeof m.volume === 'number' ? m.volume : 0.8
    };
  });
  res.json({ sounds });
});

// 점프스케어 사진 목록: public/jumpscares/jumpscares.json 에 적은 사진 중 실제 파일이 있는 것만 알려 줌 (lib/jumpscares.js)
app.get('/api/jumpscares', (req, res) => {
  res.json({ jumpscares: require('./lib/jumpscares').list() });
});

// 없는 API 주소: HTML 404 대신 이유를 JSON으로 알려 줌 (화면에 "문제가 생겼어요"만 뜨지 않게)
app.use('/api', (req, res) => {
  res.status(404).json({ error: '없는 기능이에요. 서버를 껐다 켜면 새로 추가된 기능이 적용돼요.' });
});

// 예시: 앞으로 만들 라우트
// (완료) /api/posts                      괴담 목록·보기·쓰기·수정·삭제 → routes/posts.js
// app.post('/api/posts/:id/reactions', ...) 소름 / 덤덤
// app.post('/api/posts/:id/comments', ...)  댓글
// app.get('/api/movies', ...)             영화 순위
// app.post('/api/movies/:id/ratings', ...)  무서움 점수 투표

// 주기 정리 시작 (만료된 로그인, 1년 지난 신고 기록, 쓰이지 않는 사진)
require('./lib/cleanup').startScheduledCleanup();

app.listen(PORT, () => {
  console.log(`심야 archive 서버 실행 중: http://localhost:${PORT}`);
});
