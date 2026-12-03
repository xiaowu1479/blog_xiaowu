/* ============================================================================
   music-orb.js —— 前台右下角「悬浮球」音乐播放器
   ----------------------------------------------------------------------------
   形态：静止时是一颗 46px 的渐变圆球，和右下角社交图标竖排在同一列、压在它们下面。
        点击展开成一张小卡片（封面 / 歌名 / 进度 / 上一首 / 暂停 / 下一首 / 音量 / 关闭）。
        拖动进度条可以跳转。

    自动播放（浏览器禁止无手势自动播音，所以只能「等用户动手」）：
     localStorage 记录为 off → 连 <audio> 都不创建，零流量
     其它情况（新访客 / 记录为 on）
                            → 进站不播，只在球边冒一次「点我听歌」的气泡；
                              用户第一次点击/触摸/按键/滚动页面任意处时开始播放。
     用户按过暂停             → 本次访问内不再自动开播（点球/点顶栏入口仍可手动播）
     用户按过音量键静音       → 不再自动开声
     点球 / 点顶栏入口         → 展开卡片；没在放就直接播

   跨页续播：整页跳转时把 currentTime 存进 sessionStorage，新页面读回来跳过去再播。
    router.js 的局部换页不销毁播放器，所以同一会话内菜单切换是真正无缝的。

   数据来源：site.js 拿到后台内容后调用 ZhsMusic.apply(SITE.music)；
            SITE.music 为空或 src 为空 = 后台关掉了音乐，整颗球都不出现。
   ============================================================================ */
