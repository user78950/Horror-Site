// 홈 화면 숫자 (모두 실제 DB에서 계산)
//
//   GET /api/stats/home
//     todayShudders  오늘(한국 시간) 눌린 소름 수
//     storytellers   최근 7일 동안 받은 소름이 많은 작가 TOP 3
//     hourly         최근 7일 소름이 눌린 시간대 (한국 시간 0~23시, 24칸)
//     bestThreshold  베스트 기준 점수

const express = require('express');
const db = require('../db/database');

const router = express.Router();
const KST = 9 * 60 * 60 * 1000;

router.get('/home', (req, res) => {
  const now = Date.now();
  // 한국 시간 오늘 0시를 UTC 시각으로
  const kstNow = new Date(now + KST);
  const todayStartUtc = new Date(Date.UTC(kstNow.getUTCFullYear(), kstNow.getUTCMonth(), kstNow.getUTCDate()) - KST).toISOString();
  const weekAgo = new Date(now - 7 * 86400 * 1000).toISOString();

  const todayShudders = db.prepare("SELECT COUNT(*) AS n FROM reactions WHERE type = 'like' AND created_at >= ?").get(todayStartUtc).n;

  const storytellers = db.prepare(
    `SELECT u.nickname AS nickname, COUNT(*) AS likes, COUNT(DISTINCT p.id) AS posts
       FROM reactions r JOIN posts p ON p.id = r.post_id JOIN users u ON u.id = p.user_id
      WHERE r.type = 'like' AND r.created_at >= ?
      GROUP BY u.id ORDER BY likes DESC, posts DESC LIMIT 3`
  ).all(weekAgo);

  const hourly = new Array(24).fill(0);
  db.prepare("SELECT created_at FROM reactions WHERE type = 'like' AND created_at >= ?").all(weekAgo)
    .forEach((r) => { hourly[new Date(new Date(r.created_at).getTime() + KST).getUTCHours()] += 1; });

  res.json({
    todayShudders,
    storytellers,
    hourly,
    bestThreshold: Math.max(1, Number(process.env.BEST_THRESHOLD) || 10)
  });
});

// "저도 기다려요" 버튼 (첫 화면의 준비 중인 시리즈 카드)
//   POST /api/stats/wait/:key   → { ok: true }
// 누가 눌렀는지는 저장하지 않고 숫자만 올려요. 숫자는 관리자 화면에서만 보여요.
// 같은 곳에서 연달아 누르는 장난을 막으려고, 접속 주소별로 12시간에 한 번만 셉니다.
// (접속 주소는 서버 메모리에만 잠깐 두고 DB에 저장하지 않아요. 서버가 다시 켜지면 사라져요)
const WAIT_KEYS = new Set(['shift-bus']);          // 준비 중인 콘텐츠: shift-bus = 수칙 게임 제2장 472번 심야버스
const WAIT_GAP = 12 * 60 * 60 * 1000;
const recentWaits = new Map();                     // "주소|key" → 마지막으로 센 시각

router.post('/wait/:key', (req, res) => {
  const key = String(req.params.key);
  if (!WAIT_KEYS.has(key)) return res.status(404).json({ error: '없는 항목이에요.' });
  const now = Date.now();
  const who = (req.ip || '') + '|' + key;
  if (recentWaits.size > 5000) {                   // 메모리가 쌓이지 않게 오래된 기록 정리
    for (const [k, t] of recentWaits) if (now - t > WAIT_GAP) recentWaits.delete(k);
  }
  const last = recentWaits.get(who);
  if (last && now - last < WAIT_GAP) return res.json({ ok: true, counted: false });
  recentWaits.set(who, now);
  db.prepare(`INSERT INTO waitlist_counts (key, count, updated_at) VALUES (?, 1, ?)
              ON CONFLICT(key) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at`).run(key, new Date(now).toISOString());
  res.json({ ok: true, counted: true });
});

module.exports = router;
