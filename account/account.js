// 학생 로그인 · 학습 기록 동기화 · 영역별 학습 시간 기록
//
// - 학생 이름 + 선생님이 정해 준 비밀번호로 로그인합니다. (비밀번호 변경 화면은 없어요)
// - 로그인하면 이 사이트(같은 주소의 문법·독해·모의고사 등)가 브라우저에 저장하는
//   학습 기록(단어장 포함)을 서버에 올려 두고, 다른 기기에서 로그인해도 그대로 불러옵니다.
// - 문법/독해/말하기/쓰기/듣기/모의고사 중 지금 열려 있는 메뉴에서 실제로 공부한 시간을
//   하루 단위로 기록합니다. 5분 넘게 아무 조작이 없거나 화면을 내리면 시간을 세지 않아요.
//
// listening.js 보다 먼저 불러와야 합니다.
(function () {
  const cfg = window.MIDTERM_SUPABASE || {};
  if (!cfg.url || !cfg.key) return; // 설정 전에는 기능을 끄고 예전처럼 동작

  const AUTH = 'midtermAuth:';
  const TOKEN = AUTH + 'token';
  const NAME = AUTH + 'name';
  const SNAP = AUTH + 'snap';
  const TIME = AUTH + 'time';
  const GUEST = AUTH + 'guest';
  const SECTIONS = ['문법', '독해', '말하기', '쓰기', '듣기', '모의고사'];
  const IDLE_MS = 5 * 60 * 1000;
  const ls = window.localStorage;

  // ------------------------------------------------------------------ 서버 호출
  async function rpc(fn, args, keepalive) {
    const headers = { apikey: cfg.key, 'Content-Type': 'application/json' };
    if (cfg.key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + cfg.key; // 예전 anon 키
    const res = await fetch(cfg.url.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST', headers, body: JSON.stringify(args), keepalive: !!keepalive
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!res.ok) {
      const err = new Error((body && body.message) || ('HTTP ' + res.status));
      err.code = body && body.message;
      throw err;
    }
    if (body && body.error) {
      const err = new Error(body.error);
      err.code = body.error;
      throw err;
    }
    return body;
  }

  // ------------------------------------------------------------------ 학습 기록 동기화
  function hash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36) + ':' + str.length;
  }
  function dataKeys() {
    const out = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && !k.startsWith(AUTH)) out.push(k);
    }
    return out;
  }
  function readSnap() {
    try { return JSON.parse(ls.getItem(SNAP)) || {}; } catch { return {}; }
  }
  function writeSnap(snap) {
    try { ls.setItem(SNAP, JSON.stringify(snap)); } catch {}
  }
  function clearData() {
    for (const k of dataKeys()) ls.removeItem(k);
  }
  function applyServer(data) {
    clearData();
    const snap = {};
    for (const [k, v] of Object.entries(data || {})) {
      try { ls.setItem(k, v); snap[k] = hash(v); } catch {}
    }
    writeSnap(snap);
  }

  let pushing = null;
  async function push(keepalive) {
    const token = ls.getItem(TOKEN);
    if (!token) return;
    if (pushing) { await pushing.catch(() => {}); }
    const snap = readSnap();
    const set = {}, sent = {}, del = [];
    const present = new Set();
    for (const k of dataKeys()) {
      present.add(k);
      const v = ls.getItem(k);
      const h = hash(v);
      if (snap[k] !== h) { set[k] = v; sent[k] = h; }
    }
    for (const k of Object.keys(snap)) if (!present.has(k)) del.push(k);
    if (!Object.keys(set).length && !del.length) return;
    const body = { p_token: token, p_set: set, p_del: del };
    const small = JSON.stringify(body).length < 60000;
    pushing = rpc('data_push', body, keepalive && small).then(() => {
      const now = readSnap();
      Object.assign(now, sent);
      for (const k of del) delete now[k];
      writeSnap(now);
    });
    try { await pushing; } finally { pushing = null; }
  }
  let pushTimer = 0;
  function schedulePush() {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => push().catch(handleError), 3000);
  }

  // ------------------------------------------------------------------ 학습 시간
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
  function today() { return dayFormat.format(new Date()); }
  function readTime() {
    try { return JSON.parse(ls.getItem(TIME)) || {}; } catch { return {}; }
  }
  function currentSection() {
    try {
      // listening.js 의 현재 메뉴 (let menu)
      // eslint-disable-next-line no-undef
      const m = typeof menu === 'string' ? menu : null;
      return SECTIONS.includes(m) ? m : null;
    } catch { return null; }
  }
  let lastActive = Date.now();
  let lastTick = Date.now();
  const mark = () => { lastActive = Date.now(); };
  const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel', 'scroll', 'input'];
  function watch(win) {
    if (!win || win.__midtermWatched) return;
    win.__midtermWatched = true;
    for (const e of ACTIVITY) win.addEventListener(e, mark, { capture: true, passive: true });
  }
  function frames(doc, out = []) {
    for (const f of doc.querySelectorAll('iframe')) {
      try {
        const d = f.contentDocument;
        if (d) { out.push(f.contentWindow); frames(d, out); }
      } catch {}
    }
    return out;
  }
  function mediaPlaying(wins) {
    for (const w of wins) {
      try {
        for (const m of w.document.querySelectorAll('audio,video')) if (!m.paused && !m.ended) return true;
        if (w.speechSynthesis && w.speechSynthesis.speaking) return true;
      } catch {}
    }
    return false;
  }
  function tick() {
    const now = Date.now();
    const dt = Math.min(now - lastTick, 15000);
    lastTick = now;
    const wins = [window, ...frames(document)];
    wins.forEach(watch);
    const section = currentSection();
    if (!section || document.visibilityState !== 'visible') return;
    if (now - lastActive > IDLE_MS && !mediaPlaying(wins)) return;
    const t = readTime();
    const key = today() + '|' + section;
    t[key] = (t[key] || 0) + dt / 1000;
    try { ls.setItem(TIME, JSON.stringify(t)); } catch {}
  }
  async function flushTime(keepalive) {
    const token = ls.getItem(TOKEN);
    if (!token) return;
    const t = readTime();
    const entries = [];
    for (const [k, sec] of Object.entries(t)) {
      const whole = Math.floor(sec);
      if (whole <= 0) continue;
      const [day, section] = k.split('|');
      entries.push({ day, section, seconds: whole });
    }
    if (!entries.length) return;
    const subtract = () => {
      const now = readTime();
      for (const e of entries) {
        const k = e.day + '|' + e.section;
        now[k] = (now[k] || 0) - e.seconds;
        if (now[k] < 1 && !k.startsWith(today())) delete now[k];
      }
      try { ls.setItem(TIME, JSON.stringify(now)); } catch {}
    };
    if (keepalive) {
      // 창을 닫는 중에는 결과를 기다릴 수 없으므로 먼저 빼 두고 보냅니다.
      subtract();
      rpc('time_log', { p_token: token, p_entries: entries }, true).catch(() => {});
      return;
    }
    await rpc('time_log', { p_token: token, p_entries: entries });
    subtract();
  }

  // ------------------------------------------------------------------ 화면
  const css = `
  .mt-login{position:fixed;inset:0;z-index:1000;background:#eef3f8;display:flex;align-items:center;justify-content:center;padding:16px;font:16px/1.6 system-ui,sans-serif;color:#172b45}
  .mt-login form{background:#fff;border:1px solid #dce4ee;border-radius:14px;padding:26px;width:min(100%,360px);box-shadow:0 8px 30px #17345418}
  .mt-login h2{margin:0 0 4px;font-size:22px}.mt-login p{margin:0 0 16px;color:#66798d;font-size:14px}
  .mt-login label{display:block;font-size:14px;margin:10px 0 4px;color:#344d68}
  .mt-login input{width:100%;font:inherit;padding:10px;border:1px solid #b9c9da;border-radius:8px;box-sizing:border-box}
  .mt-login button{width:100%;margin-top:16px;font:inherit;font-weight:700;padding:11px;border-radius:8px;border:0;background:#1768bb;color:#fff;cursor:pointer}
  .mt-login button:disabled{opacity:.6}
  .mt-login .mt-err{color:#b42318;font-size:14px;min-height:22px;margin-top:8px}
  .mt-login .mt-guest{display:block;text-align:center;margin-top:12px;font-size:13px;color:#66798d}
  .mt-user{position:absolute;top:14px;right:max(16px,calc((100% - 1100px)/2));display:flex;gap:8px;align-items:center;font-size:14px;color:#bcd0e5}
  .mt-user button{font:inherit;font-size:13px;padding:4px 10px;border-radius:8px;border:1px solid #45617e;background:#294665;color:#fff;cursor:pointer}
  @media(max-width:700px){.mt-user{position:static;justify-content:flex-end;margin:-6px 0 6px}}
  .mt-note{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:999;background:#172b45;color:#fff;padding:8px 14px;border-radius:8px;font:14px system-ui,sans-serif}`;
  function addStyle() {
    const s = document.createElement('style');
    s.textContent = css;
    document.head.append(s);
  }
  function note(text) {
    const n = document.createElement('div');
    n.className = 'mt-note';
    n.textContent = text;
    document.body.append(n);
    setTimeout(() => n.remove(), 4000);
  }
  const MESSAGES = {
    bad_login: '이름 또는 비밀번호가 맞지 않아요.',
    too_many_attempts: '여러 번 틀려서 10분 동안 로그인할 수 없어요.'
  };

  function showLogin() {
    const box = document.createElement('div');
    box.className = 'mt-login';
    box.innerHTML = '<form autocomplete="on"><h2>ENGLISH STUDY CENTER</h2><p>이름과 선생님이 알려 준 비밀번호로 로그인하세요.</p>'
      + '<label for="mt-name">이름</label><input id="mt-name" name="username" autocomplete="username" maxlength="40" required>'
      + '<label for="mt-pw">비밀번호</label><input id="mt-pw" name="password" type="password" autocomplete="current-password" required>'
      + '<button type="submit">로그인</button><div class="mt-err" role="alert"></div>'
      + '<a href="#" class="mt-guest">로그인 없이 둘러보기 (학습 기록이 저장되지 않아요)</a></form>';
    document.body.append(box);
    const form = box.querySelector('form');
    const err = box.querySelector('.mt-err');
    const submit = box.querySelector('button');
    box.querySelector('#mt-name').focus();
    box.querySelector('.mt-guest').onclick = e => {
      e.preventDefault();
      sessionStorage.setItem(GUEST, '1');
      location.reload();
    };
    form.onsubmit = async e => {
      e.preventDefault();
      err.textContent = '';
      submit.disabled = true;
      submit.textContent = '확인 중…';
      try {
        const name = box.querySelector('#mt-name').value.trim();
        const r = await rpc('student_login', { p_name: name, p_password: box.querySelector('#mt-pw').value });
        ls.setItem(TOKEN, r.token);
        ls.setItem(NAME, r.name);
        ls.removeItem(TIME);
        if (r.has_data) {
          applyServer(await rpc('data_pull', { p_token: r.token }));
        } else {
          // 처음 로그인: 이 기기에 있던 학습 기록을 내 계정으로 올립니다.
          writeSnap({});
          await push();
        }
        sessionStorage.removeItem(GUEST);
        location.reload();
      } catch (ex) {
        err.textContent = MESSAGES[ex.code] || '서버에 연결하지 못했어요. 잠시 후 다시 해 보세요.';
        submit.disabled = false;
        submit.textContent = '로그인';
      }
    };
  }

  function showUser(name) {
    const header = document.querySelector('header');
    if (!header) return;
    const box = document.createElement('div');
    box.className = 'mt-user';
    if (name) {
      const who = document.createElement('span');
      who.textContent = name;
      const out = document.createElement('button');
      out.textContent = '로그아웃';
      out.onclick = logout;
      box.append(who, out);
    } else {
      const login = document.createElement('button');
      login.textContent = '로그인';
      login.onclick = () => { sessionStorage.removeItem(GUEST); location.reload(); };
      box.append(login);
    }
    header.prepend(box);
  }

  let loggingOut = false;
  async function logout() {
    tick();
    try {
      await push();
      await flushTime();
    } catch (e) {
      if (!confirm('서버에 마지막 기록을 올리지 못했어요. 그래도 로그아웃할까요?\n(로그아웃하면 이 기기에서 올리지 못한 기록은 사라져요)')) return;
    }
    loggingOut = true;
    const token = ls.getItem(TOKEN);
    rpc('student_logout', { p_token: token }).catch(() => {});
    clearData();
    for (const k of [TOKEN, NAME, SNAP, TIME]) ls.removeItem(k);
    location.reload();
  }

  function forgetSession() {
    clearData();
    for (const k of [TOKEN, NAME, SNAP, TIME]) ls.removeItem(k);
  }
  function handleError(e) {
    if (e && e.code === 'bad_session') {
      // 선생님이 비밀번호를 바꾸면 다시 로그인해야 해요.
      forgetSession();
      alert('다시 로그인해 주세요.');
      location.reload();
    }
  }

  // ------------------------------------------------------------------ 시작
  addStyle();
  const token = ls.getItem(TOKEN);
  if (!token) {
    window.midtermAccount = null;
    if (sessionStorage.getItem(GUEST)) {
      document.addEventListener('DOMContentLoaded', () => showUser(null));
      if (document.readyState !== 'loading') showUser(null);
      return; // 둘러보기: 예전처럼 기록을 저장하지 않는 방식
    }
    window.midtermReady = new Promise(() => {}); // 로그인 전에는 화면을 그리지 않아요
    const start = () => showLogin();
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
    return;
  }

  window.midtermAccount = ls.getItem(NAME) || '학생';
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
  window.midtermReady = (async () => {
    try {
      // 지난번에 못 올린 기록을 먼저 올리고, 서버의 최신 기록을 받아옵니다.
      await withTimeout(push(), 8000);
      const s = await withTimeout(rpc('student_session', { p_token: token }), 8000);
      if (s && s.name) { window.midtermAccount = s.name; ls.setItem(NAME, s.name); }
      applyServer(await withTimeout(rpc('data_pull', { p_token: token }), 10000));
    } catch (e) {
      if (e && e.code === 'bad_session') { handleError(e); return new Promise(() => {}); }
      note('서버에 연결하지 못해 이 기기에 저장된 기록으로 열었어요.');
    }
  })();
  window.midtermReady.then(() => {
    showUser(window.midtermAccount);
    lastTick = Date.now();
    setInterval(tick, 5000);
    setInterval(() => flushTime().catch(handleError), 60000);
    setInterval(() => push().catch(handleError), 30000);
    addEventListener('storage', e => { if (e.key && !e.key.startsWith(AUTH)) schedulePush(); });
    const leaving = () => {
      if (loggingOut) return;
      tick(); flushTime(true); push(true).catch(() => {}); };
    addEventListener('pagehide', leaving);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') leaving();
      else { lastTick = Date.now(); mark(); }
    });
  });
})();
