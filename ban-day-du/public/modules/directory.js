(function () {
  'use strict';
  var hub = window.AlphaHub = window.AlphaHub || {};
  hub.modules = hub.modules || {};
  var esc = function (v) { return hub.escHtml ? hub.escHtml(v) : String(v == null ? '' : v); };
  var toast = function (m, t) { if (hub.toast) hub.toast(m, t); else window.alert(m); };

  var state = { q: '', pb: '', cty: '', khoi: '', tt: 'all', data: null, seq: 0, timer: null, selected: null };
  var root = null;

  function safeTel(v) { return String(v || '').replace(/[^0-9+]/g, ''); }
  function safeEmail(v) { var s = String(v || '').trim(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : ''; }
  function statusKey(p) { return ['lam', 'nghi', 'khac'].indexOf(p.status) >= 0 ? p.status : 'khac'; }
  function initials(name) {
    var parts = String(name || '?').trim().split(/\s+/);
    return (parts.length > 1 ? parts[parts.length - 2][0] + parts[parts.length - 1][0] : parts[0][0] || '?').toUpperCase();
  }
  function avatarHtml(p, lg) {
    var url = '/api/hub/directory/avatar?ma=' + encodeURIComponent(String(p.ma || ''));
    return '<span class="hub-avatar' + (lg ? ' hub-avatar-lg' : '') + '"><span>' + esc(initials(p.ten)) + '</span>' +
      (p.has_anh ? '<img src="' + esc(url) + '" loading="lazy" alt="" onerror="this.remove()">' : '') +
      '<i class="hub-status-dot hub-status-' + esc(statusKey(p)) + '"></i></span>';
  }

  function closeEmployeeView(restoreTab) {
    state.seq++;
    clearTimeout(state.timer);
    state.selected = null;
    if (root) {
      root = null;
      if (hub.unmountInline) hub.unmountInline(restoreTab);
    }
  }

  function renderDetailView(p) {
    if (!root) return;
    state.selected = p;
    var phone = state.data && state.data.show_sdt ? safeTel(p.sdt) : '';
    var email = safeEmail(p.email);
    function row(lbl, val) { return '<div><dt>' + lbl + '</dt><dd>' + esc(val || '—') + '</dd></div>'; }
    root.innerHTML =
      '<div class="hub-head"><div class="hub-head-left">' +
        '<button type="button" class="hub-back" data-dir-back-list>‹ Quay lại danh bạ</button>' +
        '<span class="hub-kicker">Hồ sơ liên hệ</span>' +
        '<h1 class="hub-title">' + esc(p.ten || 'Nhân viên') + '</h1>' +
      '</div></div>' +
      '<div class="hub-card">' +
        '<div class="hub-row" style="margin-bottom:14px">' +
          avatarHtml(p, true) +
          '<div><strong style="font-size:17px;display:block">' + esc(p.ten || 'Nhân viên') + '</strong>' +
          '<div class="hub-sub" style="margin:2px 0 6px">' + esc(p.cd || 'Nhân viên') + ' · ' + esc(p.pb || p.cty || '') + '</div>' +
          '<span class="hub-badge hub-badge-' + statusKey(p) + '">' + esc(p.status_label || '') + '</span></div>' +
        '</div>' +
        '<dl class="hub-detail-list">' +
          row('Mã nhân viên', p.ma) +
          row('Phòng ban', p.pb) +
          row('Khối', p.khoi) +
          row('Công ty', p.cty) +
          row('Quản lý trực tiếp', p.ql_ten || p.ql) +
          (email ? row('Email', email) : '') +
          (phone ? row('Số điện thoại', p.sdt) : '') +
        '</dl>' +
        '<div class="hub-row">' +
          (phone ? '<a class="hub-btn hub-btn-pri" href="tel:' + esc(phone) + '">Gọi điện</a><button type="button" class="hub-btn" data-copy="phone">Sao chép SĐT</button>' : '') +
          (email ? '<a class="hub-btn hub-btn-pri" href="mailto:' + esc(email) + '">Gửi Email</a><button type="button" class="hub-btn" data-copy="email">Sao chép Email</button>' : '') +
        '</div>' +
      '</div>';
    window.scrollTo(0, 0);
  }

  function filterRow(label, key, values) {
    var arr = Array.isArray(values) ? values : [];
    if (!arr.length) return '';
    var sel = state[key] || '';
    return '<label class="hub-filter-select">' +
      '<span class="hub-filter-label">' + esc(label) + '</span>' +
      '<select class="hub-select" data-filter-select="' + esc(key) + '">' +
        '<option value="">Tất cả ' + esc(label.toLowerCase()) + ' (' + arr.length + ')</option>' +
        arr.map(function (v) {
          return '<option value="' + esc(v) + '"' + (sel === String(v) ? ' selected' : '') + '>' + esc(v) + '</option>';
        }).join('') +
      '</select>' +
    '</label>';
  }

  function renderListShell() {
    if (!root) return;
    state.selected = null;
    root.innerHTML =
      '<div class="hub-head"><div class="hub-head-left">' +
        '<button type="button" class="hub-back hub-back-mobile-only" data-dir-close>‹ Quay lại</button>' +
        '<span class="hub-kicker">Alpha Books · People</span>' +
        '<h1 class="hub-title">Danh bạ nội bộ</h1>' +
        '<p class="hub-sub">Tìm đồng nghiệp theo phòng ban và xem trạng thái làm việc hôm nay.</p>' +
      '</div></div>' +
      '<div class="hub-search"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></svg><input type="search" value="' + esc(state.q) + '" placeholder="Tìm tên, mã nhân viên, chức danh..." autocomplete="off"></div>' +
      '<div class="hub-filters"></div>' +
      '<div class="hub-stats"></div>' +
      '<div class="hub-results" aria-live="polite"></div>';
    if (state.data) renderData();
  }

  function renderData() {
    if (!root || state.selected || !state.data) return;
    var f = state.data.filters || {}, counts = state.data.counts || {}, list = Array.isArray(state.data.list) ? state.data.list : [];
    var fEl = root.querySelector('.hub-filters');
    if (fEl) fEl.innerHTML = '<div class="hub-filters-grid">' +
      filterRow('Phòng ban', 'pb', f.pb) +
      filterRow('Khối', 'khoi', f.khoi) +
      ((f.cty && f.cty.length > 1) ? filterRow('Công ty', 'cty', f.cty) : '') +
    '</div>';
    var sEl = root.querySelector('.hub-stats');
    if (sEl) {
      sEl.innerHTML = [['total', 'Tổng'], ['lam', 'Đang làm'], ['nghi', 'Nghỉ phép'], ['khac', 'Chưa chấm công']].map(function (x) {
        var active = state.tt === x[0] || (state.tt === 'all' && x[0] === 'total');
        return '<button type="button" class="hub-stat' + (active ? ' is-active' : '') + '" data-status="' + x[0] + '"><b>' + esc(counts[x[0]] == null ? 0 : counts[x[0]]) + '</b><span>' + x[1] + '</span></button>';
      }).join('');
    }
    var rEl = root.querySelector('.hub-results');
    if (rEl) {
      rEl.innerHTML = list.length
        ? '<div class="hub-grid">' + list.map(function (p, i) {
            return '<button type="button" class="hub-dir-card" data-person="' + i + '">' + avatarHtml(p, false) +
              '<span class="hub-card-body"><strong>' + esc(p.ten || 'Chưa có tên') + '</strong><span>' + esc(p.cd || 'Nhân viên') + '</span><small>' + esc(p.pb || p.cty || '') + '</small></span>' +
              '<span class="hub-badge hub-badge-' + statusKey(p) + '">' + esc(p.status_label || '') + '</span></button>';
          }).join('') + '</div>'
        : '<div class="hub-state"><strong>Không tìm thấy nhân viên</strong><p>Thử từ khóa hoặc bộ lọc khác.</p></div>';
    }
  }

  function load() {
    if (!root) return;
    var seq = ++state.seq;
    var rEl = root.querySelector('.hub-results');
    if (rEl) rEl.innerHTML = '<div class="hub-state"><strong>Đang tải danh bạ…</strong></div>';
    var params = new URLSearchParams({ q: state.q, pb: state.pb, cty: state.cty, khoi: state.khoi, tt: state.tt === 'all' ? '' : state.tt });
    fetch('/api/hub/directory?' + params, { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (data) {
        if (seq !== state.seq || !root || !data.ok) return;
        state.data = data;
        renderData();
      })
      .catch(function () {
        if (seq !== state.seq || !root) return;
        var el = root.querySelector('.hub-results');
        if (el) el.innerHTML = '<div class="hub-state"><strong>Chưa tải được danh bạ</strong><p>Kiểm tra kết nối rồi thử lại.</p><button type="button" class="hub-btn hub-btn-pri" data-retry>Thử lại</button></div>';
      });
  }

  function openEmployeeView() {
    root = hub.mountInline('directory', '');
    if (!root) return;
    renderListShell();
    root.addEventListener('change', function (e) {
      var sel = e.target.closest('[data-filter-select]');
      if (sel) {
        state[sel.dataset.filterSelect] = sel.value;
        load();
      }
    });
    root.addEventListener('input', function (e) {
      if (e.target.matches('.hub-search input')) {
        state.q = e.target.value;
        state.seq++;
        clearTimeout(state.timer);
        state.timer = setTimeout(load, 250);
      }
    });
    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-dir-close]')) { closeEmployeeView(true); return; }
      if (e.target.closest('[data-dir-back-list]')) { renderListShell(); return; }
      var copy = e.target.closest('[data-copy]');
      if (copy && state.selected) {
        var val = copy.dataset.copy === 'phone' ? state.selected.sdt : state.selected.email;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(String(val || '')).then(function () { toast('Đã sao chép.', 'success'); }).catch(function () { toast('Không sao chép được.', 'error'); });
        }
        return;
      }
      var f = e.target.closest('[data-filter]');
      if (f) { state[f.dataset.filter] = f.dataset.value; load(); return; }
      var s = e.target.closest('[data-status]');
      if (s) { state.tt = s.dataset.status === 'total' ? 'all' : s.dataset.status; load(); return; }
      if (e.target.closest('[data-retry]')) { load(); return; }
      var card = e.target.closest('[data-person]');
      if (card && state.data && state.data.list) {
        var person = state.data.list[Number(card.dataset.person)];
        if (person) renderDetailView(person);
      }
    });
    load();
  }

  /* Admin Inline View on /quan-tri (#page) */
  function openAdminConfig() {
    var box = hub.mountAdminInline('directory',
      '<div class="page-head"><div><h1>Danh bạ nội bộ</h1><p>Quản lý quyền hiển thị thông tin liên hệ của nhân viên trên ứng dụng Alpha Hub.</p></div></div>' +
      '<div class="card card-pad"><div class="card-head"><div><h3>Cấu hình quyền riêng tư</h3><p>Quyết định các trường thông tin được phép hiển thị trong Danh bạ.</p></div></div><div id="hub-dir-admin-body"><p class="hub-sub">Đang tải cấu hình…</p></div></div>'
    );
    if (!box) return;
    fetch('/api/qt/hub/directory/config', { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (data) {
        var body = box.querySelector('#hub-dir-admin-body');
        if (!body) return;
        var checked = !!(data.show_sdt || (data.config && data.config.show_sdt));
        body.innerHTML =
          '<div class="hub-stack">' +
            '<label class="hub-switch"><span><strong>Hiển thị số điện thoại cá nhân</strong><br><small class="hub-sub">Cho phép nhân viên xem và bấm gọi số điện thoại đồng nghiệp trong Danh bạ nội bộ.</small></span><input type="checkbox" id="hub-dir-sdt"' + (checked ? ' checked' : '') + '></label>' +
            '<div class="hub-row"><button type="button" class="btn btn-primary" id="hub-dir-save">Lưu cấu hình</button></div>' +
          '</div>';
        body.querySelector('#hub-dir-save').addEventListener('click', function () {
          var btn = this;
          btn.disabled = true; btn.textContent = 'Đang lưu…';
          fetch('/api/qt/hub/directory/config', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ show_sdt: body.querySelector('#hub-dir-sdt').checked })
          }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
            .then(function () { toast('Đã lưu cấu hình Danh bạ.', 'success'); })
            .catch(function () { toast('Không lưu được cấu hình.', 'error'); })
            .finally(function () { btn.disabled = false; btn.textContent = 'Lưu cấu hình'; });
        });
      })
      .catch(function () {
        var body = box.querySelector('#hub-dir-admin-body');
        if (body) body.innerHTML = '<div class="hub-state"><strong>Chưa tải được cấu hình</strong><button type="button" class="btn pri" id="hub-dir-retry">Thử lại</button></div>';
        var r = box.querySelector('#hub-dir-retry');
        if (r) r.addEventListener('click', openAdminConfig);
      });
  }

  hub.modules.directory = { openEmployeeView: openEmployeeView, closeEmployeeView: closeEmployeeView, openAdminConfig: openAdminConfig };
})();
