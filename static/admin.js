/* 管理端交互逻辑 */
(function () {
  var ALL_TAGS = [];        // 所有标签名
  var TAG_COUNTS = {};      // 标签名 -> 使用次数
  var currentTag = '';
  var currentQuery = '';
  var currentGroupId = null;

  var MODE_MAP = {
    equal: { label: '平均概率', desc: '组内每一家的中奖概率完全相同' },
    economy: { label: '经济模式', desc: '人均价格越贵，中奖概率越低（需要给每家填人均价格）' },
    custom: { label: '自定义概率', desc: '手动为每一家设置权重，权重越高越容易中' }
  };
  var TAG_EMOJI = { '自助餐': '🍱', '漂亮饭': '🍰', '火锅': '🍲', '烧烤': '🍢', '日料': '🍣', '西餐': '🍝', '川菜': '🌶️', '甜品': '🍨', '咖啡': '☕', '小吃': '🍢' };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function tagEmoji(tags) {
    tags = tags || [];
    for (var i = 0; i < tags.length; i++) if (TAG_EMOJI[tags[i]]) return TAG_EMOJI[tags[i]];
    return '🍽️';
  }
  function tagBadges(tags) {
    return (tags || []).map(function (t) { return '<span class="cat-badge">' + esc(t) + '</span>'; }).join(' ');
  }
  function modeLabel(m) { return (MODE_MAP[m] || {}).label || m; }

  function toast(msg, isErr) {
    var t = document.createElement('div');
    t.className = 'toast' + (isErr ? ' err' : '');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2800);
  }

  async function api(path, opts) {
    opts = opts || {};
    var res = await fetch(path, {
      method: opts.method || (opts.body ? 'POST' : 'GET'),
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    var data = null;
    try { data = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok) throw new Error((data && data.detail) || res.statusText || '请求失败');
    return data;
  }

  function openModal(html) { $('#modalBox').innerHTML = html; $('#modal').hidden = false; }
  function closeModal() { $('#modal').hidden = true; $('#modalBox').innerHTML = ''; }

  // ---------- 导航 ----------
  function bindNav() {
    $$('.nav-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('.nav-btn').forEach(function (x) { x.classList.remove('active'); });
        b.classList.add('active');
        $$('.page').forEach(function (p) { p.hidden = true; });
        $('#page-' + b.dataset.page).hidden = false;
        if (b.dataset.page === 'restaurants') loadRestaurants();
        if (b.dataset.page === 'groups') loadGroups();
        if (b.dataset.page === 'export') loadExportSummary();
      });
    });
  }

  // ---------- 标签 ----------
  async function initTags() {
    var tags = await api('/api/tags');
    ALL_TAGS = tags.map(function (t) { return t.name; });
    TAG_COUNTS = {};
    tags.forEach(function (t) { TAG_COUNTS[t.name] = t.count; });
    renderTagFilter();
  }

  function renderTagFilter() {
    var chips = $('#tagChips');
    var used = ALL_TAGS.filter(function (t) { return TAG_COUNTS[t] > 0; });
    var html = '<button class="chip' + (currentTag === '' ? ' active' : '') + '" data-tag="">全部</button>' +
      used.map(function (t) {
        return '<button class="chip' + (currentTag === t ? ' active' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + ' (' + TAG_COUNTS[t] + ')</button>';
      }).join('');
    chips.innerHTML = html;
    $$('.chip', chips).forEach(function (ch) {
      ch.addEventListener('click', function () {
        currentTag = ch.dataset.tag;
        renderTagFilter();
        loadRestaurants();
      });
    });
  }

  // ---------- 饭店库 ----------
  async function loadRestaurants() {
    try {
      var params = new URLSearchParams();
      if (currentQuery) params.set('q', currentQuery);
      if (currentTag) params.set('tag', currentTag);
      var rows = await api('/api/restaurants?' + params.toString());
      $('#restCount').textContent = '共 ' + rows.length + ' 家饭馆';
      var body = $('#restBody');
      if (!rows.length) {
        body.innerHTML = '<tr><td colspan="5" class="empty-row">还没有饭馆，点右上角「＋ 添加饭馆」开始建立你的美食库吧</td></tr>';
        return;
      }
      body.innerHTML = rows.map(function (r) {
        return '<tr>' +
          '<td>' + esc(r.name) + '</td>' +
          '<td>' + (r.tags && r.tags.length ? tagBadges(r.tags) : '<span style="color:#5f6b84">—</span>') + '</td>' +
          '<td>' + (r.price != null ? '¥' + r.price : '—') + '</td>' +
          '<td>' + esc(r.notes || '') + '</td>' +
          '<td class="op"><button class="link-btn" data-act="edit" data-id="' + r.id + '">编辑</button>' +
          '<button class="link-btn danger" data-act="del" data-id="' + r.id + '">删除</button></td>' +
          '</tr>';
      }).join('');
    } catch (e) { toast(e.message, true); }
  }

  function renderTagChipsHtml(selected) {
    var all = ALL_TAGS.slice();
    selected.forEach(function (t) { if (all.indexOf(t) < 0) all.push(t); });
    return all.map(function (t) {
      var on = selected.indexOf(t) >= 0;
      return '<button type="button" class="tag-chip' + (on ? ' on' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');
  }

  function openRestaurantForm(r) {
    r = r || {};
    var selTags = (r.tags || []).slice();
    var html =
      '<div class="modal-head"><h3>' + (r.id ? '编辑饭馆' : '添加饭馆') + '</h3><button class="modal-close" id="mclose">×</button></div>' +
      '<div class="form-row"><label>名称</label><input id="f-name" value="' + esc(r.name || '') + '" placeholder="例如：海底捞"></div>' +
      '<div class="form-row"><label>标签（可多选，点击切换；可在下方新建）</label>' +
        '<div class="tag-all" id="tp-all">' + renderTagChipsHtml(selTags) + '</div>' +
        '<div class="tag-new"><input id="tp-new" placeholder="新建标签，如「日料」「川菜」"><button type="button" class="sec-btn" id="tp-newbtn">＋ 新建</button></div>' +
      '</div>' +
      '<div class="form-row"><label>人均价格（¥，经济模式按此算概率）</label><input id="f-price" type="number" step="1" min="0" value="' + (r.price != null ? r.price : '') + '" placeholder="例如：100"></div>' +
      '<div class="form-row"><label>备注（可选）</label><textarea id="f-notes" placeholder="地址、招牌菜、备注…">' + esc(r.notes || '') + '</textarea></div>' +
      '<div class="form-actions"><button class="sec-btn" id="fcancel">取消</button><button class="primary" id="fsave">保存</button></div>';
    openModal(html);
    bindRestaurantForm(r, selTags);
  }

  function bindRestaurantForm(r, selTags) {
    $('#mclose').onclick = closeModal;
    $('#fcancel').onclick = closeModal;

    function rerenderChips() { $('#tp-all').innerHTML = renderTagChipsHtml(selTags); }

    $('#tp-all').addEventListener('click', function (e) {
      var b = e.target.closest('.tag-chip');
      if (!b) return;
      var t = b.dataset.tag;
      var i = selTags.indexOf(t);
      if (i >= 0) selTags.splice(i, 1); else selTags.push(t);
      rerenderChips();
    });

    function addNewTag() {
      var v = $('#tp-new').value.trim();
      if (!v) return;
      if (selTags.indexOf(v) < 0) selTags.push(v);
      if (ALL_TAGS.indexOf(v) < 0) ALL_TAGS.push(v);
      $('#tp-new').value = '';
      rerenderChips();
    }
    $('#tp-newbtn').onclick = addNewTag;
    $('#tp-new').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addNewTag(); } });

    $('#fsave').onclick = async function () {
      try {
        var name = $('#f-name').value.trim();
        if (!name) { toast('请填写名称', true); return; }
        var price = $('#f-price').value === '' ? null : Number($('#f-price').value);
        var notes = $('#f-notes').value.trim();
        var body = { name: name, tags: selTags, price: price, notes: notes };
        if (r.id) await api('/api/restaurants/' + r.id, { method: 'PUT', body: body });
        else await api('/api/restaurants', { body: body });
        closeModal();
        toast('已保存');
        await initTags();
        loadRestaurants();
      } catch (e) { toast(e.message, true); }
    };
  }

  // ---------- 美食组 ----------
  async function loadGroups() {
    try {
      var rows = await api('/api/groups');
      $('#groupCount').textContent = '共 ' + rows.length + ' 个美食组（箱子）';
      var grid = $('#groupGrid');
      if (!rows.length) {
        grid.innerHTML = '<div class="empty-row" style="grid-column:1/-1">还没有美食组，点「＋ 新建美食组」创建一个箱子吧</div>';
        return;
      }
      grid.innerHTML = rows.map(function (g) {
        return '<div class="group-card">' +
          '<div class="box">🎁</div>' +
          '<div class="gname">' + esc(g.name) + '</div>' +
          (g.description ? '<div class="gdesc">' + esc(g.description) + '</div>' : '<div class="gdesc"></div>') +
          '<div class="gmeta">' + esc(modeLabel(g.mode)) + ' · ' + g.item_count + ' 家</div>' +
          '<div class="gbtns">' +
          '<button class="sec-btn" data-act="manage" data-id="' + g.id + '">管理</button>' +
          '<button class="sec-btn" data-act="preview" data-id="' + g.id + '">预览</button>' +
          '<button class="sec-btn warn" data-act="del" data-id="' + g.id + '">删除</button>' +
          '</div></div>';
      }).join('');
    } catch (e) { toast(e.message, true); }
  }

  function groupForm() {
    var modeOpts = Object.keys(MODE_MAP).map(function (m) {
      return '<label class="mode-opt"><input type="radio" name="gmode" value="' + m + '"' + (m === 'equal' ? ' checked' : '') + '> <b>' + MODE_MAP[m].label + '</b><div class="d">' + MODE_MAP[m].desc + '</div></label>';
    }).join('');
    return '<div class="modal-head"><h3>新建美食组（箱子）</h3><button class="modal-close" id="mclose">×</button></div>' +
      '<div class="form-row"><label>箱子名称</label><input id="g-name" placeholder="例如：周末聚餐"></div>' +
      '<div class="form-row"><label>说明（可选）</label><input id="g-desc" placeholder="例如：适合四个人一起去"></div>' +
      '<div class="form-row"><label>抽奖概率模式</label>' + modeOpts + '</div>' +
      '<div class="form-actions"><button class="sec-btn" id="gcancel">取消</button><button class="primary" id="gsave">创建</button></div>';
  }

  function bindGroupForm() {
    $('#mclose').onclick = closeModal;
    $('#gcancel').onclick = closeModal;
    $('#gsave').onclick = async function () {
      try {
        var name = $('#g-name').value.trim();
        if (!name) { toast('请填写箱子名称', true); return; }
        var mode = (document.querySelector('input[name="gmode"]:checked') || {}).value || 'equal';
        await api('/api/groups', { body: { name: name, description: $('#g-desc').value.trim(), mode: mode } });
        closeModal();
        toast('已创建，去「管理」里添加饭馆吧');
        loadGroups();
      } catch (e) { toast(e.message, true); }
    };
  }

  async function previewGroup(gid) {
    try {
      var g = await api('/api/groups/' + gid);
      FoodLottery.openCase(g.items, { title: g.name });
    } catch (e) { toast(e.message, true); }
  }

  // ---------- 管理组成员 ----------
  function itemRow(it, mode) {
    var w = '';
    if (mode === 'custom') {
      w = '<input class="weight-in" data-act="weight" data-id="' + it.item_id + '" type="number" step="1" min="1" value="' + (it.custom_weight != null ? it.custom_weight : '') + '" placeholder="权重">';
    }
    return '<div class="item-row">' +
      '<span class="emoji">' + tagEmoji(it.tags) + '</span>' +
      '<span class="iname">' + esc(it.name) + '</span>' +
      '<span class="imeta">' + (it.tags && it.tags.length ? tagBadges(it.tags) : '') + (it.price != null ? ' · ¥' + it.price : '') + '</span>' +
      '<span class="iprob">' + it.probability + '%</span>' +
      w +
      '<span class="spacer"></span>' +
      '<button class="link-btn danger" data-act="rmitem" data-id="' + it.item_id + '">移除</button>' +
      '</div>';
  }

  function renderManage(g) {
    var modeOpts = Object.keys(MODE_MAP).map(function (m) {
      return '<label class="mode-opt"><input type="radio" name="gmode" value="' + m + '"' + (g.mode === m ? ' checked' : '') + '> <b>' + MODE_MAP[m].label + '</b><div class="d">' + MODE_MAP[m].desc + '</div></label>';
    }).join('');
    var itemsHtml = g.items.length ? g.items.map(function (it) { return itemRow(it, g.mode); }).join('') : '<div class="empty-row">还没有成员，从下方饭店库添加吧</div>';
    var html =
      '<div class="modal-head"><h3>管理：' + esc(g.name) + '</h3><button class="modal-close" id="mclose">×</button></div>' +
      '<div class="form-row"><label>箱子名称</label><input id="mg-name" value="' + esc(g.name) + '"></div>' +
      '<div class="form-row"><label>说明（可选）</label><input id="mg-desc" value="' + esc(g.description || '') + '"></div>' +
      '<div class="form-row"><label>抽奖概率模式</label>' + modeOpts + '</div>' +
      '<div class="form-actions"><button class="sec-btn" id="mg-save">保存信息</button><button class="primary" id="mg-preview">🎲 预览开箱</button></div>' +
      '<hr style="border:0;border-top:1px solid #1d2740;margin:18px 0">' +
      '<div class="form-row"><label>组成员（<span id="mg-itemcount">' + g.items.length + '</span> 家）</label><div class="item-list" id="mg-items">' + itemsHtml + '</div></div>' +
      '<div class="form-row"><label>从饭店库添加（可搜索 / 翻找 / 按标签过滤）</label>' +
        '<input id="mg-search" class="search" placeholder="🔍 搜索饭馆名称…" style="width:100%">' +
        '<div class="chips picker-tags" id="mg-tagchips"></div>' +
        '<div class="picker-list" id="mg-picker"></div>' +
      '</div>';
    openModal(html);
    bindManageEvents(g);
  }

  async function loadAndRenderManage(gid) {
    var g = await api('/api/groups/' + gid);
    renderManage(g);
  }

  function bindManageEvents(g) {
    var existing = {};
    g.items.forEach(function (it) { existing[it.id] = true; });
    var pickerQ = '';
    var pickerTag = '';

    function currentMode() { return (document.querySelector('input[name="gmode"]:checked') || {}).value || g.mode; }

    function renderItems() {
      var m = currentMode();
      var itemsHtml = g.items.length ? g.items.map(function (it) { return itemRow(it, m); }).join('') : '<div class="empty-row">还没有成员，从下方饭店库添加吧</div>';
      $('#mg-items').innerHTML = itemsHtml;
      $('#mg-itemcount').textContent = g.items.length;
    }

    function renderPickerTags() {
      var box = $('#mg-tagchips');
      var used = ALL_TAGS.filter(function (t) { return TAG_COUNTS[t] > 0; });
      box.innerHTML = '<button class="chip' + (pickerTag === '' ? ' active' : '') + '" data-tag="">全部</button>' +
        used.map(function (t) {
          return '<button class="chip' + (pickerTag === t ? ' active' : '') + '" data-tag="' + esc(t) + '">' + esc(t) + ' (' + TAG_COUNTS[t] + ')</button>';
        }).join('');
      $$('.chip', box).forEach(function (ch) {
        ch.addEventListener('click', function () { pickerTag = ch.dataset.tag; renderPickerTags(); loadPicker(); });
      });
    }

    async function loadPicker() {
      try {
        var params = new URLSearchParams();
        if (pickerQ) params.set('q', pickerQ);
        if (pickerTag) params.set('tag', pickerTag);
        var rows = await api('/api/restaurants?' + params.toString());
        var box = $('#mg-picker');
        var st = box.scrollTop;
        if (!rows.length) { box.innerHTML = '<div class="empty-row">没有匹配的饭馆</div>'; box.scrollTop = 0; return; }
        box.innerHTML = rows.map(function (r) {
          var added = existing[r.id];
          return '<div class="search-result">' +
            '<span class="emoji">' + tagEmoji(r.tags) + '</span>' +
            '<span class="iname">' + esc(r.name) + '</span>' +
            '<span class="imeta">' + (r.tags && r.tags.length ? tagBadges(r.tags) : '') + (r.price != null ? ' · ¥' + r.price : '') + '</span>' +
            '<span style="flex:1"></span>' +
            (added ? '<span class="iprob">已添加</span>' : '<button class="sec-btn" data-act="additem" data-id="' + r.id + '">添加</button>') +
            '</div>';
        }).join('');
        box.scrollTop = st;
      } catch (e) { toast(e.message, true); }
    }

    async function reloadGroup() {
      var ng = await api('/api/groups/' + g.id);
      g = ng;
      existing = {};
      g.items.forEach(function (it) { existing[it.id] = true; });
    }

    $('#mclose').onclick = closeModal;

    $('#mg-save').onclick = async function () {
      try {
        var name = $('#mg-name').value.trim();
        if (!name) { toast('请填写箱子名称', true); return; }
        var mode = currentMode();
        await api('/api/groups/' + g.id, { method: 'PUT', body: { name: name, description: $('#mg-desc').value.trim(), mode: mode } });
        toast('已保存');
        await reloadGroup();
        renderItems();
      } catch (e) { toast(e.message, true); }
    };

    $('#mg-preview').onclick = function () { FoodLottery.openCase(g.items, { title: g.name }); };

    $('#mg-items').addEventListener('click', async function (e) {
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'rmitem') {
        if (!confirm('确定移除该饭馆吗？')) return;
        try {
          await api('/api/groups/' + g.id + '/items/' + btn.dataset.id, { method: 'DELETE' });
          await reloadGroup();
          renderItems();
          loadPicker();
        } catch (err) { toast(err.message, true); }
      }
    });
    $('#mg-items').addEventListener('change', async function (e) {
      var inp = e.target.closest('[data-act="weight"]');
      if (!inp) return;
      try {
        var w = inp.value === '' ? null : Number(inp.value);
        await api('/api/groups/' + g.id + '/items/' + inp.dataset.id, { method: 'PUT', body: { restaurant_id: 0, weight: w } });
        await reloadGroup();
        renderItems();
      } catch (err) { toast(err.message, true); }
    });

    var timer = null;
    $('#mg-search').addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { pickerQ = $('#mg-search').value.trim(); loadPicker(); }, 250);
    });

    $('#mg-picker').addEventListener('click', async function (e) {
      var btn = e.target.closest('[data-act="additem"]');
      if (!btn) return;
      try {
        await api('/api/groups/' + g.id + '/items', { body: { restaurant_id: Number(btn.dataset.id), weight: null } });
        await reloadGroup();
        renderItems();
        loadPicker();
      } catch (err) { toast(err.message, true); }
    });

    renderPickerTags();
    loadPicker();
  }

  // ---------- 导出 ----------
  async function loadExportSummary() {
    try {
      var groups = await api('/api/groups');
      var rests = await api('/api/restaurants');
      var totalItems = groups.reduce(function (s, g) { return s + g.item_count; }, 0);
      $('#exportSummary').textContent = '当前将打包：' + rests.length + ' 家饭馆 · ' + groups.length + ' 个美食组（共 ' + totalItems + ' 个成员）。';
    } catch (e) { $('#exportSummary').textContent = '统计失败：' + e.message; }
  }

  async function doExport() {
    try {
      var res = await fetch('/api/export');
      if (!res.ok) throw new Error('导出失败');
      var text = await res.text();
      var blob = new Blob([text], { type: 'text/html;charset=utf-8' });
      var a = document.createElement('a');
      var url = URL.createObjectURL(blob);
      a.href = url;
      var d = new Date();
      var pad = function (n) { return (n < 10 ? '0' : '') + n; };
      a.download = '美食开箱-分享-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '.html';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      toast('已生成分享文件，发给朋友即可离线开箱');
    } catch (e) { toast(e.message, true); }
  }

  // ---------- 全局事件 ----------
  function bindGlobal() {
    $('#addRestBtn').onclick = function () { openRestaurantForm({}); };
    $('#addGroupBtn').onclick = function () { openModal(groupForm()); bindGroupForm(); };
    $('#exportBtn').onclick = doExport;

    var searchTimer = null;
    $('#searchInput').addEventListener('input', function () {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () { currentQuery = $('#searchInput').value.trim(); loadRestaurants(); }, 250);
    });

    $('#restBody').addEventListener('click', async function (e) {
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var id = Number(btn.dataset.id);
      if (btn.dataset.act === 'edit') {
        try {
          var rows = await api('/api/restaurants');
          var r = rows.find(function (x) { return x.id === id; });
          openRestaurantForm(r);
        } catch (err) { toast(err.message, true); }
      } else if (btn.dataset.act === 'del') {
        if (!confirm('确定删除该饭馆吗？删除后它也会从所属美食组中移除。')) return;
        try { await api('/api/restaurants/' + id, { method: 'DELETE' }); toast('已删除'); await initTags(); loadRestaurants(); }
        catch (err) { toast(err.message, true); }
      }
    });

    $('#groupGrid').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var id = Number(btn.dataset.id);
      if (btn.dataset.act === 'manage') { currentGroupId = id; loadAndRenderManage(id).catch(function (err) { toast(err.message, true); }); }
      else if (btn.dataset.act === 'preview') { previewGroup(id); }
      else if (btn.dataset.act === 'del') {
        if (!confirm('确定删除这个美食组吗？')) return;
        api('/api/groups/' + id, { method: 'DELETE' }).then(function () { toast('已删除'); loadGroups(); }).catch(function (err) { toast(err.message, true); });
      }
    });

    $('#modal').addEventListener('click', function (e) { if (e.target === $('#modal')) closeModal(); });
  }

  // ---------- 启动 ----------
  async function init() {
    bindNav();
    bindGlobal();
    try {
      await initTags();
      await loadRestaurants();
    } catch (e) {
      toast('初始化失败：' + e.message + '（请确认 MySQL 已启动且 config.py 配置正确）', true);
    }
  }

  init();
})();
