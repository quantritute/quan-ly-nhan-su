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

  /* ==========================================================================
     1. Employee Inline View (/) — ZERO Popups
     ========================================================================== */
  var empRoot = null;

  function closeEmployeeView(restoreTab) {
    if (empRoot) { empRoot = null; if (hub.unmountInline) hub.unmountInline(restoreTab); }
  }

  function mountPanel(container) {
    if (!container) return;
    var tab = 'events', scope = 'upcoming', clubId = '', clubsCache = [];

    function paint() {
      container.innerHTML =
        '<div class="hub-tabs">' +
          '<button type="button" class="hub-tab' + (tab === 'events' ? ' is-active' : '') + '" data-e-tab="events">Sự kiện</button>' +
          '<button type="button" class="hub-tab' + (tab === 'clubs' ? ' is-active' : '') + '" data-e-tab="clubs">Câu lạc bộ</button>' +
        '</div>' +
        '<div id="hub-e-body"><div class="hub-state">Đang tải…</div></div>';

      container.querySelectorAll('[data-e-tab]').forEach(function (b) {
        b.addEventListener('click', function () { tab = b.dataset.eTab; paint(); });
      });

      var body = container.querySelector('#hub-e-body');
      if (tab === 'events') renderEventsView(body); else loadClubs(body);
    }

    function renderEventsView(body) {
      var filterStyle = 'border-radius:12px;background:var(--mcard,var(--bg-surface,#fff));border:1px solid var(--mline,var(--border-subtle,#EADFD2));color:var(--mtx,var(--text-primary,#1C1917));font-size:13.5px;font-weight:600;padding:9px 12px;';
      body.innerHTML =
        '<div class="hub-stack" style="gap:12px">' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">' +
            '<select class="hub-select" data-e-scope aria-label="Lọc theo trạng thái sự kiện" style="' + filterStyle + '">' +
              '<option value="upcoming"' + (scope === 'upcoming' ? ' selected' : '') + '>Sắp tới</option>' +
              '<option value="mine"' + (scope === 'mine' ? ' selected' : '') + '>Của tôi</option>' +
              '<option value="past"' + (scope === 'past' ? ' selected' : '') + '>Đã qua</option>' +
            '</select>' +
            '<select class="hub-select" data-e-club aria-label="Lọc theo câu lạc bộ" style="' + filterStyle + '">' +
              '<option value="">Tất cả CLB</option>' +
              clubsCache.map(function (c) {
                return '<option value="' + esc(c.id) + '"' + (clubId === String(c.id) ? ' selected' : '') + '>' + esc(c.ten) + '</option>';
              }).join('') +
            '</select>' +
          '</div>' +
          '<div id="hub-e-list"><div class="hub-state">Đang tải danh sách sự kiện…</div></div>' +
        '</div>';

      var scopeSel = body.querySelector('[data-e-scope]');
      var clubSel = body.querySelector('[data-e-club]');
      var listEl = body.querySelector('#hub-e-list');

      scopeSel.addEventListener('change', function () { scope = scopeSel.value; loadEventsList(listEl); });
      clubSel.addEventListener('change', function () { clubId = clubSel.value; loadEventsList(listEl); });

      if (!clubsCache.length) {
        req('/api/hub/clubs').then(function (d) {
          clubsCache = d.list || [];
          if (!clubSel.isConnected) return;
          clubSel.innerHTML = '<option value="">Tất cả CLB</option>' + clubsCache.map(function (c) {
            return '<option value="' + esc(c.id) + '"' + (clubId === String(c.id) ? ' selected' : '') + '>' + esc(c.ten) + '</option>';
          }).join('');
        }).catch(function () {});
      }
      loadEventsList(listEl);
    }

    function loadEventsList(listEl) {
      var qs = new URLSearchParams({ scope: scope });
      if (clubId) qs.set('club_id', clubId);
      req('/api/hub/events?' + qs.toString()).then(function (d) {
        var list = d.list || [];
        var cardCss = 'background:var(--mcard,var(--bg-surface,#fff));border:1px solid var(--mline,var(--border-subtle,#EADFD2));border-radius:16px;padding:14px 16px;';
        var metaBadgeCss = 'display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:600;background:var(--moff,var(--bg-surface-subtle,#FAF5EE));border:1px solid var(--mline,var(--border-subtle,#EADFD2));color:var(--mmut,var(--text-muted,#6E6259));';
        listEl.innerHTML = list.length ? '<div class="hub-stack" style="gap:12px">' + list.map(function (ev) {
          var joined = ev.my_status === 'going' || ev.my_status === 'waitlist' || ev.my_status === 'checked_in';
          var checkedIn = ev.my_status === 'checked_in' || Boolean(ev.my_checked_in);
          var seatsText = (ev.going_count || 0) + (ev.capacity > 0 ? '/' + ev.capacity + ' chỗ' : ' người');
          return '<article class="hub-stack" style="' + cardCss + 'gap:10px">' +
            (ev.anh_url ? '<img src="' + esc(ev.anh_url) + '" loading="lazy" alt="' + esc(ev.tieu_de) + '" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:12px;display:block;background:var(--moff,var(--bg-surface-subtle,#FAF5EE))">' : '') +
            '<div class="hub-row-between" style="align-items:flex-start">' +
              '<strong style="font-size:15px;line-height:1.35;color:var(--mtx,var(--text-primary,#1C1917))">' + esc(ev.tieu_de) + '</strong>' +
              (ev.bonus_coins ? '<span style="flex-shrink:0;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:var(--alpha-orange-soft,#FDECE1);color:var(--m,#D95F18);border:1px solid var(--mline,var(--border-subtle,#EADFD2))">+' + esc(ev.bonus_coins) + ' Xu</span>' : '') +
            '</div>' +
            '<div class="hub-row" style="gap:6px">' +
              '<span style="' + metaBadgeCss + '">🕒 ' + esc(fmtTime(ev.start_at)) + '</span>' +
              (ev.dia_diem ? '<span style="' + metaBadgeCss + '">📍 ' + esc(ev.dia_diem) + '</span>' : '') +
              '<span style="' + metaBadgeCss + '">👥 ' + esc(seatsText) + '</span>' +
              (ev.club_ten ? '<span style="' + metaBadgeCss + ';color:var(--mtx,var(--text-primary,#1C1917))">🏷️ ' + esc(ev.club_ten) + '</span>' : '') +
            '</div>' +
            (ev.mo_ta ? '<div class="hub-feed-body" style="color:var(--mmut,var(--text-muted,#6E6259));font-size:13.5px;line-height:1.5">' + esc(ev.mo_ta) + '</div>' : '') +
            '<div class="hub-row" style="gap:8px;padding-top:2px">' +
              '<button type="button" class="hub-btn hub-btn-sm ' + (joined ? '' : 'hub-btn-pri') + '" style="border-radius:999px;padding:0 14px" data-rsvp="' + esc(ev.id) + '" data-act="' + (joined ? 'cancel' : 'join') + '">' + (joined ? 'Hủy đăng ký' : 'Đăng ký tham gia') + '</button>' +
              (joined && !checkedIn ? '<button type="button" class="hub-btn hub-btn-sm hub-btn-pri" style="border-radius:999px;padding:0 14px" data-checkin="' + esc(ev.id) + '">Check-in bằng mã</button>' : '') +
              (checkedIn ? '<span class="hub-badge hub-badge-lam">✓ Đã check-in</span>' : '') +
            '</div>' +
          '</article>';
        }).join('') + '</div>' : '<div class="hub-state"><strong>Chưa có sự kiện nào phù hợp</strong><p>Thử đổi bộ lọc để xem các hoạt động khác.</p></div>';

        listEl.querySelectorAll('[data-rsvp]').forEach(function (b) {
          b.addEventListener('click', function () {
            req('/api/hub/events/rsvp', 'POST', { event_id: b.dataset.rsvp, action: b.dataset.act })
              .then(function () { toast(b.dataset.act === 'join' ? 'Đã đăng ký sự kiện!' : 'Đã hủy đăng ký.', 'success'); loadEventsList(listEl); })
              .catch(function (err) { toast(err.message, 'error'); });
          });
        });
        listEl.querySelectorAll('[data-checkin]').forEach(function (b) {
          b.addEventListener('click', function () {
            var code = window.prompt('Nhập mã Check-in sự kiện (6 ký tự từ BTC):', '');
            if (!code) return;
            req('/api/hub/events/checkin', 'POST', { event_id: b.dataset.checkin, code: code.trim().toUpperCase() })
              .then(function () { toast('Check-in thành công!', 'success'); loadEventsList(listEl); })
              .catch(function (err) { toast(err.message, 'error'); });
          });
        });
      }).catch(function () { listEl.innerHTML = '<div class="hub-state">Không tải được danh sách sự kiện.</div>'; });
    }

    function loadClubs(body) {
      req('/api/hub/clubs').then(function (d) {
        var list = d.list || [];
        clubsCache = list;
        var cardCss = 'background:var(--mcard,var(--bg-surface,#fff));border:1px solid var(--mline,var(--border-subtle,#EADFD2));border-radius:16px;padding:14px 16px;';
        body.innerHTML = list.length ? '<div class="hub-grid" style="gap:12px">' + list.map(function (c) {
          var isMember = Boolean(c.joined || c.is_member);
          return '<article class="hub-stack" style="' + cardCss + 'gap:10px">' +
            (c.anh_url ? '<img src="' + esc(c.anh_url) + '" loading="lazy" alt="' + esc(c.ten) + '" style="width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:12px;display:block;background:var(--moff,var(--bg-surface-subtle,#FAF5EE))">' : '') +
            '<div class="hub-row-between" style="align-items:flex-start">' +
              '<strong style="font-size:15px;color:var(--mtx,var(--text-primary,#1C1917))">' + esc(c.ten) + '</strong>' +
              '<span class="hub-badge hub-badge-khac" style="background:var(--moff,var(--bg-surface-subtle,#FAF5EE));border-color:var(--mline,var(--border-subtle,#EADFD2));color:var(--mmut,var(--text-muted,#6E6259))">' + esc(c.member_count || 0) + ' thành viên</span>' +
            '</div>' +
            (c.lich_sinh_hoat ? '<div style="font-size:12.5px;color:var(--mmut,var(--text-muted,#6E6259))">🗓️ ' + esc(c.lich_sinh_hoat) + '</div>' : '') +
            (c.mo_ta ? '<div class="hub-sub" style="color:var(--mmut,var(--text-muted,#6E6259));font-size:13.5px;line-height:1.5">' + esc(c.mo_ta) + '</div>' : '') +
            '<div class="hub-row"><button type="button" class="hub-btn hub-btn-sm ' + (isMember ? '' : 'hub-btn-pri') + '" style="border-radius:999px;padding:0 14px" data-club="' + esc(c.id) + '" data-join="' + (isMember ? '0' : '1') + '">' + (isMember ? 'Rời CLB' : 'Tham gia CLB') + '</button></div>' +
          '</article>';
        }).join('') + '</div>' : '<div class="hub-state"><strong>Chưa có Câu lạc bộ nào</strong></div>';

        body.querySelectorAll('[data-club]').forEach(function (b) {
          b.addEventListener('click', function () {
            req('/api/hub/clubs/membership', 'POST', { club_id: b.dataset.club, action: b.dataset.join === '1' ? 'join' : 'leave' })
              .then(function () { toast(b.dataset.join === '1' ? 'Đã tham gia CLB!' : 'Đã rời CLB.', 'success'); loadClubs(body); })
              .catch(function (err) { toast(err.message, 'error'); });
          });
        });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được danh sách CLB.</div>'; });
    }

    paint();
  }

  function renderEmployeeInto(container) {
    mountPanel(container);
  }

  function openEmployeeView() {
    empRoot = hub.mountInline('events', '<div class="hub-state">Đang tải Sự kiện &amp; CLB…</div>');
    if (!empRoot) return;
    empRoot.innerHTML =
      '<div class="hub-head"><div class="hub-head-left">' +
        '<button type="button" class="hub-back hub-back-mobile-only" data-e-close>‹ Quay lại</button>' +
        '<span class="hub-kicker">Alpha Books · Community</span>' +
        '<h1 class="hub-title">Sự kiện &amp; Câu lạc bộ</h1>' +
        '<p class="hub-sub">Đăng ký tham gia hoạt động nội bộ, check-in nhận Xu và kết nối các Câu lạc bộ.</p>' +
      '</div></div>' +
      '<div id="hub-e-panel"><div class="hub-state">Đang tải…</div></div>';
    empRoot.querySelectorAll('[data-e-close]').forEach(function (b) {
      b.addEventListener('click', function () { closeEmployeeView(true); });
    });
    mountPanel(empRoot.querySelector('#hub-e-panel'));
  }

  /* ==========================================================================
     2. Admin Inline View (/quan-tri #page) — ZERO Popups
     ========================================================================== */
  function openAdminView() {
    var box = hub.mountAdminInline('events',
      '<div class="page-head"><div><h1>Sự kiện &amp; Câu lạc bộ</h1><p>Tổ chức sự kiện nội bộ, phát hành mã QR check-in, xuất danh sách tham dự và quản lý Câu lạc bộ.</p></div></div>' +
      '<div class="hub-tabs">' +
        '<button type="button" class="hub-tab is-active" data-ea-tab="events">Quản lý Sự kiện</button>' +
        '<button type="button" class="hub-tab" data-ea-tab="clubs">Quản lý Câu lạc bộ</button>' +
      '</div>' +
      '<div id="hub-ea-body"></div>'
    );
    if (!box) return;
    var body = box.querySelector('#hub-ea-body');

    function renderEvents() {
      body.innerHTML =
        '<div class="hub-stack">' +
          '<form class="card card-pad hub-stack" id="ea-ev-form">' +
            '<div class="card-head"><div><h3>Tạo sự kiện mới</h3></div></div>' +
            '<div class="hub-row">' +
              '<div class="hub-field" style="flex:2;min-width:220px"><label class="hub-label">Tên sự kiện</label><input class="hub-input" name="tieu_de" required placeholder="VD: Workshop Chia sẻ Sách hay Tháng 12"></div>' +
              '<div class="hub-field" style="flex:1;min-width:180px"><label class="hub-label">Địa điểm</label><input class="hub-input" name="dia_diem" placeholder="VP Hà Nội / Online"></div>' +
            '</div>' +
            '<div class="hub-row">' +
              '<div class="hub-field" style="flex:1;min-width:190px"><label class="hub-label">Bắt đầu</label><input class="hub-input" type="datetime-local" name="start_at" required></div>' +
              '<div class="hub-field" style="flex:1;min-width:190px"><label class="hub-label">Kết thúc</label><input class="hub-input" type="datetime-local" name="end_at" required></div>' +
              '<div class="hub-field" style="width:140px"><label class="hub-label">Thưởng Xu check-in</label><input class="hub-input" type="number" name="bonus_coins" min="0" value="10"></div>' +
            '</div>' +
            '<div class="hub-field"><label class="hub-label">Mô tả sự kiện</label><textarea class="hub-textarea" name="mo_ta" placeholder="Nội dung chương trình…"></textarea></div>' +
            '<div class="hub-row"><button type="submit" class="btn btn-primary">Tạo sự kiện</button></div>' +
          '</form>' +
          '<div class="card card-pad" id="ea-ev-list"><p class="hub-sub">Đang tải danh sách sự kiện…</p></div>' +
          '<div id="ea-ev-detail"></div>' +
        '</div>';

      function loadList() {
        req('/api/hub/events?all=1').then(function (d) {
          var list = d.list || [];
          body.querySelector('#ea-ev-list').innerHTML = list.length
            ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Sự kiện</th><th>Thời gian</th><th>Địa điểm</th><th>Xu</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>' +
              list.map(function (ev) {
                return '<tr><td><strong>' + esc(ev.tieu_de) + '</strong></td>' +
                  '<td><small>' + esc(fmtTime(ev.start_at)) + '</small></td>' +
                  '<td>' + esc(ev.dia_diem || '—') + '</td>' +
                  '<td>+' + esc(ev.bonus_coins || 0) + '</td>' +
                  '<td><span class="hub-badge ' + (ev.status === 'open' ? 'hub-badge-lam' : 'hub-badge-khac') + '">' + (ev.status === 'open' ? 'Đang mở' : ev.status === 'closed' ? 'Đã đóng' : 'Đã hủy') + '</span></td>' +
                  '<td class="hub-row">' +
                    '<button type="button" class="btn sm" data-ev-qr="' + esc(ev.id) + '">Mã QR</button>' +
                    '<button type="button" class="btn sm" data-ev-att="' + esc(ev.id) + '">Tham dự</button>' +
                    '<a class="btn sm" href="/api/qt/hub/events/attendees?id=' + encodeURIComponent(ev.id) + '&format=csv" target="_blank">CSV</a>' +
                  '</td></tr>';
              }).join('') + '</tbody></table></div>'
            : '<div class="hub-state">Chưa có sự kiện nào.</div>';

          body.querySelectorAll('[data-ev-qr]').forEach(function (b) {
            b.addEventListener('click', function () {
              req('/api/qt/hub/events/qr?id=' + encodeURIComponent(b.dataset.evQr)).then(function (q) {
                body.querySelector('#ea-ev-detail').innerHTML =
                  '<div class="card card-pad hub-row"><div style="width:180px;background:#fff;padding:10px;border-radius:12px">' + q.qr_svg + '</div>' +
                  '<div><h3 style="margin:0 0 6px">' + esc(q.tieu_de) + '</h3><p class="hub-sub">Mã Check-in thủ công: <strong style="font-size:18px;letter-spacing:2px">' + esc(q.checkin_code) + '</strong></p></div></div>';
              }).catch(function (err) { toast(err.message, 'error'); });
            });
          });
          body.querySelectorAll('[data-ev-att]').forEach(function (b) {
            b.addEventListener('click', function () {
              req('/api/qt/hub/events/attendees?id=' + encodeURIComponent(b.dataset.evAtt)).then(function (a) {
                var rows = a.list || [];
                body.querySelector('#ea-ev-detail').innerHTML =
                  '<div class="card card-pad"><h3 style="margin:0 0 10px;font-size:15px">Danh sách đăng ký &amp; Check-in (' + rows.length + ')</h3>' +
                  (rows.length ? '<table class="hub-table"><thead><tr><th>Nhân viên</th><th>Phòng ban</th><th>Trạng thái</th><th>Check-in</th></tr></thead><tbody>' +
                    rows.map(function (r) { return '<tr><td>' + esc(r.ten || r.ma) + ' (' + esc(r.ma) + ')</td><td>' + esc(r.pb || '—') + '</td><td>' + (r.status === 'checked_in' ? 'Đã check-in' : r.status === 'going' ? 'Đã đăng ký' : 'Đã hủy') + '</td><td>' + esc(fmtTime(r.checked_in_at)) + '</td></tr>'; }).join('') +
                  '</tbody></table>' : '<p class="hub-sub">Chưa có ai đăng ký.</p>') + '</div>';
              }).catch(function (err) { toast(err.message, 'error'); });
            });
          });
        }).catch(function () { body.querySelector('#ea-ev-list').innerHTML = '<div class="hub-state">Không tải được sự kiện.</div>'; });
      }

      body.querySelector('#ea-ev-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.currentTarget, btn = f.querySelector('button[type="submit"]');
        var sAt = Date.parse(f.start_at.value), eAt = Date.parse(f.end_at.value);
        if (!Number.isFinite(sAt) || !Number.isFinite(eAt) || eAt <= sAt) { toast('Thời gian kết thúc phải sau thời gian bắt đầu.', 'warning'); return; }
        btn.disabled = true;
        req('/api/qt/hub/events', 'POST', {
          tieu_de: f.tieu_de.value.trim(), mo_ta: f.mo_ta.value.trim(),
          dia_diem: f.dia_diem.value.trim(), start_at: sAt, end_at: eAt,
          bonus_coins: parseInt(f.bonus_coins.value, 10) || 0, loai: 'event', status: 'open'
        }).then(function () { toast('Đã tạo sự kiện.', 'success'); f.reset(); loadList(); })
          .catch(function (err) { toast(err.message, 'error'); })
          .finally(function () { btn.disabled = false; });
      });
      loadList();
    }

    function renderClubs() {
      body.innerHTML =
        '<div class="hub-stack">' +
          '<form class="card card-pad hub-stack" id="ea-cl-form">' +
            '<div class="card-head"><div><h3>Tạo Câu lạc bộ mới</h3></div></div>' +
            '<div class="hub-field"><label class="hub-label">Tên Câu lạc bộ</label><input class="hub-input" name="ten" required placeholder="VD: CLB Đọc sách Alpha Books"></div>' +
            '<div class="hub-field"><label class="hub-label">Mô tả</label><input class="hub-input" name="mo_ta" placeholder="Hoạt động định kỳ, đối tượng tham gia…"></div>' +
            '<div class="hub-row"><button type="submit" class="btn btn-primary">Tạo CLB</button></div>' +
          '</form>' +
          '<div class="card card-pad" id="ea-cl-list"><p class="hub-sub">Đang tải danh sách CLB…</p></div>' +
        '</div>';

      function loadClubs() {
        req('/api/hub/clubs?all=1').then(function (d) {
          var list = d.list || [];
          body.querySelector('#ea-cl-list').innerHTML = list.length
            ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Câu lạc bộ</th><th>Mô tả</th><th>Thành viên</th><th>Trạng thái</th></tr></thead><tbody>' +
              list.map(function (c) {
                return '<tr><td><strong>' + esc(c.ten) + '</strong></td><td>' + esc(c.mo_ta || '—') + '</td><td>' + esc(c.member_count || 0) + '</td><td><span class="hub-badge ' + (c.active ? 'hub-badge-lam' : 'hub-badge-khac') + '">' + (c.active ? 'Hoạt động' : 'Tạm dừng') + '</span></td></tr>';
              }).join('') + '</tbody></table></div>'
            : '<div class="hub-state">Chưa có CLB nào.</div>';
        }).catch(function () { body.querySelector('#ea-cl-list').innerHTML = '<div class="hub-state">Không tải được CLB.</div>'; });
      }

      body.querySelector('#ea-cl-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.currentTarget, btn = f.querySelector('button[type="submit"]');
        btn.disabled = true;
        req('/api/qt/hub/clubs', 'POST', { ten: f.ten.value.trim(), mo_ta: f.mo_ta.value.trim(), active: 1 })
          .then(function () { toast('Đã tạo Câu lạc bộ.', 'success'); f.reset(); loadClubs(); })
          .catch(function (err) { toast(err.message, 'error'); })
          .finally(function () { btn.disabled = false; });
      });
      loadClubs();
    }

    box.querySelector('.hub-tabs').addEventListener('click', function (e) {
      var t = e.target.closest('[data-ea-tab]');
      if (!t) return;
      box.querySelectorAll('[data-ea-tab]').forEach(function (x) { x.classList.toggle('is-active', x === t); });
      if (t.dataset.eaTab === 'events') renderEvents(); else renderClubs();
    });
    renderEvents();
  }

  hub.modules.events = {
    openEmployeeView: openEmployeeView,
    closeEmployeeView: closeEmployeeView,
    mountPanel: mountPanel,
    renderInto: renderEmployeeInto,
    openAdminView: openAdminView
  };
})();
