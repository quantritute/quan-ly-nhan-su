(function () {
  'use strict';
  var hub = window.AlphaHub = window.AlphaHub || {};
  hub.modules = hub.modules || {};
  var esc = function (v) { return hub.escHtml ? hub.escHtml(v) : String(v == null ? '' : v); };
  var toast = function (m, t) { if (hub.toast) hub.toast(m, t); else window.alert(m); };

  function req(url, method, body) {
    return fetch(url, {
      method: method || 'GET', credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok || !d.ok) throw new Error(d && (d.loi || d.error) || ('HTTP ' + r.status));
        return d;
      });
    });
  }

  function fmtTime(at) {
    if (!at) return '—';
    var d = new Date(at);
    return Number.isFinite(d.getTime()) ? d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
  }

  var RULE_LABEL = {
    kudos_give: 'Tặng Kudos cho đồng nghiệp',
    kudos_recv: 'Nhận Kudos từ đồng nghiệp',
    ontime_streak: 'Đi làm đúng giờ liên tiếp',
    events_checkin: 'Tham gia & check-in sự kiện',
    course_complete: 'Hoàn thành khóa đào tạo',
    manual: 'Quản trị viên trao thủ công'
  };
  function ruleText(b) {
    var base = RULE_LABEL[b.rule_type] || 'Trao thủ công';
    if (b.rule_threshold && Number(b.rule_threshold) > 0) return base + ' (' + b.rule_threshold + ')';
    return base;
  }
  var STATUS_LABEL = {
    pending: { t: 'Chờ duyệt', c: 'hub-badge-nghi' },
    approved: { t: 'Đã duyệt', c: 'hub-badge-new' },
    fulfilled: { t: 'Đã trả quà', c: 'hub-badge-lam' },
    rejected: { t: 'Từ chối (hoàn xu)', c: 'hub-badge-khac' },
    cancelled: { t: 'Đã hủy', c: 'hub-badge-khac' }
  };

  var STYLE_ID = 'hub-rewards-style';
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent =
      '.hrw-summary{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;margin-bottom:14px;border-radius:18px;border:1px solid var(--mline,#EADFD2);background:linear-gradient(135deg,rgba(217,95,24,0.14),rgba(244,120,48,0.04));}' +
      '.hrw-sum-left{display:flex;flex-direction:column;gap:2px;min-width:0;}' +
      '.hrw-sum-label{font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--mmut,#665E55);}' +
      '.hrw-sum-val{font-size:22px;font-weight:800;line-height:1.2;color:var(--m,#D95F18);font-variant-numeric:tabular-nums;}' +
      '.hrw-sum-unit{font-size:13px;font-weight:700;margin-left:3px;}' +
      '.hrw-sum-right{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;font-size:13px;font-weight:600;color:var(--mtx,#1E1B18);text-align:right;}' +
      '.hrw-sum-stat{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;}' +
      '.hrw-sum-dot{color:var(--mmut,#665E55);}' +
      '.hrw-tabs{display:flex;align-items:center;gap:6px;border-bottom:1px solid var(--mline,#EADFD2);margin-bottom:14px;padding-bottom:8px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;}' +
      '.hrw-tabs::-webkit-scrollbar{display:none;}' +
      '.hrw-tabs .hub-tab{white-space:nowrap;flex:0 0 auto;}' +
      '.hrw-chips{display:flex;overflow-x:auto;white-space:nowrap;gap:8px;scrollbar-width:none;-webkit-overflow-scrolling:touch;margin-bottom:14px;padding-bottom:2px;}' +
      '.hrw-chips::-webkit-scrollbar{display:none;}' +
      '.hrw-chip{flex:0 0 auto;padding:6px 13px;border-radius:999px;border:1px solid var(--mline,#EADFD2);background:var(--mcard,#fff);color:var(--mmut,#665E55);font-size:13px;font-weight:600;cursor:pointer;transition:all .15s ease;}' +
      '.hrw-chip:hover{border-color:var(--m,#D95F18);color:var(--mtx,#1E1B18);}' +
      '.hrw-chip.is-active{background:var(--m,#D95F18);border-color:var(--m,#D95F18);color:#fff;}' +
      '.hrw-card{background:var(--mcard,#fff);border:1px solid var(--mline,#EADFD2);border-radius:16px;padding:14px 16px;box-shadow:var(--shadow,0 2px 6px rgba(28,25,23,0.05));}' +
      '.hrw-item-img{width:100%;height:140px;object-fit:cover;border-radius:12px;margin-bottom:2px;background:var(--moff,#F1EFE8);}' +
      '.hrw-btn-muted{background:var(--moff,#F1EFE8);color:var(--mmut,#665E55);border:1px solid var(--mline,#EADFD2);box-shadow:none;}' +
      '@media (max-width:420px){.hrw-summary{padding:12px 14px;}.hrw-sum-val{font-size:19px;}.hrw-sum-right{font-size:12px;gap:5px;}}';
    document.head.appendChild(st);
  }

  var SHOP_CATS = [
    { key: 'all', label: 'Tất cả' },
    { key: 'book', label: 'Sách & Tri thức' },
    { key: 'privilege', label: 'Đặc quyền' },
    { key: 'gift', label: 'Quà tặng' },
    { key: 'experience', label: 'Trải nghiệm' }
  ];

  function matchShopCategory(it, cat) {
    if (!cat || cat === 'all') return true;
    var raw = String(it.loai || '').toLowerCase().trim();
    if (cat === 'book') return raw === 'book' || raw === 'sach' || raw === 'tri_thuc' || raw === 'voucher';
    if (cat === 'privilege') return raw === 'privilege' || raw === 'dac_quyen' || raw === 'perk' || raw === 'nghi';
    if (cat === 'experience') return raw === 'experience' || raw === 'trai_nghiem' || raw === 'event' || raw === 'workshop';
    if (cat === 'gift') return raw === 'gift' || raw === 'qua_tang' || raw === 'merch' || raw === 'other' || (!raw);
    return true;
  }

  /* ==========================================================================
     1. Employee Inline View (/) — ZERO Popups
     ========================================================================== */
  var empRoot = null;

  function closeEmployeeView(restoreTab) {
    if (empRoot) { empRoot = null; if (hub.unmountInline) hub.unmountInline(restoreTab); }
  }

  function renderEmployeeInto(container) {
    if (!container) return;
    ensureStyles();
    var tab = 'shop', shopCat = 'all', balance = null, streak = 0, badgeCount = 0;
    var shopItems = null, gamificationData = null;

    function updateSummaryDom() {
      var balEl = container.querySelector('#hrw-bal');
      var strEl = container.querySelector('#hrw-streak');
      var bdgEl = container.querySelector('#hrw-badges');
      if (balEl) balEl.innerHTML = (balance != null ? esc(balance) : '—') + '<span class="hrw-sum-unit">Xu</span>';
      if (strEl) strEl.textContent = '🔥 Streak ' + streak + ' ngày';
      if (bdgEl) bdgEl.textContent = '🏅 ' + badgeCount + ' huy hiệu';
    }

    function ensureSummaryData() {
      req('/api/hub/gamification/me').then(function (d) {
        gamificationData = d;
        streak = Number(d.streak || 0);
        badgeCount = Array.isArray(d.badges) ? d.badges.length : 0;
        updateSummaryDom();
        if (tab === 'badges') {
          var body = container.querySelector('#hub-r-body');
          if (body) renderBadgesContent(body, d);
        }
      }).catch(function () { /* keep defaults */ });
    }

    function paint() {
      container.innerHTML =
        '<div class="hub-head"><div class="hub-head-left">' +
          '<button type="button" class="hub-back hub-back-mobile-only" data-r-close>‹ Quay lại</button>' +
          '<span class="hub-kicker">Alpha Books · Rewards</span>' +
          '<h1 class="hub-title">Đổi quà &amp; Huy hiệu</h1>' +
        '</div></div>' +
        '<div class="hrw-summary">' +
          '<div class="hrw-sum-left">' +
            '<span class="hrw-sum-label">Số dư Alpha Coin</span>' +
            '<div class="hrw-sum-val" id="hrw-bal">' + (balance != null ? esc(balance) : '—') + '<span class="hrw-sum-unit">Xu</span></div>' +
          '</div>' +
          '<div class="hrw-sum-right">' +
            '<span class="hrw-sum-stat" id="hrw-streak">🔥 Streak ' + esc(streak) + ' ngày</span>' +
            '<span class="hrw-sum-dot">·</span>' +
            '<span class="hrw-sum-stat" id="hrw-badges">🏅 ' + esc(badgeCount) + ' huy hiệu</span>' +
          '</div>' +
        '</div>' +
        '<div class="hrw-tabs" role="tablist">' +
          '<button type="button" role="tab" aria-selected="' + (tab === 'shop') + '" class="hub-tab' + (tab === 'shop' ? ' is-active' : '') + '" data-r-tab="shop">Cửa hàng</button>' +
          '<button type="button" role="tab" aria-selected="' + (tab === 'orders') + '" class="hub-tab' + (tab === 'orders' ? ' is-active' : '') + '" data-r-tab="orders">Quà của tôi</button>' +
          '<button type="button" role="tab" aria-selected="' + (tab === 'badges') + '" class="hub-tab' + (tab === 'badges' ? ' is-active' : '') + '" data-r-tab="badges">Huy hiệu</button>' +
        '</div>' +
        '<div id="hub-r-body"><div class="hub-state">Đang tải…</div></div>';

      container.querySelectorAll('[data-r-close]').forEach(function (b) { b.addEventListener('click', function () { closeEmployeeView(true); }); });
      container.querySelectorAll('[data-r-tab]').forEach(function (b) {
        b.addEventListener('click', function () { tab = b.dataset.rTab; paint(); });
      });

      var body = container.querySelector('#hub-r-body');
      if (tab === 'shop') loadShop(body);
      else if (tab === 'orders') loadOrders(body);
      else loadBadges(body);
    }

    function renderShopGrid(body) {
      var list = (shopItems || []).filter(function (it) { return matchShopCategory(it, shopCat); });
      var chipsHtml =
        '<div class="hrw-chips" role="group" aria-label="Nhóm quà">' +
          SHOP_CATS.map(function (c) {
            return '<button type="button" class="hrw-chip' + (shopCat === c.key ? ' is-active' : '') + '" data-r-cat="' + esc(c.key) + '">' + esc(c.label) + '</button>';
          }).join('') +
        '</div>';

      var gridHtml = list.length ? '<div class="hub-grid">' + list.map(function (it) {
        var out = it.stock !== null && it.stock <= 0;
        var notEnough = !out && balance !== null && balance < Number(it.cost);
        var disabled = out || notEnough;
        var btnLabel = out ? 'Hết hàng' : (notEnough ? 'Không đủ xu' : 'Đổi quà');
        var btnClass = disabled ? 'hub-btn hub-btn-sm hrw-btn-muted' : 'hub-btn hub-btn-sm hub-btn-pri';
        return '<div class="hrw-card hub-stack" style="gap:10px">' +
          (it.img_url ? '<img class="hrw-item-img" src="' + esc(it.img_url) + '" loading="lazy" alt="' + esc(it.ten) + '">' : '') +
          '<div class="hub-row-between" style="align-items:flex-start">' +
            '<strong style="font-size:15px;color:var(--mtx,#1E1B18);flex:1;min-width:0">' + esc(it.ten) + '</strong>' +
            '<span class="hub-badge hub-badge-new">' + esc(it.cost) + ' Xu</span>' +
          '</div>' +
          (it.mo_ta ? '<div class="hub-sub">' + esc(it.mo_ta) + '</div>' : '') +
          '<div class="hub-row-between" style="margin-top:auto;padding-top:4px">' +
            '<small class="hub-sub">' + (it.stock === null ? 'Không giới hạn' : (out ? 'Đã hết hàng' : 'Còn ' + esc(it.stock))) + '</small>' +
            '<button type="button" class="' + btnClass + '" data-redeem="' + esc(it.id) + '" data-name="' + esc(it.ten) + '" data-cost="' + esc(it.cost) + '"' + (disabled ? ' disabled' : '') + '>' + btnLabel + '</button>' +
          '</div>' +
        '</div>';
      }).join('') + '</div>' : '<div class="hub-state"><strong>Không có quà tặng trong nhóm này</strong></div>';

      body.innerHTML = chipsHtml + gridHtml;

      body.querySelectorAll('[data-r-cat]').forEach(function (cBtn) {
        cBtn.addEventListener('click', function () {
          shopCat = cBtn.dataset.rCat;
          renderShopGrid(body);
        });
      });

      body.querySelectorAll('[data-redeem]').forEach(function (b) {
        b.addEventListener('click', function () {
          var note = window.prompt('Ghi chú nhận quà cho "' + b.dataset.name + '" (' + b.dataset.cost + ' Xu) — có thể để trống:', '');
          if (note === null) return;
          b.disabled = true;
          req('/api/hub/rewards/redeem', 'POST', { item_id: b.dataset.redeem, qty: 1, note: note.trim() })
            .then(function () {
              toast('Đã gửi yêu cầu đổi quà!', 'success');
              shopItems = null;
              tab = 'orders';
              paint();
            })
            .catch(function (err) { toast(err.message, 'error'); b.disabled = false; });
        });
      });
    }

    function loadShop(body) {
      if (shopItems) {
        renderShopGrid(body);
        return;
      }
      req('/api/hub/rewards/items').then(function (d) {
        if (d.spend_balance != null) balance = d.spend_balance;
        shopItems = d.list || [];
        updateSummaryDom();
        if (tab === 'shop') renderShopGrid(body);
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được danh sách quà.</div>'; });
    }

    function loadOrders(body) {
      req('/api/hub/rewards/orders').then(function (d) {
        var list = d.list || [];
        body.innerHTML = list.length ? '<div class="hub-stack">' + list.map(function (o) {
          var st = STATUS_LABEL[o.status] || { t: o.status, c: 'hub-badge-khac' };
          return '<div class="hrw-card hub-row-between"><div><strong style="color:var(--mtx,#1E1B18)">' + esc(o.item_ten || o.item_id) + '</strong> × ' + esc(o.qty || 1) +
            '<div class="hub-sub">' + esc(o.total_cost || o.cost) + ' Xu · ' + esc(fmtTime(o.created_at)) + (o.note ? ' · ' + esc(o.note) : '') + '</div></div>' +
            '<span class="hub-badge ' + st.c + '">' + st.t + '</span></div>';
        }).join('') + '</div>' : '<div class="hub-state"><strong>Bạn chưa có đơn đổi quà nào</strong></div>';
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được đơn đổi quà.</div>'; });
    }

    function renderBadgesContent(body, d) {
      var badges = d.badges || [];
      body.innerHTML =
        '<div class="hub-stack">' +
          (badges.length ? '<div class="hub-grid">' + badges.map(function (b) {
            return '<div class="hrw-card hub-row" style="align-items:flex-start">' +
              '<span style="font-size:28px;line-height:1">' + esc(b.icon || '🏅') + '</span>' +
              '<div style="min-width:0;flex:1">' +
                '<strong style="color:var(--mtx,#1E1B18)">' + esc(b.ten || b.name) + '</strong>' +
                (b.mo_ta ? '<div class="hub-sub">' + esc(b.mo_ta) + '</div>' : '') +
                (b.at ? '<small class="hub-sub" style="display:block;margin-top:4px">Đạt được: ' + esc(fmtTime(b.at)) + '</small>' : '') +
              '</div></div>';
          }).join('') + '</div>' : '<div class="hub-state">Chưa có huy hiệu nào được trao.</div>') +
        '</div>';
    }

    function loadBadges(body) {
      if (gamificationData) {
        renderBadgesContent(body, gamificationData);
        return;
      }
      req('/api/hub/gamification/me').then(function (d) {
        gamificationData = d;
        streak = Number(d.streak || 0);
        badgeCount = Array.isArray(d.badges) ? d.badges.length : 0;
        updateSummaryDom();
        if (tab === 'badges') renderBadgesContent(body, d);
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được thông tin huy hiệu.</div>'; });
    }

    paint();
    ensureSummaryData();
  }

  function openEmployeeView() {
    empRoot = hub.mountInline('rewards', '<div class="hub-state">Đang tải Đổi quà &amp; Huy hiệu…</div>');
    if (empRoot) renderEmployeeInto(empRoot);
  }

  /* ==========================================================================
     2. Admin Inline View (/quan-tri #page) — ZERO Popups
     ========================================================================== */
  function openAdminView() {
    var box = hub.mountAdminInline('rewards',
      '<div class="page-head"><div><h1>Đổi quà &amp; Huy hiệu</h1><p>Quản lý danh mục quà tặng đổi bằng Alpha Coin, duyệt đơn đổi quà và quản trị hệ thống huy hiệu.</p></div></div>' +
      '<div class="hub-tabs">' +
        '<button type="button" class="hub-tab is-active" data-ra-tab="orders">Đơn đổi quà</button>' +
        '<button type="button" class="hub-tab" data-ra-tab="items">Danh mục quà tặng</button>' +
        '<button type="button" class="hub-tab" data-ra-tab="badges">Huy hiệu</button>' +
      '</div>' +
      '<div id="hub-ra-body"></div>'
    );
    if (!box) return;
    var body = box.querySelector('#hub-ra-body');

    function renderOrders() {
      body.innerHTML = '<div class="card card-pad"><p class="hub-sub">Đang tải đơn đổi quà…</p></div>';
      req('/api/qt/hub/rewards/orders').then(function (d) {
        var list = d.list || [];
        body.innerHTML = '<div class="card card-pad">' + (list.length
          ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Thời gian</th><th>Nhân viên</th><th>Quà tặng</th><th>Xu</th><th>Trạng thái</th><th>Xử lý</th></tr></thead><tbody>' +
            list.map(function (o) {
              var st = STATUS_LABEL[o.status] || { t: o.status, c: 'hub-badge-khac' };
              return '<tr><td><small>' + esc(fmtTime(o.created_at)) + '</small></td>' +
                '<td><strong>' + esc(o.ten || o.ma) + '</strong> (' + esc(o.ma) + ')</td>' +
                '<td>' + esc(o.item_ten || o.item_id) + ' × ' + esc(o.qty || 1) + (o.note ? '<br><small class="hub-sub">' + esc(o.note) + '</small>' : '') + '</td>' +
                '<td><strong>' + esc(o.total_cost || o.cost) + '</strong></td>' +
                '<td><span class="hub-badge ' + st.c + '">' + st.t + '</span></td>' +
                '<td class="hub-row">' +
                  (o.status === 'pending' ? '<button type="button" class="btn btn-primary sm" data-ord="' + esc(o.id) + '" data-st="approved">Duyệt</button><button type="button" class="btn sm" data-ord="' + esc(o.id) + '" data-st="rejected">Từ chối</button>' : '') +
                  (o.status === 'approved' ? '<button type="button" class="btn btn-primary sm" data-ord="' + esc(o.id) + '" data-st="fulfilled">Đã trả quà</button>' : '') +
                '</td></tr>';
            }).join('') + '</tbody></table></div>'
          : '<div class="hub-state">Chưa có đơn đổi quà nào.</div>') + '</div>';
        body.querySelectorAll('[data-ord]').forEach(function (b) {
          b.addEventListener('click', function () {
            req('/api/qt/hub/rewards/orders/status', 'POST', { id: b.dataset.ord, status: b.dataset.st })
              .then(function () { toast('Đã cập nhật trạng thái đơn.', 'success'); renderOrders(); })
              .catch(function (err) { toast(err.message, 'error'); });
          });
        });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được đơn đổi quà.</div>'; });
    }

    function renderItems() {
      body.innerHTML =
        '<div class="hub-stack">' +
          '<form class="card card-pad hub-stack" id="ra-item-form">' +
            '<div class="card-head"><div><h3>Thêm quà tặng mới</h3></div></div>' +
            '<div class="hub-row">' +
              '<div class="hub-field" style="flex:2;min-width:200px"><label class="hub-label">Tên quà tặng</label><input class="hub-input" name="ten" required placeholder="VD: Voucher sách Alpha Books 100K"></div>' +
              '<div class="hub-field" style="width:140px"><label class="hub-label">Giá Xu</label><input class="hub-input" type="number" name="cost" required min="1" value="100"></div>' +
              '<div class="hub-field" style="width:140px"><label class="hub-label">Tồn kho (trống = ∞)</label><input class="hub-input" type="number" name="stock" min="0" placeholder="Không giới hạn"></div>' +
            '</div>' +
            '<div class="hub-field"><label class="hub-label">Mô tả</label><input class="hub-input" name="mo_ta" placeholder="Điều kiện áp dụng / cách nhận quà"></div>' +
            '<div class="hub-row"><button type="submit" class="btn btn-primary">Thêm quà tặng</button></div>' +
          '</form>' +
          '<div class="card card-pad" id="ra-items-list"><p class="hub-sub">Đang tải danh mục quà…</p></div>' +
        '</div>';

      function loadItems() {
        req('/api/qt/hub/rewards/items').then(function (d) {
          var list = d.list || [];
          body.querySelector('#ra-items-list').innerHTML = list.length
            ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Quà tặng</th><th>Giá Xu</th><th>Tồn kho</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>' +
              list.map(function (it) {
                return '<tr><td><strong>' + esc(it.ten) + '</strong><br><small class="hub-sub">' + esc(it.mo_ta || '') + '</small></td>' +
                  '<td><strong>' + esc(it.cost) + ' Xu</strong></td>' +
                  '<td>' + (it.stock === null ? '∞' : esc(it.stock)) + '</td>' +
                  '<td><span class="hub-badge ' + (it.active ? 'hub-badge-lam' : 'hub-badge-khac') + '">' + (it.active ? 'Đang mở' : 'Đang ẩn') + '</span></td>' +
                  '<td><button type="button" class="btn sm" data-it-toggle="' + esc(it.id) + '" data-act="' + (it.active ? 0 : 1) + '">' + (it.active ? 'Tạm ẩn' : 'Mở bán') + '</button></td></tr>';
              }).join('') + '</tbody></table></div>'
            : '<div class="hub-state">Chưa có quà tặng nào.</div>';
          body.querySelectorAll('[data-it-toggle]').forEach(function (b) {
            b.addEventListener('click', function () {
              req('/api/qt/hub/rewards/items', 'POST', { id: b.dataset.itToggle, active: Number(b.dataset.act) })
                .then(function () { toast('Đã cập nhật quà tặng.', 'success'); loadItems(); })
                .catch(function (err) { toast(err.message, 'error'); });
            });
          });
        }).catch(function () { body.querySelector('#ra-items-list').innerHTML = '<div class="hub-state">Không tải được danh mục.</div>'; });
      }

      body.querySelector('#ra-item-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.currentTarget, btn = f.querySelector('button[type="submit"]');
        btn.disabled = true;
        var stRaw = f.stock.value.trim();
        req('/api/qt/hub/rewards/items', 'POST', {
          ten: f.ten.value.trim(),
          mo_ta: f.mo_ta.value.trim(),
          cost: parseInt(f.cost.value, 10),
          stock: stRaw === '' ? null : parseInt(stRaw, 10),
          loai: 'voucher', active: 1
        }).then(function () { toast('Đã thêm quà tặng.', 'success'); f.reset(); loadItems(); })
          .catch(function (err) { toast(err.message, 'error'); })
          .finally(function () { btn.disabled = false; });
      });
      loadItems();
    }

    function renderBadges() {
      body.innerHTML = '<div class="card card-pad"><p class="hub-sub">Đang tải danh sách huy hiệu…</p></div>';
      req('/api/qt/hub/badges').then(function (d) {
        var list = d.list || [];
        body.innerHTML = '<div class="card card-pad">' + (list.length
          ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Huy hiệu</th><th>Mô tả</th><th>Điều kiện</th><th>Trạng thái</th></tr></thead><tbody>' +
            list.map(function (b) {
              return '<tr><td><strong>' + esc(b.icon || '🏅') + ' ' + esc(b.ten || b.name) + '</strong></td><td>' + esc(b.mo_ta || '—') + '</td><td>' + esc(ruleText(b)) + '</td><td><span class="hub-badge ' + (b.active ? 'hub-badge-lam' : 'hub-badge-khac') + '">' + (b.active ? 'Đang áp dụng' : 'Tạm tắt') + '</span></td></tr>';
            }).join('') + '</tbody></table></div>'
          : '<div class="hub-state">Chưa có huy hiệu nào.</div>') + '</div>';
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được huy hiệu.</div>'; });
    }

    box.querySelector('.hub-tabs').addEventListener('click', function (e) {
      var t = e.target.closest('[data-ra-tab]');
      if (!t) return;
      box.querySelectorAll('[data-ra-tab]').forEach(function (x) { x.classList.toggle('is-active', x === t); });
      if (t.dataset.raTab === 'orders') renderOrders();
      else if (t.dataset.raTab === 'items') renderItems();
      else renderBadges();
    });
    renderOrders();
  }

  function closeAdminView() {
    if (hub.unmountAdminInline) hub.unmountAdminInline();
  }

  hub.modules.rewards = {
    openEmployeeView: openEmployeeView,
    closeEmployeeView: closeEmployeeView,
    renderInto: renderEmployeeInto,
    mountPanel: renderEmployeeInto,
    openAdminView: openAdminView,
    closeAdminView: closeAdminView
  };
})();
