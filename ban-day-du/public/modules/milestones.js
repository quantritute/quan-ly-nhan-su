(function () {
  'use strict';
  var hub = window.AlphaHub = window.AlphaHub || {};
  hub.modules = hub.modules || {};
  var esc = function (v) { return hub.escHtml ? hub.escHtml(v) : String(v == null ? '' : v); };
  var toast = function (m, t) { if (hub.toast) hub.toast(m, t); else window.alert(m); };

  var ICONS = ['🎉', '🎂', '💐', '👏', '❤️', '🌟'];
  var META = {
    sinh_nhat: { ico: '🎂', label: 'Sinh nhật', wishes: ['Chúc mừng sinh nhật thật nhiều sức khỏe và niềm vui!', 'Tuổi mới rực rỡ và thành công nhé!', 'Chúc bạn một ngày sinh nhật thật ấm áp!'] },
    ky_niem: { ico: '🏆', label: 'Kỷ niệm gắn bó', wishes: ['Chúc mừng cột mốc gắn bó đáng tự hào cùng Alpha Books!', 'Cảm ơn những đóng góp tuyệt vời của bạn!', 'Chúc bạn tiếp tục bứt phá trên hành trình phía trước!'] },
    nhan_su_moi: { ico: '👋', label: 'Thành viên mới', wishes: ['Chào mừng bạn gia nhập đại gia đình Alpha Books!', 'Chúc bạn khởi đầu thật suôn sẻ và nhiều trải nghiệm hay!', 'Rất vui được đồng hành cùng bạn!'] },
  };

  var root = null, cachedList = [];

  function req(url, method, body) {
    return fetch(url, {
      method: method || 'GET', credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (d) { if (!d || !d.ok) throw new Error(); return d; });
  }

  function cardSub(c) {
    if (c.loai === 'ky_niem' && c.nam) return 'Tròn ' + c.nam + ' năm đồng hành';
    return (META[c.loai] || META.sinh_nhat).label;
  }

  function initials(name) {
    var parts = String(name || 'NV').trim().split(/\s+/);
    return (parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
  }

  function mountHomeBanner(container) {
    if (!container) return;
    req('/api/hub/milestones').then(function (d) {
      cachedList = Array.isArray(d.list) ? d.list : [];
      if (!cachedList.length) { container.innerHTML = ''; return; }
      var shown = cachedList.slice(0, 4);
      container.innerHTML =
        '<section class="hub-ms-card">' +
          '<div class="hub-ms-head">' +
            '<span class="hub-ms-head-title">🎉 Hôm nay có gì vui? (' + cachedList.length + ')</span>' +
            (cachedList.length > 4 ? '<button type="button" class="hub-ms-more" data-ms-open="' + esc(cachedList[0].id) + '">Xem tất cả ›</button>' : '') +
          '</div>' +
          '<div class="hub-ms-list">' + shown.map(function (c) {
            var m = META[c.loai] || META.sinh_nhat;
            var wCount = Array.isArray(c.wishes) ? c.wishes.length : 0;
            var btnText = c.my_wished ? '✓ Đã chúc' + (wCount ? ' (' + wCount + ')' : '') : 'Chúc mừng' + (wCount ? ' (' + wCount + ')' : '');
            return '<div class="hub-ms-row">' +
              '<span class="hub-ms-av" aria-hidden="true">' + esc(initials(c.ten)) + '</span>' +
              '<div class="hub-ms-info">' +
                '<div class="hub-ms-name">' + esc(c.ten || 'Đồng nghiệp') + '</div>' +
                '<div class="hub-ms-meta">' + m.ico + ' ' + esc(cardSub(c)) + ' · ' + esc(c.pb || 'Alpha Books') + '</div>' +
              '</div>' +
              '<button type="button" class="hub-ms-wish-btn' + (c.my_wished ? ' is-done' : '') + '" data-ms-open="' + esc(c.id) + '">' + esc(btnText) + '</button>' +
            '</div>';
          }).join('') + '</div>' +
        '</section>';
      container.onclick = function (e) {
        var btn = e.target.closest('[data-ms-open]');
        if (btn) hub.openEmployee('milestones', btn.dataset.msOpen);
      };
    }).catch(function () {});
  }

  function closeEmployeeView(restoreTab) {
    if (root) { root = null; if (hub.unmountInline) hub.unmountInline(restoreTab); }
  }

  function openEmployeeView(cardId) {
    root = hub.mountInline('milestones', '<div class="hub-state">Đang tải lời chúc…</div>');
    if (!root) return;
    var selectedIcon = '🎉';

    function render(card) {
      if (!root) return;
      if (!card) {
        root.innerHTML = '<div class="hub-head"><div class="hub-head-left"><button type="button" class="hub-back" data-ms-close>‹ Quay lại</button><h1 class="hub-title">Cột mốc chúc mừng</h1></div></div><div class="hub-state">Chưa có cột mốc nào trong 3 ngày gần nhất.</div>';
        return;
      }
      var m = META[card.loai] || META.sinh_nhat;
      var wishes = Array.isArray(card.wishes) ? card.wishes : [];
      root.innerHTML =
        '<div class="hub-head"><div class="hub-head-left">' +
          '<button type="button" class="hub-back" data-ms-close>‹ Quay lại</button>' +
          '<span class="hub-kicker">' + m.ico + ' ' + esc(cardSub(card)) + '</span>' +
          '<h1 class="hub-title">' + esc(card.ten) + '</h1>' +
          '<p class="hub-sub">' + esc(card.pb || 'Alpha Books') + '</p>' +
        '</div></div>' +
        '<div class="hub-stack">' +
          '<form class="hub-card hub-stack" id="hub-ms-form">' +
            '<div class="hub-label">Chọn biểu tượng &amp; câu chúc gợi ý</div>' +
            '<div class="hub-row">' + ICONS.map(function (ic) {
              return '<button type="button" class="hub-chip' + (selectedIcon === ic ? ' is-active' : '') + '" data-ms-ico="' + ic + '">' + ic + '</button>';
            }).join('') + '</div>' +
            '<div class="hub-chips">' + m.wishes.map(function (w) {
              return '<button type="button" class="hub-chip" data-ms-tpl="' + esc(w) + '">' + esc(w) + '</button>';
            }).join('') + '</div>' +
            '<textarea class="hub-textarea" name="nd" maxlength="300" required placeholder="Nhập lời chúc của bạn…"></textarea>' +
            '<div class="hub-row"><button type="submit" class="hub-btn hub-btn-pri">Gửi lời chúc</button></div>' +
          '</form>' +
          '<div class="hub-stack">' +
            (wishes.length ? wishes.map(function (w) {
              return '<div class="hub-comment-item"><div class="hub-row-between"><strong>' + esc(w.icon || '🎉') + ' ' + esc(w.from_ten || w.from_ma) + '</strong></div><p>' + esc(w.nd) + '</p></div>';
            }).join('') : '<div class="hub-state">Hãy là người đầu tiên gửi lời chúc!</div>') +
          '</div>' +
        '</div>';

      root.querySelectorAll('[data-ms-ico]').forEach(function (b) {
        b.addEventListener('click', function () {
          selectedIcon = b.dataset.msIco;
          root.querySelectorAll('[data-ms-ico]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        });
      });
      root.querySelectorAll('[data-ms-tpl]').forEach(function (b) {
        b.addEventListener('click', function () { root.querySelector('#hub-ms-form textarea').value = b.dataset.msTpl; });
      });
      root.querySelector('#hub-ms-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var ta = e.currentTarget.querySelector('textarea'), nd = ta.value.trim(), btn = e.currentTarget.querySelector('button[type="submit"]');
        if (!nd) return;
        btn.disabled = true;
        req('/api/hub/milestones/wish', 'POST', { card_id: card.id, nd: nd, icon: selectedIcon }).then(function (d) {
          toast('Đã gửi lời chúc!', 'success');
          card.wishes = (card.wishes || []).concat([d.wish]);
          card.my_wished = true;
          render(card);
        }).catch(function () { toast('Không gửi được lời chúc.', 'error'); btn.disabled = false; });
      });
    }

    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-ms-close]')) closeEmployeeView(true);
    });

    req('/api/hub/milestones').then(function (d) {
      cachedList = Array.isArray(d.list) ? d.list : [];
      var card = cachedList.find(function (x) { return x.id === cardId; }) || cachedList[0];
      render(card);
    }).catch(function () {
      if (root) root.innerHTML = '<div class="hub-state">Không tải được dữ liệu cột mốc.</div>';
    });
  }

  /* Admin Inline View on /quan-tri (#page) */
  function openAdminView() {
    var range = 'month', pb = '', loai = '';
    var box = hub.mountAdminInline('milestones',
      '<div class="page-head"><div><h1>Cột mốc &amp; Chúc mừng tự động</h1><p>Theo dõi tổng quan Sinh nhật, Kỷ niệm gắn bó và Nhân sự mới theo ngày, tuần, tháng hoặc phòng ban.</p></div></div>' +
      '<div class="hub-tabs"><button type="button" class="hub-tab is-active" data-msa-tab="overview">Tổng quan cột mốc</button><button type="button" class="hub-tab" data-msa-tab="config">Cấu hình tự động</button></div>' +
      '<div id="hub-ms-admin-body"></div>'
    );
    if (!box) return;
    var body = box.querySelector('#hub-ms-admin-body');

    function fmtDate(iso) {
      if (!iso || iso.length < 10) return iso || '—';
      return iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
    }

    function renderOverview() {
      body.innerHTML = '<div class="card card-pad"><p class="hub-sub">Đang tổng hợp danh sách cột mốc…</p></div>';
      req('/api/qt/hub/milestones/overview?' + new URLSearchParams({ range: range, pb: pb, loai: loai })).then(function (d) {
        var s = d.summary || {}, depts = d.departments || [], list = d.list || [];
        body.innerHTML =
          '<div class="hub-stack">' +
            '<div class="card card-pad hub-row-between">' +
              '<div class="hub-row">' +
                '<div class="hub-chips">' +
                  [['day', 'Hôm nay'], ['week', '7 ngày tới'], ['month', 'Trong tháng']].map(function (r) {
                    return '<button type="button" class="hub-chip' + (range === r[0] ? ' is-active' : '') + '" data-ms-range="' + r[0] + '">' + r[1] + '</button>';
                  }).join('') +
                '</div>' +
                '<select class="hub-select" id="ms-ov-pb" style="width:200px"><option value="">Tất cả phòng ban</option>' +
                  depts.map(function (x) { return '<option value="' + esc(x) + '"' + (pb === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') +
                '</select>' +
                '<select class="hub-select" id="ms-ov-loai" style="width:170px">' +
                  '<option value="">Tất cả loại</option>' +
                  '<option value="sinh_nhat"' + (loai === 'sinh_nhat' ? ' selected' : '') + '>🎂 Sinh nhật</option>' +
                  '<option value="ky_niem"' + (loai === 'ky_niem' ? ' selected' : '') + '>🏆 Kỷ niệm gắn bó</option>' +
                  '<option value="nhan_su_moi"' + (loai === 'nhan_su_moi' ? ' selected' : '') + '>👋 Nhân sự mới</option>' +
                '</select>' +
              '</div>' +
              '<button type="button" class="btn btn-primary sm" id="ms-ov-run">Gửi chúc mừng hôm nay</button>' +
            '</div>' +
            '<div class="hub-kpi-grid">' +
              '<div class="hub-kpi"><small>Tổng cột mốc</small><b>' + esc(s.total || 0) + '</b></div>' +
              '<div class="hub-kpi"><small>🎂 Sinh nhật</small><b>' + esc(s.sinh_nhat || 0) + '</b></div>' +
              '<div class="hub-kpi"><small>🏆 Kỷ niệm gắn bó</small><b>' + esc(s.ky_niem || 0) + '</b></div>' +
              '<div class="hub-kpi"><small>👋 Nhân sự mới</small><b>' + esc(s.nhan_su_moi || 0) + '</b></div>' +
            '</div>' +
            '<div class="card card-pad">' + (list.length
              ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Ngày</th><th>Loại cột mốc</th><th>Nhân sự</th><th>Phòng ban</th><th>Chi tiết</th><th>Lời chúc</th></tr></thead><tbody>' +
                list.map(function (it) {
                  var m = META[it.loai] || META.sinh_nhat;
                  return '<tr><td><strong>' + esc(fmtDate(it.ngay)) + '</strong>' + (it.ngay === d.today ? ' <span class="hub-badge hub-badge-new">Hôm nay</span>' : '') + '</td>' +
                    '<td>' + m.ico + ' ' + esc(m.label) + '</td>' +
                    '<td><strong>' + esc(it.ten) + '</strong> <small class="hub-sub">(' + esc(it.ma) + ')</small></td>' +
                    '<td>' + esc(it.pb || '—') + '</td>' +
                    '<td>' + esc(it.detail) + '</td>' +
                    '<td>' + esc(it.wishes || 0) + '</td></tr>';
                }).join('') + '</tbody></table></div>'
              : '<div class="hub-state">Không có cột mốc nào trong khoảng thời gian đã chọn.</div>') +
            '</div>' +
          '</div>';

        body.querySelectorAll('[data-ms-range]').forEach(function (b) {
          b.addEventListener('click', function () { range = b.dataset.msRange; renderOverview(); });
        });
        body.querySelector('#ms-ov-pb').addEventListener('change', function (e) { pb = e.target.value; renderOverview(); });
        body.querySelector('#ms-ov-loai').addEventListener('change', function (e) { loai = e.target.value; renderOverview(); });
        body.querySelector('#ms-ov-run').addEventListener('click', function () {
          var btn = this; btn.disabled = true; btn.textContent = 'Đang quét…';
          req('/api/qt/hub/milestones/run-now', 'POST', {})
            .then(function (r) { toast('Đã tạo ' + (r.created || 0) + ' thẻ chúc mừng cho hôm nay.', 'success'); renderOverview(); })
            .catch(function () { toast('Không thể quét cột mốc.', 'error'); })
            .finally(function () { btn.disabled = false; btn.textContent = 'Gửi chúc mừng hôm nay'; });
        });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được bảng tổng hợp cột mốc.</div>'; });
    }

    function renderConfig() {
      body.innerHTML = '<div class="card card-pad"><p class="hub-sub">Đang tải cấu hình…</p></div>';
      req('/api/qt/hub/milestones/config').then(function (d) {
        var c = d.config || { sinh_nhat: true, ky_niem: true, nhan_su_moi: true, gio: 8, phut: 30, an_sn: [] };
        body.innerHTML =
          '<div class="card card-pad hub-stack">' +
            '<label class="hub-switch"><span><strong>Chúc mừng Sinh nhật</strong><br><small class="hub-sub">Tự tạo thẻ chúc mừng khi đến ngày sinh trong hồ sơ nhân sự.</small></span><input type="checkbox" id="ms-sn"' + (c.sinh_nhat ? ' checked' : '') + '></label>' +
            '<label class="hub-switch"><span><strong>Kỷ niệm ngày gắn bó (1 năm, 2 năm, ...)</strong><br><small class="hub-sub">Tính từ ngày vào làm chính thức của nhân sự.</small></span><input type="checkbox" id="ms-kn"' + (c.ky_niem ? ' checked' : '') + '></label>' +
            '<label class="hub-switch"><span><strong>Chào đón nhân sự mới</strong><br><small class="hub-sub">Hiển thị thẻ chào mừng nhân sự gia nhập trong 3 ngày đầu.</small></span><input type="checkbox" id="ms-new"' + (c.nhan_su_moi ? ' checked' : '') + '></label>' +
            '<div class="hub-row">' +
              '<div class="hub-field" style="width:120px"><label class="hub-label">Giờ gửi (VN)</label><input class="hub-input" type="number" id="ms-gio" min="0" max="23" value="' + esc(c.gio) + '"></div>' +
              '<div class="hub-field" style="width:120px"><label class="hub-label">Phút</label><input class="hub-input" type="number" id="ms-phut" min="0" max="59" value="' + esc(c.phut) + '"></div>' +
            '</div>' +
            '<div class="hub-field"><label class="hub-label">Danh sách Mã NV ẩn sinh nhật (cách nhau bởi dấu phẩy)</label><input class="hub-input" id="ms-an" value="' + esc((c.an_sn || []).join(', ')) + '" placeholder="VD: AB005, AB012"></div>' +
            '<div class="hub-row"><button type="button" class="btn btn-primary" id="ms-save">Lưu cấu hình</button></div>' +
          '</div>';
        body.querySelector('#ms-save').addEventListener('click', function () {
          var btn = this; btn.disabled = true;
          req('/api/qt/hub/milestones/config', 'POST', {
            sinh_nhat: body.querySelector('#ms-sn').checked,
            ky_niem: body.querySelector('#ms-kn').checked,
            nhan_su_moi: body.querySelector('#ms-new').checked,
            gio: parseInt(body.querySelector('#ms-gio').value, 10) || 8,
            phut: parseInt(body.querySelector('#ms-phut').value, 10) || 30,
            an_sn: body.querySelector('#ms-an').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean)
          }).then(function () { toast('Đã lưu cấu hình Cột mốc.', 'success'); })
            .catch(function () { toast('Không lưu được cấu hình.', 'error'); })
            .finally(function () { btn.disabled = false; });
        });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được cấu hình cột mốc.</div>'; });
    }

    box.querySelector('.hub-tabs').addEventListener('click', function (e) {
      var t = e.target.closest('[data-msa-tab]');
      if (!t) return;
      box.querySelectorAll('[data-msa-tab]').forEach(function (x) { x.classList.toggle('is-active', x === t); });
      if (t.dataset.msaTab === 'overview') renderOverview(); else renderConfig();
    });
    renderOverview();
  }

  hub.modules.milestones = { mountHomeBanner: mountHomeBanner, openEmployeeView: openEmployeeView, closeEmployeeView: closeEmployeeView, openAdminView: openAdminView };
})();
