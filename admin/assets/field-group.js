/**
 * 按「分组」下拉的当前值，只显示该分组真正生效的字段。
 *
 * 起因：后台「社交图标」的 social 分组走 FontAwesome 类名渲染，quick 分组走图片渲染，
 * 两个输入框同时摆在表单里，用户很容易填错那个不生效的（social 组上传图片后前台没反应）。
 *
 * 用法：表单上加两个属性即可，由 admin/index.php 的 ICON_GROUP_RULES 输出。
 *   data-field-group="grp"                                  依赖的分组字段名
 *   data-field-hide='{"social":["img"],"quick":["icon"]}'   分组值 → 要隐藏的字段名
 *
 * 隐藏只是 display:none，输入框和值都还在 DOM 里，切分组不会丢数据，
 * 提交时也照常带上——切回原来的分组就能看到之前填的内容。
 */
(function () {
  'use strict';

  function init(form) {
    var groupName = form.getAttribute('data-field-group');
    var hideMap;
    try {
      hideMap = JSON.parse(form.getAttribute('data-field-hide') || '{}');
    } catch (e) {
      return; // 配置写坏了就原样显示，不影响保存
    }
    if (!groupName || !hideMap) return;

    var groupEl = form.querySelector('[name="' + groupName + '"]');
    if (!groupEl) return;

    // 所有受规则管的字段名（去重）
    var managed = [];
    Object.keys(hideMap).forEach(function (g) {
      (hideMap[g] || []).forEach(function (k) {
        if (managed.indexOf(k) < 0) managed.push(k);
      });
    });

    function apply() {
      var hide = hideMap[groupEl.value] || [];
      managed.forEach(function (key) {
        var field = form.querySelector('[data-field="' + key + '"]');
        if (!field) return;
        field.hidden = hide.indexOf(key) >= 0;
      });
    }

    // 首次按当前值套用；之后跟着下拉变化
    apply();
    groupEl.addEventListener('change', apply);
  }

  function boot() {
    var forms = document.querySelectorAll('form[data-field-group]');
    for (var i = 0; i < forms.length; i++) init(forms[i]);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();