(function () {
  'use strict';

  var KEY_STATE = 'zhs.music.state';   // 'on' | 'off'
  var KEY_TIME = 'zhs.music.time';
  var KEY_TIP = 'zhs.music.tip';
  var KEY_PAUSED = 'zhs.music.paused';

  var state = 'unknown';
  try { state = localStorage.getItem(KEY_STATE) || 'unknown'; } catch (e) { state = 'unknown'; }
  if (state !== 'on' && state !== 'off') state = 'unknown';

  var track = null;        // 后台给的 { src, title, cover }
  var root = null;         // 播放器最外层
  var panel = null;        // 展开后的卡片
  var ball = null;
  var audio = null;
  var els = {};
  var open = false;
  var tipShown = false;
  var armed = false;       // 是否在等「第一次交互」来自动开播
  var wanted = false;      // 用户希望它响（用来区分主动暂停和加载失败）
  var timeMemorized = false;
  var muteByUser = false;    // 用户主动按了音量键：不再自动开声
  // 用户主动按了暂停：之后点页面不再自动开播。存会话级，刷新后也保持
  var userPaused = false;
  try { userPaused = sessionStorage.getItem(KEY_PAUSED) === '1'; } catch (e) { userPaused = false; }

  function hasTipSeen() {
    try {
      return sessionStorage.getItem(KEY_TIP) === '1';
    } catch (e) {
      return true;   // 存储不可用：宁可别弹，也不要每次刷新都弹一遍
    }
  }

  function audioCtor() {
    return (typeof window.Audio === 'function') ? window.Audio : null;
  }

  /** 后台音频地址可能是相对路径（uploads/xxx.mp3），换成绝对地址，
      免得 router.js 局部换页改了 URL 之后 <audio> 的 src 解析到别处 */
  function absolute(src) {
    try {
      return new URL(src, location.href).href;
    } catch (e) {
      return src;
    }
  }

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' + s : s);
  }

  function el(tag, cls, children) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    (children || []).forEach(function (c) {
      if (c == null) return;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return n;
  }

  function icon(cls) {
    return el('i', cls);
  }

  /* ---------------- 构建 DOM ---------------- */

  function build() {
    if (root) return root;

    ball = el('button', 'mo-ball', [icon('fa-solid fa-music'), el('i', 'mo-ball__mute fa-solid fa-volume-xmark')]);
    ball.type = 'button';
    ball.title = '音乐';
    ball.setAttribute('aria-label', '音乐播放器');
    ball.setAttribute('aria-expanded', 'false');

    els.cover = el('img', 'mo-cover');
    els.cover.alt = '';
    els.title = el('div', 'mo-title');
    els.sub = el('div', 'mo-sub');
    els.bars = el('div', 'mo-bars', [
      el('i'), el('i'), el('i'), el('i'), el('i')
    ]);

    els.cur = el('span', 'mo-time', ['0:00']);
    els.dur = el('span', 'mo-time', ['0:00']);
    els.fill = el('i', 'mo-track__fill');
    els.knob = el('i', 'mo-track__knob');
    els.track = el('div', 'mo-track', [els.fill, els.knob]);
    els.track.setAttribute('role', 'slider');
    els.track.setAttribute('aria-label', '播放进度');

    var bar = el('div', 'mo-progress', [el('div', 'mo-time-row', [els.cur, els.dur]), els.track]);

    els.prev = el('button', 'mo-btn', [icon('fa-solid fa-backward-step')]);
    els.prev.type = 'button';
    els.prev.title = '上一首';
    var playIcon = icon('fa-solid fa-play');
    els.play = el('button', 'mo-btn mo-btn--play', [playIcon]);
    els.play.type = 'button';
    els.ico = playIcon;
    els.play.title = '播放';
    els.next = el('button', 'mo-btn', [icon('fa-solid fa-forward-step')]);
    els.next.type = 'button';
    els.next.title = '下一首';

    var volIcon = icon('fa-solid fa-volume-high');
    els.vol = el('button', 'mo-btn mo-btn--vol', [volIcon]);
    els.vol.type = 'button';
    els.vol.title = '音量';
    els.volIco = volIcon;
    els.close = el('button', 'mo-btn', [icon('fa-solid fa-xmark')]);
    els.close.type = 'button';
    els.close.title = '关闭音乐';
    els.close.setAttribute('aria-label', '关闭音乐');

    els.tip = el('div', 'mo-tip', ['点我听歌']);
    els.live = el('div', 'mo-sr');

    panel = el('div', 'mo-panel', [
      el('div', 'mo-head', [els.cover, el('div', 'mo-meta', [els.title, els.sub]), els.bars]),
      bar,
      el('div', 'mo-foot', [
        el('div', 'mo-ctrls', [els.prev, els.play, els.next]),
        el('div', 'mo-ctrls', [els.vol, els.close])
      ])
    ]);

    root = el('div', 'mo-orb', [els.tip, panel, ball]);
    root.setAttribute('translate', 'no');
    els.live.className = 'mo-sr';
    els.live.setAttribute('aria-live', 'polite');
    root.appendChild(els.live);

    document.body.appendChild(root);
    bind();
    return root;
  }

  /* ---------------- 状态同步 ---------------- */

  /** 顶栏那个音乐入口按钮（index.html 里的 #musicEntry），只在首页有 */
  function hookEl() {
    return document.getElementById('musicEntry');
  }

  function paintHook() {
    var h = hookEl();
    if (!h) return;
    h.classList.toggle('is-playing', !!root && root.classList.contains('is-playing'));
    h.classList.toggle('is-off', state === 'off');
    h.classList.toggle('is-hidden', !root);
    h.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function setPlaying(on) {
    if (!root) return;
    root.classList.toggle('is-playing', !!on);
    if (els.ico) els.ico.className = on ? 'fa-solid fa-pause' : 'fa-solid fa-play';
    if (els.play) {
      els.play.title = on ? '暂停' : '播放';
      els.play.setAttribute('aria-label', on ? '暂停' : '播放');
    }
    var t = track && track.title ? track.title : '音乐';
    if (els.live) els.live.textContent = on ? '正在播放：' + t : '已暂停：' + t;
    paintHook();
  }

  function setOpen(on) {
    if (!root) return;
    open = !!on;
    root.classList.toggle('is-open', open);
    if (ball) ball.setAttribute('aria-expanded', open ? 'true' : 'false');
    paintHook();
    if (open) hideTip();
  }

  function paintProgress() {
    if (!audio || !els.fill) return;
    var d = audio.duration;
    var p = (isFinite(d) && d > 0) ? Math.min(1, audio.currentTime / d) : 0;
    var pct = (p * 100).toFixed(2) + '%';
    els.fill.style.width = pct;
    els.knob.style.left = pct;
    els.cur.textContent = fmt(audio.currentTime);
    els.dur.textContent = isFinite(d) && d > 0 ? fmt(d) : '--:--';
    if (els.track) els.track.setAttribute('aria-valuenow', Math.round(p * 100));
  }

  function paintVolume() {
    var muted = !!audio && audio.muted;
    if (root) {
      root.classList.toggle('is-muted', muted);
      if (ball) ball.setAttribute('aria-label', muted ? '音乐播放器（静音中）' : '音乐播放器');
    }
    if (!audio || !els.volIco) return;
    var v = audio.muted ? 0 : audio.volume;
    els.volIco.className = v === 0 ? 'fa-solid fa-volume-xmark'
      : v < 0.5 ? 'fa-solid fa-volume-low' : 'fa-solid fa-volume-high';
  }

  function paintMeta() {
    if (!root) return;
    var title = track && track.title ? track.title : '音乐';
    if (els.title) els.title.textContent = title;
    if (els.sub) {
      if (state === 'off') els.sub.textContent = '已关闭';
      else if (!audio || audio.paused) els.sub.textContent = userPaused ? '已暂停' : '点任意处播放';
      else els.sub.textContent = '小悟大人的博客';
    }
    if (els.cover) {
      if (els.cover.getAttribute('src') !== (track && track.cover || '')) {
        els.cover.src = (track && track.cover) || '';
      }
      els.cover.alt = title;
    }
  }

  function showTip() {
    if (!els.tip || tipShown) return;
    tipShown = true;
    root.classList.add('has-tip');
    try { sessionStorage.setItem(KEY_TIP, '1'); } catch (e) { /* 忽略 */ }
    window.setTimeout(hideTip, 4200);
  }

  function hideTip() {
    if (root) root.classList.remove('has-tip');
  }

  /* ---------------- 播放控制 ---------------- */

  function ensureAudio() {
    if (audio) return audio;
    var Ctor = audioCtor();
    if (!Ctor) return null;
    audio = new Ctor();
    audio.preload = 'metadata';
    audio.id = 'zhs-music-audio';
    if (track && track.src) audio.src = absolute(track.src);
    root.appendChild(audio);
    wireAudio();
    return audio;
  }

  function rememberTime() {
    if (!audio) return;
    try {
      sessionStorage.setItem(KEY_TIME, JSON.stringify({
        src: track && track.src || '',
        t: audio.currentTime || 0
      }));
    } catch (e) { /* 忽略 */ }
    timeMemorized = true;
  }

  function forgetTime() {
    try { sessionStorage.removeItem(KEY_TIME); } catch (e) { /* 忽略 */ }
    timeMemorized = false;
  }

  function restoreTime() {
    if (!audio || timeMemorized) return;
    timeMemorized = true;
    var raw = null;
    try { raw = sessionStorage.getItem(KEY_TIME); } catch (e) { return; }
    if (!raw) return;
    var mem = null;
    try { mem = JSON.parse(raw); } catch (e) { return; }
    // 只认同一首歌，换歌就不续了
    if (!mem || !mem.src || !track || mem.src !== track.src || !(mem.t > 1)) return;

    var back = function () {
      audio.removeEventListener('loadedmetadata', back);
      try { audio.currentTime = mem.t; } catch (e) { /* 忽略 */ }
      paintProgress();
    };
    if (audio.readyState >= 1) back();
    else audio.addEventListener('loadedmetadata', back);
  }

  /** 开播；返回的 Promise 可能被浏览器以 NotAllowedError 拒绝 */
  function start() {
    var a = ensureAudio();
    if (!a) return Promise.reject(new Error('no audio'));
    rememberTime();          // 先把当前进度记下来，切换 src 前后都能接上
    restoreTime();
    wanted = true;
    setPlaying(true);
    var p = a.play();
    if (!p || typeof p.catch !== 'function') return Promise.resolve();
    return p.catch(function (err) {
      // 被自动播放策略拦住：退回「等下一次交互」
      if (err && err.name === 'NotAllowedError') {
        setPlaying(false);
        wanted = false;
        armGesture();
      } else {
        console.error('[music] 播放失败', err);
      }
    });
  }

  function stopPlaying(remember) {
    wanted = false;
    if (audio) audio.pause();
    setPlaying(false);
    if (remember !== false) rememberTime();
  }

  /** 记成「用户想要」：换页面后继续播 */
  function markOn() {
    state = 'on';
    try { localStorage.setItem(KEY_STATE, 'on'); } catch (e) { /* 忽略 */ }
    if (root) root.classList.remove('is-off');
    paintHook();
    paintMeta();
  }

  function markOff() {
    state = 'off';
    wanted = false;
    try { localStorage.setItem(KEY_STATE, 'off'); } catch (e) { /* 忽略 */ }
    forgetTime();
    if (audio) {
      audio.pause();
      try { audio.removeAttribute('src'); audio.load(); } catch (e) { /* 忽略 */ }
    }
    releaseGesture();
    if (root) {
      root.classList.add('is-off');
      setPlaying(false);
      paintProgress();
      setOpen(false);
    }
    paintHook();
    paintMeta();
  }

  /* ---------------- 用户交互 ---------------- */

  function onBall() {
    if (state === 'off') {
      // 关掉之后球还在，就是给一个反悔的机会：点球 = 重新打开
      state = 'unknown';
      muteByUser = false;
      userPaused = false;
      try { localStorage.removeItem(KEY_STATE); } catch (e) { /* 忽略 */ }
      if (root) root.classList.remove('is-off');
      start().then(markOn);
      return;
    }
    setOpen(!open);
    // 点球就是明确的手势：展开时如果还没在放，直接开
    if (open && audio && audio.paused) {
      userPaused = false;
      try { sessionStorage.removeItem(KEY_PAUSED); } catch (e) { /* 忽略 */ }
      start().then(markOn);
    }
  }

  function togglePlay() {
    if (state === 'off') { state = 'unknown'; }
    if (audio && !audio.paused) {
      // 用户主动按了暂停：之后点页面不再自动开播
      userPaused = true;
      try { sessionStorage.setItem(KEY_PAUSED, '1'); } catch (e) { /* 忽略 */ }
      releaseGesture();
      stopPlaying();
    } else {
      userPaused = false;
      try { sessionStorage.removeItem(KEY_PAUSED); } catch (e) { /* 忽略 */ }
      start().then(markOn);
    }
    paintMeta();
  }

  /** 音量键：静音 / 取消静音（后台没有多曲目，先不做上一个下一个） */
  function toggleMute() {
    var a = ensureAudio();
    if (!a) return;
    a.muted = !a.muted;
    // 用户自己动的音量键：之后不再自动开声
    muteByUser = a.muted;
    paintVolume();
  }

  /** 顶栏入口：展开/收起播放卡片，和点球是同一套逻辑 */
  function toggleFromHook(ev) {
    if (ev) ev.preventDefault();
    if (!root) return;
    onBall();
    paintHook();
  }

  function seekTo(clientX) {
    if (!audio || !els.track) return;
    var r = els.track.getBoundingClientRect();
    if (!r.width) return;
    var p = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    var d = audio.duration;
    if (isFinite(d) && d > 0) {
      audio.currentTime = p * d;
      paintProgress();
    }
  }

  function bind() {
    ball.addEventListener('click', onBall);
    els.play.addEventListener('click', togglePlay);
    els.close.addEventListener('click', function () {
      markOff();
      setOpen(false);
    });
    els.vol.addEventListener('click', toggleMute);
    // 后台目前只有一首歌，上一首/下一首退化成「回到开头」
    els.prev.addEventListener('click', function () {
      if (audio) { audio.currentTime = 0; paintProgress(); }
    });
    els.next.addEventListener('click', function () {
      if (audio) { audio.currentTime = 0; paintProgress(); }
    });

    var dragging = false;
    els.track.addEventListener('pointerdown', function (ev) {
      dragging = true;
      try { els.track.setPointerCapture(ev.pointerId); } catch (e) { /* 忽略 */ }
      seekTo(ev.clientX);
      ev.stopPropagation();
    });
    els.track.addEventListener('pointermove', function (ev) {
      if (dragging) seekTo(ev.clientX);
    });
    els.track.addEventListener('pointerup', function (ev) {
      dragging = false;
      try { els.track.releasePointerCapture(ev.pointerId); } catch (e) { /* 忽略 */ }
    });

    // 点击卡片内部不要把球一起点掉
    panel.addEventListener('click', function (ev) { ev.stopPropagation(); });

    // 点空白处 / Esc 收起。
    // 注意顶栏的音乐入口按钮不在 root 里，得单独放行，否则它刚展开就被这里收掉。
    document.addEventListener('click', function (ev) {
      if (!open || !root) return;
      if (root.contains(ev.target)) return;
      var h = hookEl();
      if (h && h.contains(ev.target)) return;
      setOpen(false);
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && open) setOpen(false);
    });

    // 整页跳转前把进度存下来（局部换页用不上，但刷新/关页面时要续上）
    window.addEventListener('pagehide', rememberTime);
    window.addEventListener('beforeunload', rememberTime);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') rememberTime();
    });
  }

  function wireAudio() {
    audio.addEventListener('play', function () { setPlaying(true); });
    audio.addEventListener('pause', function () { setPlaying(false); });
    audio.addEventListener('timeupdate', paintProgress);
    audio.addEventListener('loadedmetadata', function () {
      paintProgress();
      restoreTime();
    });
    audio.addEventListener('durationchange', paintProgress);
    audio.addEventListener('volumechange', paintVolume);
    audio.addEventListener('ended', function () {
      // 单曲循环：后台只给了一首歌
      if (state === 'on') { audio.currentTime = 0; audio.play().catch(function () {}); }
    });
    audio.addEventListener('error', function () {
      if (!wanted) return;
      wanted = false;
      setPlaying(false);
      if (els.sub) els.sub.textContent = '音频加载失败';
    });
  }

  /* ---------------- 「第一次点击页面」开始播放 ---------------- */

  var GESTURES = ['pointerdown', 'keydown', 'wheel', 'touchstart'];

  function onGesture() {
    if (!armed) return;
    releaseGesture();
    if (state === 'off' || userPaused) return;
    if (audio && !audio.paused) return;
    start().then(markOn);
  }

  function armGesture() {
    if (armed) return;
    armed = true;
    GESTURES.forEach(function (t) {
      document.addEventListener(t, onGesture, { passive: true, once: false });
    });
  }

  function releaseGesture() {
    if (!armed) return;
    armed = false;
    GESTURES.forEach(function (t) { document.removeEventListener(t, onGesture); });
  }

  /* ---------------- 对外接口 ---------------- */

  function apply(music) {
    var src = music && music.src ? String(music.src).trim() : '';
    if (!src) {
      // 后台关掉了音乐：拆掉整个播放器，连 <audio> 都不留
      if (audio) { audio.pause(); }
      if (root) root.remove();
      root = null; panel = null; ball = null; audio = null; els = {};
      open = false;
      track = null;
      releaseGesture();
      paintHook();
      return;
    }

    var changed = !track || track.src !== src;
    track = {
      src: src,
      title: music.title ? String(music.title).trim() : '',
      cover: music.cover ? String(music.cover).trim() : ''
    };

    build();
    root.classList.toggle('is-off', state === 'off');
    paintHook();
    paintMeta();
    paintVolume();

    if (changed) {
      if (audio) {
        audio.src = absolute(src);
        try { audio.load(); } catch (e) { /* 忽略 */ }
      }
      timeMemorized = false;
    }

    root.hidden = false;

    if (state === 'off') {
      // 用户关掉过：什么都不做
      return;
    }

    // 局部换页（router.js）：音频还在放着，什么都不用做
    if (audio && !audio.paused) {
      setPlaying(true);
      return;
    }

    // 进站不播：先把 <audio> 建好（只 load 元数据，不出声），
    // 这样用户一点就能立刻播，不用等网络
    ensureAudio();
    restoreTime();
    setPlaying(false);
    if (userPaused) {
      // 用户主动暂停过：这一趟就不再挂自动开播
      releaseGesture();
    } else {
      armGesture();
      if (!hasTipSeen()) showTip();
    }
  }

  window.ZhsMusic = {
    apply: apply,
    open: function () { setOpen(true); },
    close: function () { setOpen(false); },
    /** 顶栏入口用（index.html 的 onclick="syaudbf()"） */
    toggle: toggleFromHook,
    /** 给后台「保存后刷新」之类的地方用：清掉关闭记忆 */
    reset: function () {
      try { localStorage.removeItem(KEY_STATE); } catch (e) { /* 忽略 */ }
      state = 'unknown';
    }
  };

  // 隐私模式下 localStorage / sessionStorage 会抛异常：上面所有读写都包了 try，
  // 读不到就当「没有记录」，播放本身不依赖存储
})();
