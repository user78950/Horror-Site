/* =========================================================
   심야 archive — 게임 배경 소리 (game-audio.js)
   탈출 게임(game.js)과 수칙 게임(shift.js)이 함께 써요.
   음악 파일 없이 브라우저가 소리를 직접 만들어요 (Web Audio 합성) → 저작권·파일 용량 걱정 없음.

   window.GameAudio
     unlock()            사용자가 버튼을 누른 순간에 불러야 소리가 나요 (브라우저 규칙)
     start('school'|'store')   배경 소리 시작 (school: 폐교 바람·낮은 울림, store: 편의점 형광등·냉장고)
     setTension(0~1)     긴장도: 높을수록 울림이 낮고 거칠어지고, 0.5부터 심장 박동이 깔려요
     sfx('bell'|'phone'|'wrong'|'wrongBig') 짧은 효과음 (문 종소리, 전화벨, 잘못 골랐을 때·크게 잘못 골랐을 때)
     key('typewriter'|'keyboard', 글자)  글자가 찍힐 때 나는 타자기·키보드 소리
     stop()              천천히 꺼짐
     bindToggle(button)  "소리 끄기/켜기" 버튼 연결 (이 브라우저에 기억)
   소리만 내고 화면은 깜빡이지 않아요.
   ========================================================= */

