// 시드 괴담 넣기: 실행할 때마다 아직 안 올린 글을 몇 편씩 올립니다 (하루 2~3편씩 나눠 올리기용)
//   npm run seed:posts            다음 3편
//   npm run seed:posts -- 5       다음 5편
//   npm run seed:posts -- all     남은 글 전부
//
// 글 내용은 scripts/seed-posts-data.js 에 있습니다.
// .env 의 ADMIN_EMAILS 첫 번째 이메일로 가입하고 이메일 인증까지 마친 계정(운영자)의 창작 글로 올립니다.
// 같은 제목의 글이 이미 있으면 건너뜁니다. 사진은 public/images 에서 public/uploads 로 복사해 씁니다.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db/database');
const { validate } = require('../routes/posts');

const adminEmail = String(process.env.ADMIN_EMAILS || '').split(',')[0].trim().toLowerCase();
if (!adminEmail) {
  console.log('.env 에 ADMIN_EMAILS 가 없어요. 운영자 이메일을 적고 다시 실행해 주세요.');
  process.exit(1);
}
const admin = db.prepare('SELECT id, nickname, email_verified FROM users WHERE email = ?').get(adminEmail);
if (!admin) {
  console.log(adminEmail + ' 로 가입한 계정이 없어요. 사이트에서 먼저 가입하고 다시 실행해 주세요.');
  process.exit(1);
}
if (!admin.email_verified) {
  console.log(adminEmail + ' 계정의 이메일 인증을 먼저 마쳐 주세요.');
  process.exit(1);
}

// 사진을 올린 사진처럼 uploads 폴더에 복사
const uploads = require('../lib/paths').UPLOAD_DIR;
function copyImage(file) {
  const name = crypto.randomUUID() + (/\.png$/i.test(file) ? '.png' : '.jpg');
  fs.mkdirSync(uploads, { recursive: true });
  fs.copyFileSync(path.join(__dirname, '..', 'public', 'images', file), path.join(uploads, name));
  return '/uploads/' + name;
}

const POSTS = require('./seed-posts-data');

// 이번에 올릴 편수: 숫자 또는 all (없으면 3편)
const arg = String(process.argv[2] || '3').toLowerCase();
const limit = arg === 'all' ? Infinity : Math.max(1, parseInt(arg, 10) || 3);


// 아직 안 올린 글만 골라 앞에서부터 limit 편
const todo = POSTS.filter((p) => !db.prepare('SELECT 1 FROM posts WHERE title = ?').get(p.title)).slice(0, limit);
if (!todo.length) {
  console.log('시드 괴담을 모두 올렸어요. 더 올릴 글이 없어요. (scripts/seed-posts-data.js 에 글을 추가할 수 있어요)');
  process.exit(0);
}

let added = 0;
todo.forEach((p, i) => {
  let content = p.content;
  (p.images || []).forEach((file, k) => { content = content.split('{{IMG' + (k + 1) + '}}').join(copyImage(file)); });
  const { error, value: v } = validate({ ...p, content });
  if (error) { console.log('넣지 못함 (' + p.title + '): ' + error); return; }
  const at = new Date(Date.now() - (todo.length - i) * 60000).toISOString();   // 목록 순서대로 1분 간격
  db.prepare(
    `INSERT INTO posts (category, title, content, excerpt, author, user_id, source_url, warnings, tags, effects, display, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
  ).run(v.category, v.title, v.content, v.excerpt, admin.nickname, admin.id, v.warnings, v.tags, v.effects, v.display, at, at);
  added += 1;
  console.log('넣음: ' + p.title);
});
const left = POSTS.filter((p) => !db.prepare('SELECT 1 FROM posts WHERE title = ?').get(p.title)).length;
console.log(`시드 괴담 ${added}편을 ${admin.nickname} 이름으로 올렸어요. 남은 글: ${left}편`);
