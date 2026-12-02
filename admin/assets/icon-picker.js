/**
 * 「图标」字段的可视化选择器。
 *
 * 起因：后台要在「图标」里填 FontAwesome 类名（fa-brands fa-qq 这种），但类名不好记，
 * 也不容易判断本地这份 6.5.1 免费版里到底有没有某个图标。这里把 ICON_PRESETS 里
 * 确实存在的类名铺成一个网格，搜索 + 点一下直接写回输入框。
 *
 * 数据来自 assets/icon-list.php 输出的 <script type="application/json" id="iconPresets">，
 * 清单是从 css/all.min.css 解析出来的，所以只要能选就一定能显示。
 */
(function () {
  'use strict';

  var dataEl = document.getElementById('iconPresets');
  if (!dataEl) return;

  var DATA;
  try {
    DATA = JSON.parse(dataEl.textContent);
  } catch (e) {
    return;
  }
  var GROUPS = [
    { key: 'brands', label: '品牌' },
    { key: 'solid', label: '图标' }
  ];
  var pinned = DATA.pinned || 24;

  /* ---------- 校验与还原 ---------- */

  /** 把「fa-brands fa-qq」「fa-solid fa-code」「fa-qq」统一成 {style:'fa-brands', name:'fa-qq'} */
  function parseIcon(value) {
    var v = String(value || '').trim();
    if (!v) return null;
    var parts = v.split(/\s+/);
    var style = '';
    for (var i = 0; i < parts.length; i++) {
      if (/^fa-(brands|solid|regular|light|thin|duotone|sharp)$/.test(parts[i])) style = parts[i];
    }
    // 取最后一个 fa-xxx（跳过 Style 名本身）
    var name = '';
    for (var j = 0; j < parts.length; j++) {
      if (/^fa-[a-z0-9-]+$/.test(parts[j]) && !/^fa-(brands|solid|regular|light|thin|duotone|sharp)$/.test(parts[j])) {
        name = parts[j];
      }
    }
    if (!name && /^fa-[a-z0-9-]+$/.test(v)) name = v;
    if (!name) return null;
    return { style: style, name: name };
  }

  var KNOWN = {};
  GROUPS.forEach(function (g) {
    (DATA[g.key] || []).forEach(function (n) { KNOWN[n] = g.key; });
  });

  /** 已存的值 → 完整类名。老数据可能只写了 fa-qq 没写品牌前缀，这里补全 */
  function fullClass(parsed) {
    if (!parsed) return '';
    var group = KNOWN[parsed.name];
    var style = parsed.style;
    if (!style) style = group === 'brands' ? 'fa-brands' : 'fa-solid';
    // fa-regular 只在图标确实属于 solid 族时才有意义（免费版 regular 是 solid 的一个子集别名）
    return (style === 'fa-solid' && group === 'brands' ? 'fa-brands' : style) + ' ' + parsed.name;
  }

  /* ---------- 每个图标字段挂一个选择器 ---------- */

  function buildPicker(input) {
    var wrap = document.createElement('div');
    wrap.className = 'icon-picker';

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'btn-mini icon-picker-btn';
    trigger.title = '打开图标选择器，按名字搜索后点一下填入';
    trigger.innerHTML = '<i class="fa-solid fa-icons"></i> 选图标';

    var panel = document.createElement('div');
    panel.className = 'icon-picker-panel';
    panel.hidden = true;

    var head = document.createElement('div');
    head.className = 'icon-picker-head';
    var search = document.createElement('input');
    search.type = 'search';
    search.className = 'icon-picker-search';
    search.placeholder = '搜索图标名，如 qq / github / 邮件';
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn-mini icon-picker-close';
    closeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    closeBtn.title = '关闭';
    head.appendChild(search);
    head.appendChild(closeBtn);

    var tabs = document.createElement('div');
    tabs.className = 'icon-picker-tabs';
    var tabButtons = {};
    GROUPS.forEach(function (g, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'icon-picker-tab' + (i === 0 ? ' is-on' : '');
      b.textContent = g.label + ' ' + (DATA[g.key] || []).length;
      b.setAttribute('data-group', g.key);
      tabs.appendChild(b);
      tabButtons[g.key] = b;
    });

    var body = document.createElement('div');
    body.className = 'icon-picker-body';

    var foot = document.createElement('div');
    foot.className = 'icon-picker-foot';
    var clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn-mini';
    clearBtn.textContent = '清空';
    var tip = document.createElement('span');
    tip.className = 'icon-picker-tip';
    foot.appendChild(clearBtn);
    foot.appendChild(tip);

    panel.appendChild(head);
    panel.appendChild(tabs);
    panel.appendChild(body);
    panel.appendChild(foot);

    wrap.appendChild(trigger);
    wrap.appendChild(panel);
    input.parentNode.insertBefore(wrap, input.nextSibling);

    var activeGroup = 'brands';
    var keyword = '';

    function matches(name, q) {
      if (!q) return true;
      return name.indexOf(q) >= 0;
    }

    function render() {
      var q = keyword.trim().toLowerCase();
      var list = DATA[activeGroup] || [];
      var hits = [];
      for (var i = 0; i < list.length && hits.length < 400; i++) {
        if (matches(list[i], q)) hits.push(list[i]);
      }
      body.textContent = '';
      if (!hits.length) {
        var empty = document.createElement('p');
        empty.className = 'icon-picker-empty';
        empty.textContent = '没找到「' + keyword + '」这个图标。本地这份是 Font Awesome 6.5.1 免费版，'
          + 'Pro 图标不包含在内；也可以改用图片地址。';
        body.appendChild(empty);
        tip.textContent = '';
        return;
      }
      var frag = document.createDocumentFragment();
      hits.forEach(function (name) {
        var cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'icon-picker-cell';
        cell.title = name;
        var i = document.createElement('i');
        i.className = (activeGroup === 'brands' ? 'fa-brands ' : 'fa-solid ') + name;
        cell.appendChild(i);
        var cap = document.createElement('span');
        cap.textContent = name.replace(/^fa-/, '');
        cell.appendChild(cap);
        cell.addEventListener('click', function () {
          choose(name);
        });
        frag.appendChild(cell);
      });
      body.appendChild(frag);
      tip.textContent = hits.length + ' 个';
    }

    function choose(name) {
      input.value = fullClass({ style: '', name: name });
      input.dispatchEvent(new Event('input', { bubbles: true }));
      close();
    }

    function open() {
      // 打开时定位到当前值所在的组，省得每次都从品牌页翻起
      var cur = parseIcon(input.value);
      if (cur && KNOWN[cur.name]) setGroup(KNOWN[cur.name]);
      panel.hidden = false;
      wrap.classList.add('is-open');
      search.value = '';
      keyword = '';
      render();
      search.focus();
    }

    function close() {
      panel.hidden = true;
      wrap.classList.remove('is-open');
    }

    function setGroup(key) {
      activeGroup = key;
      Object.keys(tabButtons).forEach(function (k) {
        tabButtons[k].classList.toggle('is-on', k === key);
      });
    }

    trigger.addEventListener('click', function () {
      if (panel.hidden) open(); else close();
    });
    closeBtn.addEventListener('click', close);
    clearBtn.addEventListener('click', function () {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      close();
    });
    search.addEventListener('input', function () {
      keyword = search.value;
      render();
    });
    // 回车不提交表单，直接选第一个命中项
    search.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        var first = body.querySelector('.icon-picker-cell');
        if (first) first.click();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
    Object.keys(tabButtons).forEach(function (k) {
      tabButtons[k].addEventListener('click', function () { setGroup(k); render(); });
    });
    // 点面板外面收起
    document.addEventListener('mousedown', function (e) {
      if (!panel.hidden && !wrap.contains(e.target)) close();
    });
  }

  /* ---------- 预览 ---------- */
  // 输入框里填好类名后，旁边实时显示效果；填的是图片地址就显示图片

  function buildPreview(input) {
    var box = document.createElement('span');
    box.className = 'icon-preview';
    input.parentNode.insertBefore(box, input.nextSibling);

    function update() {
      var v = input.value.trim();
      box.textContent = '';
      if (!v) { box.classList.remove('is-empty'); return; }
      if (/^(https?:)?\/\/|^data:image\/|^img\/|\.(svg|png|jpe?g|gif|webp|avif|ico)([?#]|$)/i.test(v)) {
        var img = document.createElement('img');
        img.src = /^(https?:)?\/\/|^data:/i.test(v) ? v : '../' + v.replace(/^\//, '');
        img.alt = '';
        img.onerror = function () { img.remove(); };
        box.appendChild(img);
        return;
      }
      var parsed = parseIcon(v);
      if (!parsed) return;
      var i = document.createElement('i');
      i.className = fullClass(parsed);
      box.appendChild(i);
      if (!KNOWN[parsed.name]) {
        box.classList.add('is-unknown');
        box.title = '本地图标库里没有 ' + parsed.name + '，前台可能显示不出来';
      } else {
        box.classList.remove('is-unknown');
        box.title = '这就是它在网站上的样子';
      }
    }

    update();
    input.addEventListener('input', update);
    input.addEventListener('change', update);
    // 选文件上传时文件名不会进输入框，但媒体库按钮和手动改都会触发 input
    return update;
  }

  function boot() {
    var inputs = document.querySelectorAll('input[type="text"][data-icon-input]');
    for (var i = 0; i < inputs.length; i++) {
      buildPicker(inputs[i]);
      buildPreview(inputs[i]);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();