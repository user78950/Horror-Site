// 관리자 도구
//   GET /api/admin/backup   지금 DB를 안전하게 복사해서 내려받기 (서버를 끄지 않아도 됨)
//   GET /api/admin/stats    성장 숫자판 (최근 8주 가입·글·댓글·소름 수)
//
// 내려받은 파일에는 회원 이메일과 글이 들어 있으니 안전한 곳에 보관하고, 깃허브에는 절대 올리지 마세요.
// 올린 사진은 Render 디스크 스냅숏(매일 자동)으로 보관됩니다.

const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const db = require('../db/database');
const { requireAdmin } = require('../lib/auth');

const router = express.Router();

router.get('/backup', requireAdmin, (req, res) => {
  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const tmp = path.join(os.tmpdir(), 'backup-' + crypto.randomUUID() + '.db');
  try {
    db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);   // 쓰는 중이어도 일관된 복사본을 만듦
  } catch (err) {
    return res.status(500).json({ error: '백업을 만들지 못했어요: ' + err.message });
  }
  res.download(tmp, `simya-archive-backup-${stamp}.db`, () => {
    fs.unlink(tmp, () => {});
  });
});

// 성장 숫자판: 최근 8주, 한국 시간 월요일~일요일 단위
//   GET /api/admin/stats
// 운영자 본인(지금 보는 관리자)의 활동과 로그인 기능 전에 넣은 시드 글(작성자 없음)은 빼고 셉니다.
// 회원별 정보는 내보내지 않고 숫자만 돌려줍니다.
const KST = 9 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;
const WEEKS = 8;

// 그 시각이 속한 주의 월요일 (한국 날짜, 'YYYY-MM-DD')
function weekKey(ms) {
  const d = new Date(ms + KST);
  const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY;
  return new Date(monday).toISOString().slice(0, 10);
}

router.get('/stats', requireAdmin, (req, res) => {
  const me = req.user.id;
  const now = Date.now();
  const thisWeek = weekKey(now);
  const firstMondayKst = Date.parse(thisWeek + 'T00:00:00Z') - (WEEKS - 1) * 7 * DAY;
  const since = new Date(firstMondayKst - KST).toISOString();   // 한국 시간 월요일 0시를 UTC로

  const weeks = [];
  const byKey = {};
  for (let i = 0; i < WEEKS; i++) {
    const key = new Date(firstMondayKst + i * 7 * DAY).toISOString().slice(0, 10);
    const w = { start: key, current: key === thisWeek, signups: 0, writers: 0, posts: 0, comments: 0, likes: 0, _writers: new Set() };
    weeks.push(w);
    byKey[key] = w;
  }
  const bucket = (iso) => {
    const t = Date.parse(iso);
    return Number.isNaN(t) ? null : byKey[weekKey(t)] || null;
  };

  db.prepare('SELECT created_at FROM users WHERE created_at >= ? AND id != ?').all(since, me)
    .forEach((r) => { const w = bucket(r.created_at); if (w) w.signups += 1; });
  db.prepare('SELECT user_id, created_at FROM posts WHERE created_at >= ? AND user_id IS NOT NULL AND user_id != ?').all(since, me)
    .forEach((r) => { const w = bucket(r.created_at); if (w) { w.posts += 1; w._writers.add(r.user_id); } });
  db.prepare('SELECT created_at FROM comments WHERE created_at >= ? AND user_id != ?').all(since, me)
    .forEach((r) => { const w = bucket(r.created_at); if (w) w.comments += 1; });
  db.prepare("SELECT created_at FROM reactions WHERE type = 'like' AND created_at >= ? AND user_id != ?").all(since, me)
    .forEach((r) => { const w = bucket(r.created_at); if (w) w.likes += 1; });
  weeks.forEach((w) => { w.writers = w._writers.size; delete w._writers; });

  // 지금까지 전체: 가입 → 반응·댓글·점수를 남긴 회원 → 글을 쓴 회원
  const one = (sql) => db.prepare(sql).get(me).n;
  const members = one('SELECT COUNT(*) AS n FROM users WHERE id != ?');
  const writersEver = one('SELECT COUNT(DISTINCT user_id) AS n FROM posts WHERE user_id IS NOT NULL AND user_id != ?');
  const activeEver = one(`SELECT COUNT(*) AS n FROM users u WHERE u.id != ? AND (
      EXISTS (SELECT 1 FROM posts p WHERE p.user_id = u.id)
   OR EXISTS (SELECT 1 FROM comments c WHERE c.user_id = u.id)
   OR EXISTS (SELECT 1 FROM reactions r WHERE r.user_id = u.id)
   OR EXISTS (SELECT 1 FROM movie_ratings m WHERE m.user_id = u.id))`);

  res.json({
    weeks: weeks.reverse(),                 // 최근 주가 맨 위
    totals: { members, activeEver, writersEver, silent: members - activeEver },
    // 첫 화면 「저도 기다려요」 숫자 (routes/stats.js). 누가 눌렀는지는 저장하지 않아요
    waiting: Object.fromEntries(db.prepare('SELECT key, count FROM waitlist_counts').all().map((r) => [r.key, r.count])),
    generatedAt: new Date(now).toISOString()
  });
});

module.exports = router;
