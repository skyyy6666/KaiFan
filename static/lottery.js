/* 共享开箱引擎：CS:GO 式横向滚动抽奖。
 * 管理端预览与离线分享文件共用此文件（导出时会原样内联进 HTML）。
 * 用法：FoodLottery.openCase(items, {title})
 *   items: [{name, category, price, notes, weight}]
 */
(function () {
  if (window.FoodLottery) return;

  var TAG_EMOJI = { '自助餐': '🍱', '漂亮饭': '🍰', '火锅': '🍲', '烧烤': '🍢', '日料': '🍣', '西餐': '🍝', '川菜': '🌶️', '甜品': '🍨', '咖啡': '☕', '小吃': '🍢' };

  var CSS = [
    '.fl-overlay{position:fixed;inset:0;background:rgba(6,10,18,.94);z-index:9999;display:flex;align-items:center;justify-content:center;padding:12px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#e8eaf0}',
    '.fl-box{width:min(580px,94vw);max-height:96vh;overflow:auto;background:linear-gradient(160deg,#151c2b,#0c1220);border:1px solid #2a3550;border-radius:16px;padding:20px 18px;box-shadow:0 24px 70px rgba(0,0,0,.6)}',
    '.fl-title{text-align:center;font-size:21px;font-weight:700;margin:0 0 4px}',
    '.fl-sub{text-align:center;color:#8b96b0;font-size:12.5px;margin:0 0 16px}',
    '.fl-stage{position:relative;height:150px;overflow:hidden;border-radius:10px;background:radial-gradient(circle at 50% 45%,#101828 0%,#0a0f1a 100%);border:1px solid #25304a}',
    '.fl-track{display:flex;align-items:center;height:100%;will-change:transform}',
    '.fl-cell{flex:0 0 auto;width:112px;margin-right:8px;height:124px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#151f31;border:1px solid #26314d;border-radius:10px;text-align:center;padding:6px}',
    '.fl-cell .e{font-size:30px;line-height:1}',
    '.fl-cell .n{font-size:12px;color:#c7cede;margin-top:6px;max-width:100px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.fl-pointer{position:absolute;top:0;bottom:0;left:50%;width:2px;margin-left:-1px;background:#ffd75e;box-shadow:0 0 12px #ffd75e}',
    '.fl-actions{display:flex;gap:10px;justify-content:center;margin-top:16px}',
    '.fl-btn{appearance:none;border:0;cursor:pointer;border-radius:10px;padding:12px 22px;font-size:15px;font-weight:700;color:#0b0f18;background:linear-gradient(135deg,#ffd75e,#ffb13d);transition:transform .08s,filter .08s}',
    '.fl-btn:active{transform:scale(.96)}',
    '.fl-btn.ghost{background:#1d2740;color:#c7cede;border:1px solid #2a3550}',
    '.fl-result{display:none;margin-top:18px;text-align:center}',
    '.fl-result-card{border-radius:14px;padding:18px 14px;background:#0e1523;border:2px solid #3a4c73;animation:flpop .35s ease}',
    '@keyframes flpop{from{transform:scale(.85);opacity:0}to{transform:scale(1);opacity:1}}',
    '.fl-rarity{font-size:12px;letter-spacing:2px;font-weight:700}',
    '.fl-rname{font-size:24px;font-weight:800;margin:8px 0 4px}',
    '.fl-rmeta{font-size:13px;color:#8b96b0}',
    '.fl-tag{display:inline-block;margin:2px 4px 0 0;padding:2px 9px;border-radius:20px;background:#1d2740;border:1px solid #2a3550;font-size:11.5px;color:#c7cede}',
    '.fl-price{font-size:12.5px;color:#ffd75e;margin-top:6px}',
    '.fl-rnotes{font-size:12.5px;color:#a8b2c6;margin-top:8px;white-space:pre-wrap}',
    '.fl-prob{display:block;font-size:11px;color:#5f6b84;margin-top:6px}'
  ].join('\n');

  function injectStyle() {
    if (document.getElementById('fl-style')) return;
    var s = document.createElement('style');
    s.id = 'fl-style';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function rarityOf(price) {
    price = Number(price);
    if (!isFinite(price) || price <= 0) return { n: '普通', c: '#8b96b0' };
    if (price <= 30) return { n: '消费级', c: '#b0c3d9' };
    if (price <= 60) return { n: '工业级', c: '#5e98d9' };
    if (price <= 100) return { n: '军规级', c: '#4b69ff' };
    if (price <= 200) return { n: '受限', c: '#8847ff' };
    if (price <= 400) return { n: '保密', c: '#d32ce6' };
    if (price <= 800) return { n: '隐秘', c: '#eb4b4b' };
    return { n: '传说', c: '#ffd700' };
  }

  function pickWeighted(list) {
    var total = 0;
    for (var i = 0; i < list.length; i++) total += (list[i].weight > 0 ? list[i].weight : 0);
    var r = Math.random() * total;
    for (var j = 0; j < list.length; j++) {
      r -= (list[j].weight > 0 ? list[j].weight : 0);
      if (r <= 0) return list[j];
    }
    return list[list.length - 1];
  }

  function cellEmoji(item) {
    var tags = item.tags || [];
    for (var i = 0; i < tags.length; i++) if (TAG_EMOJI[tags[i]]) return TAG_EMOJI[tags[i]];
    return '🍽️';
  }

  function openCase(items, opts) {
    opts = opts || {};
    if (!items || !items.length) return;

    injectStyle();

    var overlay = document.createElement('div');
    overlay.className = 'fl-overlay';
    overlay.innerHTML =
      '<div class="fl-box">' +
        '<div class="fl-title">🎁 ' + esc(opts.title || '开箱') + '</div>' +
        '<div class="fl-sub">共 ' + items.length + ' 家 · 点击开箱抽中一家</div>' +
        '<div class="fl-stage"><div class="fl-track"></div><div class="fl-pointer"></div></div>' +
        '<div class="fl-actions">' +
          '<button class="fl-btn" id="fl-open">🔑 开箱</button>' +
          '<button class="fl-btn ghost" id="fl-close">关闭</button>' +
        '</div>' +
        '<div class="fl-result"></div>' +
      '</div>';
    document.body.appendChild(overlay);

    var track = overlay.querySelector('.fl-track');
    var stage = overlay.querySelector('.fl-stage');
    var resultBox = overlay.querySelector('.fl-result');
    var openBtn = overlay.querySelector('#fl-open');
    var REPEAT = 8;

    function buildCells() {
      // 打乱展示顺序，让每次滚动条看起来不一样
      var order = items.slice().sort(function () { return Math.random() - 0.5; });
      track.innerHTML = '';
      for (var r = 0; r < REPEAT; r++) {
        for (var k = 0; k < order.length; k++) {
          var cell = document.createElement('div');
          cell.className = 'fl-cell';
          cell.innerHTML = '<div class="e">' + cellEmoji(order[k]) + '</div>' +
                           '<div class="n">' + esc(order[k].name) + '</div>';
          track.appendChild(cell);
        }
      }
    }

    function spin() {
      var winner = pickWeighted(items);
      buildCells();
      openBtn.style.display = 'none';
      resultBox.style.display = 'none';
      resultBox.innerHTML = '';

      var cells = track.children;
      var step = 120; // 112 宽 + 8 边距
      if (cells.length) {
        var cs = getComputedStyle(cells[0]);
        step = cells[0].offsetWidth + (parseFloat(cs.marginRight) || 0);
      }
      var stageW = stage.clientWidth;
      // 选择第 REPEAT-2 次重复里的中奖卡片作为落点，保证有较长滚动距离
      var land = (REPEAT - 2) * items.length;
      var winnerPos = -1;
      for (var i = 0; i < cells.length; i++) {
        var label = cells[i].querySelector('.n').textContent;
        if (i >= land && winnerPos === -1 && label === winner.name) winnerPos = i;
      }
      if (winnerPos === -1) winnerPos = land;

      var target = winnerPos * step + step / 2 - stageW / 2;
      target += (Math.random() * 30 - 15); // 少量抖动，落点不总在正中
      target = Math.max(0, target);

      track.style.transition = 'none';
      track.style.transform = 'translateX(0)';
      void track.offsetWidth; // 强制回流
      track.style.transition = 'transform 4.6s cubic-bezier(.12,.8,.13,1)';
      track.style.transform = 'translateX(' + (-target) + 'px)';

      var done = false;
      function finish() {
        if (done) return;
        done = true;
        showResult(winner);
      }
      track.addEventListener('transitionend', finish, { once: true });
      setTimeout(finish, 5000); // 兜底
    }

    function showResult(item) {
      var r = rarityOf(item.price);
      var tags = item.tags || [];
      var tagHtml = tags.map(function (t) { return '<span class="fl-tag">' + esc(t) + '</span>'; }).join('');
      var priceHtml = (item.price != null && item.price !== '') ? '<div class="fl-price">人均 ¥' + esc(item.price) + '</div>' : '';
      resultBox.innerHTML =
        '<div class="fl-result-card" style="border-color:' + r.c + '">' +
          '<div class="fl-rarity" style="color:' + r.c + '">' + esc(r.n) + '</div>' +
          '<div class="fl-rname" style="color:' + r.c + '">' + esc(item.name) + '</div>' +
          '<div class="fl-rmeta">' + tagHtml + '</div>' +
          priceHtml +
          (item.notes ? '<div class="fl-rnotes">' + esc(item.notes) + '</div>' : '') +
          '<span class="fl-prob">本次中奖概率 ' + (item.probability != null ? item.probability + '%' : '—') + '</span>' +
        '</div>' +
        '<div class="fl-actions">' +
          '<button class="fl-btn" id="fl-again">🎲 再开一次</button>' +
          '<button class="fl-btn ghost" id="fl-close2">关闭</button>' +
        '</div>';
      resultBox.style.display = 'block';
      resultBox.querySelector('#fl-again').onclick = spin;
      resultBox.querySelector('#fl-close2').onclick = close;
      resultBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function close() {
      overlay.remove();
      if (opts.onClose) opts.onClose();
    }

    openBtn.onclick = spin;
    overlay.querySelector('#fl-close').onclick = close;
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });
  }

  window.FoodLottery = { openCase: openCase, rarityOf: rarityOf };
})();
