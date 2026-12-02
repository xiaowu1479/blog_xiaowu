/*!
 * 颜色字段增强：原生取色器 + 常用色板 + 实时预览
 * 由 admin/index.php 的 render_field() 在 type=color 字段里输出对应 DOM，
 * 结构：.color-row > input[type=color][data-color-native] + input[data-color-input] + [data-color-clear]
 *       + .color-preview[data-color-preview]
 */
(function () {
  'use strict';

  /* 常用色板：按用途分组，跟站点主题（紫蓝 #749efc / #a78bfa、粉 #f0a0c0）保持协调 */
  var PRESETS = [
    {
      name: '主题色',
      colors: ['#749efc', '#a78bfa', '#f0a0c0', '#67e8f9', '#a0d5ff', '#c4b5fd']
    },
    {
      name: '灰度',
      colors: ['#111827', '#374151', '#6b7280', '#9ca3af', '#d1d5db', '#f3f4f6']
    },
    {
      name: '鲜明',
      colors: ['#ef4444', '#f97316', '#f59e0b', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899']
    },
    {
      name: '柔和',
      colors: ['#fca5a5', '#fdba74', '#fcd34d', '#86efac', '#67e8f9', '#93c5fd', '#c4b5fd', '#f9a8d4']
    }
  ];

  /** #abc / abc / #aabbcc / rgb(...) 统一成 #rrggbb；解析不了返回 '' */
  function normalize(raw) {
    var v = String(raw == null ? '' : raw).trim().toLowerCase();
    if (!v) return '';
    if (v.charAt(0) !== '#') {
      // 允许用户直接粘 6 位十六进制
      if (/^[0-9a-f]{6}$/.test(v)) v = '#' + v;
      else if (/^[0-9a-f]{3}$/.test(v)) v = '#' + v;
      else return '';
    }
    if (/^#[0-9a-f]{6}$/.test(v)) return v;
    if (/^#[0-9a-f]{3}$/.test(v)) {
      return '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    }
    return '';
  }

  /** 在白色背景上算一次对比度，用来决定色块上的示例图标画成黑还是白 */
  function readableOn(hex) {
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    var lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.6 ? '#1f2933' : '#ffffff';
  }

  function make(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  function initOne(row) {
    var text = row.querySelector('[data-color-input]');
    var native = row.querySelector('[data-color-native]');
    var clear = row.querySelector('[data-color-clear]');
    if (!text) return;

    var field = row.closest('.field') || row.parentElement;
    var preview = field && field.querySelector('[data-color-preview]');
    var palette = make('div', 'color-palette');
    var note = make('span', 'color-note');

    /* ---------- 色板 ---------- */
    PRESETS.forEach(function (group) {
      var wrap = make('div', 'color-group');
      wrap.appendChild(make('span', 'color-group__name', group.name));
      var cells = make('div', 'color-group__cells');
      group.colors.forEach(function (hex) {
        var btn = make('button', 'color-cell');
        btn.type = 'button';
        btn.style.background = hex;
        btn.title = hex;
        btn.setAttribute('aria-label', hex);
        btn.addEventListener('click', function () {
          text.value = hex;
          sync(false);
          text.dispatchEvent(new Event('input', { bubbles: true }));
        });
        cells.appendChild(btn);
      });
      wrap.appendChild(cells);
      palette.appendChild(wrap);
    });
    palette.appendChild(note);

    if (preview) {
      preview.textContent = '';
      preview.appendChild(palette);
    }

    /* ---------- 同步：把文本框的值画到取色器和预览上 ---------- */
    function sync(fromNative) {
      var hex = normalize(text.value);
      if (native) {
        // 文本框内容不合法时，取色器保持在上一次的有效值，别跳成黑色
        if (hex) native.value = hex;
      }
      Array.prototype.forEach.call(palette.querySelectorAll('.color-cell'), function (c) {
        c.classList.toggle('is-on', c.title === hex);
      });

      if (!preview) return;
      // 预览区：一个小圆点 + 一行说明，让「这个颜色用在图标上长什么样」一眼可见
      var demo = preview.querySelector('.color-demo');
      if (!demo) {
        demo = make('div', 'color-demo');
        preview.insertBefore(demo, palette);
      }
      demo.textContent = '';
      var chip = make('span', 'color-demo__chip');
      var icon = make('i', 'fa-brands fa-qq');
      if (hex) {
        chip.style.background = hex;
        chip.style.color = readableOn(hex);
        demo.appendChild(chip);
        demo.appendChild(make('span', 'color-demo__text', hex));
        note.textContent = '';
      } else {
        chip.className = 'color-demo__chip is-empty';
        chip.appendChild(icon);
        demo.appendChild(chip);
        demo.appendChild(make('span', 'color-demo__text', '留空：跟随站点主题色'));
        note.textContent = text.value.trim()
          ? '「' + text.value.trim() + '」不是有效颜色，可填 #a0d5ff 或 #0af'
          : '';
        note.className = 'color-note' + (text.value.trim() ? ' is-error' : '');
      }
      if (hex) note.className = 'color-note';
    }

    text.addEventListener('input', function () { sync(false); });
    text.addEventListener('change', function () { sync(false); });

    if (native) {
      native.addEventListener('input', function () {
        text.value = native.value;
        sync(true);
        text.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }

    if (clear) {
      var doClear = function () {
        text.value = '';
        if (native) native.value = '#a0d5ff';
        sync(false);
        text.dispatchEvent(new Event('input', { bubbles: true }));
        text.focus();
      };
      clear.addEventListener('click', doClear);
      clear.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doClear(); }
      });
    }

    sync(false);
  }

  function boot() {
    var rows = document.querySelectorAll('.color-row');
    Array.prototype.forEach.call(rows, initOne);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();