(function () {
  'use strict';

  const AC = window.AudioContext || window.webkitAudioContext;
  const KEY = 'game:muted';
  const VOLUME = 0.55;          // 전체 음량 (점프스케어 비명이 더 크게 느껴지도록 배경은 낮게)

  let ctx = null;
  let master = null;
  let scene = null;             // 지금 켜진 배경 소리의 부품들
  let tension = 0;
  let heartTimer = null;
  let muted = false;
  try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { muted = false; }
  const toggles = [];

  function unlock() {
    if (!AC) return false;
    try {
      if (!ctx) {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : VOLUME;
        master.connect(ctx.destination);
      }
      ctx.resume();
      return true;
    } catch (e) { return false; }
  }

  // 흰 소음 2초짜리를 만들어 반복 재생에 씀 (바람, 냉장고 소리 재료)
  let noiseBuffer = null;
  function noise() {
    if (!noiseBuffer) {
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    return src;
  }

  function osc(type, freq) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    return o;
  }

  function gain(v) {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  }

  /* ---------- 배경 소리 ---------- */
  function start(kind) {
    if (!unlock()) return;
    stop(0.2);
    const now = ctx.currentTime;
    const out = gain(0);
    out.connect(master);
    out.gain.linearRampToValueAtTime(1, now + 2.5);   // 2.5초 동안 서서히 커짐

    const nodes = [];
    const keep = (n) => { nodes.push(n); return n; };

    // 공통: 낮은 두 음이 맞물려 천천히 일렁이는 울림
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 420;
    const droneGain = gain(kind === 'store' ? 0.035 : 0.06);
    const d1 = keep(osc('sawtooth', 55));
    const d2 = keep(osc('sawtooth', 55.6));
    d1.connect(droneFilter); d2.connect(droneFilter);
    droneFilter.connect(droneGain).connect(out);
    // 울림 크기를 천천히 흔드는 저주파 (긴장할수록 빨라짐)
    const lfo = keep(osc('sine', 0.08));
    const lfoAmt = gain(0.02);
    lfo.connect(lfoAmt).connect(droneGain.gain);

    // 긴장할수록 커지는 불협화음 (트라이톤)
    const sour = keep(osc('triangle', 77.8));
    const sourGain = gain(0);
    sour.connect(sourGain).connect(out);

    if (kind === 'store') {
      // 형광등 웅웅거림: 120Hz 근처의 가는 소리
      const hum = keep(osc('sawtooth', 120));
      const humFilter = ctx.createBiquadFilter();
      humFilter.type = 'bandpass';
      humFilter.frequency.value = 240;
      humFilter.Q.value = 6;
      hum.connect(humFilter).connect(gain(0.012)).connect(out);
      // 냉장고 모터: 아주 낮게 깔린 소음
      const fridge = keep(noise());
      const fridgeFilter = ctx.createBiquadFilter();
      fridgeFilter.type = 'lowpass';
      fridgeFilter.frequency.value = 160;
      fridge.connect(fridgeFilter).connect(gain(0.05)).connect(out);
    } else {
      // 폐교: 창틈으로 드는 바람 (소음 + 천천히 움직이는 필터)
      const wind = keep(noise());
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 500;
      windFilter.Q.value = 0.8;
      const windLfo = keep(osc('sine', 0.05));
      const windLfoAmt = gain(260);
      windLfo.connect(windLfoAmt).connect(windFilter.frequency);
      wind.connect(windFilter).connect(gain(0.035)).connect(out);
    }

    nodes.forEach((n) => n.start());
    scene = { out, nodes, droneFilter, lfo, sourGain };
    applyTension();
  }

  function setTension(t) {
    tension = Math.max(0, Math.min(1, Number(t) || 0));
    applyTension();
  }

  function applyTension() {
    if (!scene || !ctx) return;
    const now = ctx.currentTime;
    scene.droneFilter.frequency.setTargetAtTime(420 - 220 * tension, now, 1.5);   // 낮고 답답하게
    scene.lfo.frequency.setTargetAtTime(0.08 + 0.5 * tension, now, 1.5);          // 일렁임이 빨라짐
    scene.sourGain.gain.setTargetAtTime(0.045 * Math.max(0, tension - 0.2), now, 2);
    // 심장 박동: 긴장도 0.5부터, 높을수록 빠르게
    clearTimeout(heartTimer);
    if (tension >= 0.5) heartbeat();
  }

  function heartbeat() {
    if (!scene || !ctx) return;
    const t = ctx.currentTime + 0.02;
    thump(t, 0.32);
    thump(t + 0.2, 0.2);
    const period = 1150 - 550 * ((tension - 0.5) / 0.5);   // 1.15초 → 0.6초
    heartTimer = setTimeout(heartbeat, period);
  }

  function thump(t, peak) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.2);
  }

  function stop(fade) {
    clearTimeout(heartTimer);
    if (!scene || !ctx) return;
    const s = scene;
    scene = null;
    const secs = fade === undefined ? 1.5 : fade;
    const now = ctx.currentTime;
    s.out.gain.cancelScheduledValues(now);
    s.out.gain.setValueAtTime(s.out.gain.value, now);
    s.out.gain.linearRampToValueAtTime(0, now + secs);
    setTimeout(() => { s.nodes.forEach((n) => { try { n.stop(); } catch (e) { /* 이미 멈춤 */ } }); s.out.disconnect(); }, secs * 1000 + 100);
  }

  /* ---------- 짧은 효과음 ---------- */
  function tone(freq, t, dur, peak, type) {
    const o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function sfx(name) {
    if (!unlock()) return;
    const t = ctx.currentTime + 0.02;
    if (name === 'bell') {
      // 편의점 문 종소리: 딩-동
      tone(988, t, 0.9, 0.12);
      tone(784, t + 0.32, 1.2, 0.12);
    } else if (name === 'phone') {
      // 전화벨: 따르릉 두 번
      for (let r = 0; r < 2; r += 1) {
        for (let i = 0; i < 10; i += 1) {
          const s = t + r * 1.2 + i * 0.05;
          tone(i % 2 ? 480 : 440, s, 0.045, 0.06, 'square');
        }
      }
    } else if (name === 'wrong' || name === 'wrongBig') {
      wrong(t, name === 'wrongBig');
    }
  }

  /* ---------- 글자 찍히는 소리 ----------
     key('typewriter') 타자기: 둥글고 부드러운 "톡" + 낮은 울림 (수칙 게임)
     key('keyboard')   키보드: 더 가볍고 작은 "톡" (채팅 게임)
     높은 소리를 걸러 내서 딱딱하지 않게 했어요. 글자마다 부르면 되고, 띄어쓰기는 소리를 내지 않아요.
     너무 촘촘하면 시끄러워서 35ms 안에 다시 부르면 건너뛰어요. */
  let lastKey = 0;

  // 소음 한 조각을 필터에 통과시켜 짧게 울림 (타자 소리·긁는 소리 재료)
  function noiseHit(t, { type = 'lowpass', freq = 1500, q = 0.7, peak = 0.1, attack = 0.004, dur = 0.05, sweepTo = null }) {
    if (!noiseBuffer) noise().disconnect();
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(freq, t);
    if (sweepTo) fl.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    fl.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl).connect(g).connect(master);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.05);
  }

  // 높이가 미끄러지며 사라지는 음 하나
  function glide(t, { type = 'sine', from, to, peak, attack = 0.005, dur }) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function key(kind, ch) {
    if (!ctx || muted || ctx.state !== 'running') return;
    if (ch !== undefined && /\s/.test(ch)) return;
    const nowMs = performance.now();
    if (nowMs - lastKey < 35) return;
    lastKey = nowMs;
    const t = ctx.currentTime + 0.005;
    const vary = 0.88 + Math.random() * 0.24;   // 글자마다 높이·세기를 조금씩 다르게 → 기계음 같지 않게
    if (kind === 'typewriter') {
      noiseHit(t, { type: 'lowpass', freq: 1700 * vary, q: 0.6, peak: 0.16 * vary, attack: 0.004, dur: 0.045 });
      glide(t, { from: 170 * vary, to: 95, peak: 0.07, attack: 0.004, dur: 0.06 });   // 종이 위에 닿는 낮은 울림
    } else {
      noiseHit(t, { type: 'bandpass', freq: 1250 * vary, q: 0.8, peak: 0.13 * vary, attack: 0.003, dur: 0.03 });
    }
  }

  /* ---------- 잘못 골랐을 때 ----------
     sfx('wrong')    낮은 불협화음이 "웅—" 하고 가라앉으며, 바람 같은 소리가 지나감
     sfx('wrongBig') 큰 실수: 바닥이 울리는 쿵 + 더 낮고 거친 불협화음 + 쇠 긁는 소리 */
  function wrong(t, big) {
    if (big) {
      glide(t, { from: 58, to: 30, peak: 0.45, attack: 0.01, dur: 1.3 });                       // 쿵
      [73.4, 77.8, 103.8].forEach((f) => {                                                        // 거친 불협화음
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * 0.9, t + 2.2);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 520;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.07, t + 0.12);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.3);
        o.connect(lp).connect(g).connect(master);
        o.start(t);
        o.stop(t + 2.4);
      });
      noiseHit(t + 0.05, { type: 'bandpass', freq: 2600, q: 7, peak: 0.05, attack: 0.15, dur: 1.4, sweepTo: 500 });   // 쇠 긁는 소리
    } else {
      [98, 103.8, 138.6].forEach((f, i) => glide(t, { type: i === 2 ? 'triangle' : 'sine', from: f, to: f * 0.93, peak: 0.1, attack: 0.08, dur: 1.5 }));
      noiseHit(t, { type: 'lowpass', freq: 1400, q: 0.5, peak: 0.05, attack: 0.12, dur: 0.8, sweepTo: 180 });       // 스쳐 가는 바람
    }
  }

  /* ---------- 소리 끄기 버튼 ---------- */
  function paintToggles() {
    toggles.forEach((b) => {
      b.textContent = muted ? '소리 켜기' : '소리 끄기';
      b.setAttribute('aria-pressed', String(muted));
    });
  }

  function setMuted(m) {
    muted = !!m;
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) { /* 이번에만 */ }
    if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : VOLUME, ctx.currentTime, 0.1);
    paintToggles();
  }

  function bindToggle(btn) {
    if (!btn) return;
    toggles.push(btn);
    btn.addEventListener('click', () => { unlock(); setMuted(!muted); });
    paintToggles();
  }

  window.addEventListener('pagehide', () => stop(0.1));

  window.GameAudio = { unlock, start, setTension, sfx, key, stop, bindToggle, setMuted, isMuted: () => muted };
})();
