/* 首页顶部音乐播放控制（已停用）
   ----------------------------------------------------------------------------
   音乐改成了右下角悬浮球，实现全部在 js/music-orb.js：
   旧工具条里的播放键、音柱、<audio> 已经从 index.html 里删掉，
   整段 syaudbf() 逻辑也一起废弃（它绑死的那些节点不存在了）。

   现在顶栏只留一个音乐入口按钮（index.html 的 #musicEntry），
   它 onclick="syaudbf()" 走的就是这里：转手去展开/收起右下角播放卡片。
   保留这个全局名，是为了缓存里的旧页面或外部调用不至于抛 ReferenceError。
   ---------------------------------------------------------------------------- */
if (typeof window.syaudbf !== 'function') {
  window.syaudbf = function (ev) {
    if (!window.ZhsMusic) return;
    if (typeof window.ZhsMusic.toggle === 'function') window.ZhsMusic.toggle(ev);
    else window.ZhsMusic.open();
  };
}

/* 从 MP3 的 ID3 标签里读歌名 / 歌手 / 专辑 / 封面。
   目前没人调用（后台只是直接给一个音频地址），先原样留着备用；
   注意它依赖全局的 ID3 库，那个库并没有随页面一起加载。 */
function showTags(url) {
      var tags = ID3.getAllTags(url);
      console.log(tags);
      document.getElementById('title').textContent = tags.title || "";
      document.getElementById('artist').textContent = tags.artist || "";
      document.getElementById('album').textContent = tags.album || "";

      var image = tags.picture;
      if (image) {
        var base64String = "";
        for (var i = 0; i < image.data.length; i++) {
            base64String += String.fromCharCode(image.data[i]);
        }
        var base64 = "data:" + image.format + ";base64," +
                window.btoa(base64String);
        document.getElementById('picture').setAttribute('src',base64);
      } else {
        document.getElementById('picture').style.display = "none";
      }
    }