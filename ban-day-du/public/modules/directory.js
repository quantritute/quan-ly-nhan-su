(function () {
  'use strict';
  var hub = window.AlphaHub = window.AlphaHub || {};
  hub.modules = hub.modules || {};
  if (hub.modules.directory) return;
  var state = { q: '', pb: '', cty: '', khoi: '', tt: 'all', data: null, seq: 0, timer: null, selected: null };
  var root, detail, admin, lastFocus;

  function escHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeTel(value) { return String(value || '').replace(/[^0-9+]/g, ''); }
  function safeEmail(value) { var s = String(value || '').trim(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : ''; }
  function notify(message, type) {
    if (window.AlphaUX && typeof window.AlphaUX.toast === 'function') window.AlphaUX.toast(escHtml(message), type || 'info');
    else window.alert(message);
  }
  function initials(name) { var parts = String(name || '?').trim().split(/\s+/); return (parts.length > 1 ? parts[parts.length - 2][0] + parts[parts.length - 1][0] : parts[0][0] || '?').toUpperCase(); }
  function avatar(person, large) {
    var label = escHtml(initials(person.ten));
    var url = '/api/hub/directory/avatar?ma=' + encodeURIComponent(String(person.ma || ''));
    return '<span class="hub-avatar' + (large ? ' hub-avatar-lg' : '') + '"><span class="hub-initials">' + label + '</span>' + (person.has_anh ? '<img src="' + escHtml(url) + '" loading="lazy" alt="" onerror="this.remove()">' : '') + '<i class="hub-status-dot hub-status-' + escHtml(status(person)) + '"></i></span>';
  }
  function status(p) { return ['lam', 'nghi', 'khac'].indexOf(p.status) >= 0 ? p.status : 'khac'; }
  function closeDetail() { if (detail) { detail.remove(); detail = null; } }
  function closeEmployeeView() {
    hub.directoryOpen = false;
    state.seq++;
    clearTimeout(state.timer);
    closeDetail();
    if (root) { root.remove(); root = null; }
    document.querySelectorAll('.nvx-nav [data-hub-directory]').forEach(function (b) { b.classList.remove('on'); b.removeAttribute('aria-current'); });
    if (lastFocus && lastFocus.isConnected) lastFocus.focus();
  }
  function modal(inner, className, close) {
    var el = document.createElement('div');
    el.className = 'hub-modal ' + className;
    el.innerHTML = '<div class="hub-backdrop" data-hub-close></div>' + inner;
    el.addEventListener('click', function (e) { if (e.target.closest('[data-hub-close]')) close(); });
    document.body.appendChild(el);
    return el;
  }
  function filterRow(label, key, values) {
    var selected = state[key];
    var items = [{ value: '', text: 'Tất cả' }].concat((Array.isArray(values) ? values : []).map(function (v) { return { value: String(v), text: String(v) }; }));
    return '<div class="hub-filter-row"><span class="hub-filter-label">' + label + '</span><div class="hub-chips" role="group" aria-label="' + label + '">' + items.map(function (item) {
      return '<button type="button" class="hub-chip' + (selected === item.value ? ' is-active' : '') + '" data-filter="' + key + '" data-value="' + escHtml(item.value) + '" aria-pressed="' + (selected === item.value) + '">' + escHtml(item.text) + '</button>';
    }).join('') + '</div></div>';
  }
  function renderFilters() {
    if (!root || !state.data) return;
    var f = state.data.filters || {};
    root.querySelector('.hub-filters').innerHTML = filterRow('Phòng ban', 'pb', f.pb) + filterRow('Khối', 'khoi', f.khoi) + filterRow('Công ty', 'cty', f.cty);
  }
  function renderResults() {
    if (!root || !state.data) return;
    var data = state.data, counts = data.counts || {}, list = Array.isArray(data.list) ? data.list : [];
    root.querySelector('.hub-stats').innerHTML = [['total', 'Tổng'], ['lam', 'Đang làm'], ['nghi', 'Nghỉ phép'], ['khac', 'Chưa chấm công']].map(function (x) {
      return '<button type="button" data-status="' + x[0] + '" class="hub-stat hub-stat-' + x[0] + (state.tt === x[0] || (state.tt === 'all' && x[0] === 'total') ? ' is-active' : '') + '"><b>' + escHtml(counts[x[0]] == null ? 0 : counts[x[0]]) + '</b><span>' + x[1] + '</span></button>';
    }).join('');
    root.querySelector('.hub-results').innerHTML = list.length ? '<div class="hub-grid">' + list.map(function (p, i) {
      return '<button type="button" class="hub-dir-card" data-person="' + i + '">' + avatar(p, false) + '<span class="hub-card-body"><strong>' + escHtml(p.ten || 'Chưa có tên') + '</strong><span>' + escHtml(p.cd || 'Nhân viên') + '</span><small>' + escHtml(p.pb || p.cty || 'Chưa có phòng ban') + '</small></span><span class="hub-badge hub-badge-' + status(p) + '">' + escHtml(p.status_label || ({ lam: 'Đang làm', nghi: 'Nghỉ phép', khac: 'Chưa chấm công' })[status(p)]) + '</span></button>';
    }).join('') + '</div>' : '<div class="hub-state"><span class="hub-state-icon">⌕</span><strong>Không tìm thấy nhân viên</strong><p>Thử từ khóa hoặc bộ lọc khác.</p></div>';
  }
  function loading() { if (root) root.querySelector('.hub-results').innerHTML = '<div class="hub-grid">' + Array(6).fill('<div class="hub-dir-card hub-skeleton"><span class="hub-skel-avatar"></span><span class="hub-skel-lines"><i></i><i></i><i></i></span></div>').join('') + '</div>'; }
  function load() {
    if (!root) return;
    var seq = ++state.seq;
    loading();
    var params = new URLSearchParams({ q: state.q, pb: state.pb, cty: state.cty, khoi: state.khoi, tt: state.tt === 'all' ? '' : state.tt });
    fetch('/api/hub/directory?' + params, { credentials: 'same-origin' }).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); }).then(function (data) {
      if (seq !== state.seq || !root) return;
      if (!data.ok) throw new Error('API');
      state.data = data;
      renderFilters(); renderResults();
    }).catch(function () {
      if (seq !== state.seq || !root) return;
      root.querySelector('.hub-results').innerHTML = '<div class="hub-state"><span class="hub-state-icon">!</span><strong>Chưa tải được danh bạ</strong><p>Kiểm tra kết nối rồi thử lại.</p><button type="button" class="hub-primary" data-retry>Thử lại</button></div>';
    });
  }
  function detailRow(label, value) { return '<div><dt>' + label + '</dt><dd>' + escHtml(value || '—') + '</dd></div>'; }
  function openDetail(person) {
    closeDetail();
    var phone = state.data.show_sdt ? safeTel(person.sdt) : '';
    var email = safeEmail(person.email);
    detail = modal('<section class="hub-sheet" role="dialog" aria-modal="true" aria-labelledby="hub-person-name"><div class="hub-sheet-handle"></div><button type="button" class="hub-close" data-hub-close aria-label="Đóng">×</button><div class="hub-person-top">' + avatar(person, true) + '<h2 id="hub-person-name">' + escHtml(person.ten || 'Nhân viên') + '</h2><p>' + escHtml(person.cd || 'Nhân viên') + '</p><span class="hub-badge hub-badge-' + status(person) + '">' + escHtml(person.status_label || '') + '</span></div><dl class="hub-detail-list">' + detailRow('Mã nhân viên', person.ma) + detailRow('Phòng ban', person.pb) + detailRow('Khối', person.khoi) + detailRow('Công ty', person.cty) + detailRow('Quản lý trực tiếp', person.ql_ten || person.ql) + (email ? detailRow('Email', email) : '') + (phone ? detailRow('Số điện thoại', person.sdt) : '') + '</dl><div class="hub-actions">' + (phone ? '<a class="hub-primary" href="tel:' + escHtml(phone) + '">Gọi điện</a><button type="button" data-copy="phone">Sao chép SĐT</button>' : '') + (email ? '<a class="hub-primary" href="mailto:' + escHtml(email) + '">Gửi Email</a><button type="button" data-copy="email">Sao chép Email</button>' : '') + '</div></section>', 'hub-detail-modal', closeDetail);
    detail.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-copy]'); if (!btn) return;
      var value = btn.dataset.copy === 'phone' ? person.sdt : email;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(String(value)).then(function () { notify('Đã sao chép.', 'success'); }).catch(function () { notify('Không sao chép được.', 'error'); });
      else notify('Trình duyệt không hỗ trợ sao chép.', 'error');
    });
    detail.querySelector('.hub-close').focus();
  }
  function openEmployeeView() {
    if (root) return;
    hub.directoryOpen = true;
    lastFocus = document.activeElement;
    document.querySelectorAll('.nvx-nav [data-hub-directory]').forEach(function (b) { b.classList.add('on'); b.setAttribute('aria-current', 'page'); });
    root = modal('<section class="hub-view" role="dialog" aria-modal="true" aria-labelledby="hub-title"><header class="hub-view-head"><div><small>ALPHA BOOKS · PEOPLE</small><h1 id="hub-title">Danh bạ nội bộ</h1><p>Tìm đồng nghiệp và xem trạng thái làm việc hôm nay.</p></div><button type="button" class="hub-close" data-hub-close aria-label="Đóng danh bạ">×</button></header><div class="hub-search"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></svg><input type="search" placeholder="Tìm tên, mã nhân viên..." aria-label="Tìm nhân viên" autocomplete="off"></div><div class="hub-filters"></div><div class="hub-stats"></div><div class="hub-results" aria-live="polite"></div></section>', 'hub-directory-modal', closeEmployeeView);
    root.addEventListener('input', function (e) { if (e.target.matches('.hub-search input')) { state.q = e.target.value; state.seq++; clearTimeout(state.timer); state.timer = setTimeout(load, 250); } });
    root.addEventListener('click', function (e) {
      var f = e.target.closest('[data-filter]');
      if (f) { state[f.dataset.filter] = f.dataset.value; load(); return; }
      var s = e.target.closest('[data-status]');
      if (s) { state.tt = s.dataset.status === 'total' ? 'all' : s.dataset.status; load(); return; }
      if (e.target.closest('[data-retry]')) { load(); return; }
      var card = e.target.closest('[data-person]');
      if (card && state.data && state.data.list) openDetail(state.data.list[Number(card.dataset.person)]);
    });
    root.querySelector('.hub-search input').focus();
    load();
  }
  function closeAdmin() { if (admin) { admin.remove(); admin = null; } }
  function openAdminConfig() {
    if (admin) return;
    admin = modal('<section class="hub-admin-panel" role="dialog" aria-modal="true" aria-labelledby="hub-admin-title"><button type="button" class="hub-close" data-hub-close aria-label="Đóng">×</button><small>ALPHA HUB</small><h2 id="hub-admin-title">Cấu hình Danh bạ</h2><p>Quản lý thông tin liên hệ hiển thị cho nhân viên.</p><div class="hub-admin-content"><div class="hub-skeleton-line"></div></div></section>', 'hub-admin-modal', closeAdmin);
    fetch('/api/qt/hub/directory/config', { credentials: 'same-origin' }).then(function (res) { if (!res.ok) throw new Error(); return res.json(); }).then(function (data) {
      if (!admin) return;
      var checked = !!(data.show_sdt || (data.config && data.config.show_sdt));
      admin.querySelector('.hub-admin-content').innerHTML = '<label class="hub-switch-row"><span><strong>Hiển thị số điện thoại</strong><small>Cho phép nhân viên xem và gọi số điện thoại trong Danh bạ.</small></span><input type="checkbox" ' + (checked ? 'checked' : '') + ' aria-label="Hiển thị số điện thoại"></label><div class="hub-admin-footer"><button type="button" class="hub-primary" data-save>Lưu cấu hình</button></div>';
    }).catch(function () { if (admin) admin.querySelector('.hub-admin-content').innerHTML = '<div class="hub-state"><strong>Chưa tải được cấu hình</strong><button type="button" class="hub-primary" data-retry-admin>Thử lại</button></div>'; });
    admin.addEventListener('click', function (e) {
      if (e.target.closest('[data-retry-admin]')) { closeAdmin(); openAdminConfig(); return; }
      var save = e.target.closest('[data-save]'); if (!save) return;
      save.disabled = true; save.textContent = 'Đang lưu…';
      fetch('/api/qt/hub/directory/config', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ show_sdt: admin.querySelector('input[type="checkbox"]').checked }) }).then(function (res) { if (!res.ok) throw new Error(); return res.json(); }).then(function (data) { if (!data.ok) throw new Error(); notify('Đã lưu cấu hình Danh bạ.', 'success'); closeAdmin(); }).catch(function () { notify('Không lưu được cấu hình. Vui lòng thử lại.', 'error'); if (admin) { save.disabled = false; save.textContent = 'Lưu cấu hình'; } });
    });
    admin.querySelector('.hub-close').focus();
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (detail) closeDetail(); else if (admin) closeAdmin(); else if (root) closeEmployeeView(); } });
  hub.modules.directory = { openEmployeeView: openEmployeeView, closeEmployeeView: closeEmployeeView, openAdminConfig: openAdminConfig };
})();
