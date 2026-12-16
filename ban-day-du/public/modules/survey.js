(function () {
  'use strict';
  var hub = window.AlphaHub = window.AlphaHub || {};
  hub.modules = hub.modules || {};
  var esc = function (v) { return hub.escHtml ? hub.escHtml(v) : String(v == null ? '' : v); };
  var toast = function (m, t) { if (hub.toast) hub.toast(m, t); else window.alert(m); };

  var root = null;

  function req(url, method, body) {
    return fetch(url, {
      method: method || 'GET', credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (d) { if (!r.ok || !d.ok) throw new Error(d && d.loi || 'Lỗi'); return d; }); });
  }

  function mountHomeBanner() { /* Không hiển thị banner Khảo sát trên Trang chủ */ }

  function mountHomeNotification(taskHost) {
    if (!taskHost || taskHost.querySelector('[data-sv-task]')) return;
    req('/api/hub/surveys').then(function (d) {
      if (!taskHost.isConnected || taskHost.querySelector('[data-sv-task]')) return;
      var pending = (d.list || []).filter(function (s) { return !s.da_lam; });
      if (!pending.length) return;
      var first = pending[0];
      var emptyBox = taskHost.querySelector('.nvx-empty');
      if (emptyBox) emptyBox.remove();
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nvx-task';
      btn.setAttribute('data-sv-task', first.id);
      btn.innerHTML =
        '<span class="ti warn"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg></span>' +
        '<span class="tx"><b>' + esc(first.tieu_de) + '</b><small>' + (first.an_danh ? 'Ẩn danh 100% · ' : '') + 'Khảo sát nhanh (~30 giây)</small></span>' +
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m9 18 6-6-6-6"/></svg>';
      btn.addEventListener('click', function () { hub.openEmployee('survey', first.id); });
      taskHost.appendChild(btn);
    }).catch(function () {});
  }

  function closeEmployeeView(restoreTab) {
    if (root) { root = null; if (hub.unmountInline) hub.unmountInline(restoreTab); }
  }

  function openEmployeeView(targetId) {
    root = hub.mountInline('survey', '<div class="hub-state">Đang tải khảo sát…</div>');
    if (!root) return;
    var surveys = [], current = null, selectedEnps = null, ans = {};

    function renderForm(s) {
      current = s; selectedEnps = null; ans = {};
      var qs = Array.isArray(s.cau_hoi) ? s.cau_hoi : [];
      root.innerHTML =
        '<div class="hub-head"><div class="hub-head-left">' +
          '<button type="button" class="hub-back" data-sv-back>‹ Danh sách khảo sát</button>' +
          '<span class="hub-kicker">' + (s.an_danh ? '🔒 Ẩn danh 100%' : 'Khảo sát nội bộ') + '</span>' +
          '<h1 class="hub-title">' + esc(s.tieu_de) + '</h1>' +
          (s.mo_ta ? '<p class="hub-sub">' + esc(s.mo_ta) + '</p>' : '') +
        '</div></div>' +
        '<form class="hub-stack" id="hub-sv-form">' +
          '<div class="hub-card">' +
            '<div class="hub-label">Trên thang 0–10, mức độ bạn sẵn sàng giới thiệu Alpha Books là nơi làm việc tốt?</div>' +
            '<div class="hub-enps-grid">' + Array.from({ length: 11 }, function (_, n) {
              var cls = n <= 6 ? 'is-det' : n <= 8 ? 'is-pas' : 'is-pro';
              return '<button type="button" class="hub-enps-btn ' + cls + '" data-enps="' + n + '">' + n + '</button>';
            }).join('') + '</div>' +
          '</div>' +
          qs.map(function (q, idx) {
            var title = typeof q === 'string' ? q : q.cau_hoi;
            var type = typeof q === 'string' ? 'text' : q.type;
            if (type === 'rating') {
              var min = q.min == null ? 1 : q.min, max = q.max == null ? 5 : q.max;
              var btns = [];
              for (var r = min; r <= max; r++) btns.push('<button type="button" class="hub-chip" data-q="' + idx + '" data-val="' + r + '">★ ' + r + '</button>');
              return '<div class="hub-card hub-stack"><div class="hub-label">' + (idx + 1) + '. ' + esc(title) + '</div><div class="hub-row">' + btns.join('') + '</div></div>';
            }
            if (type === 'single' && Array.isArray(q.options)) {
              return '<div class="hub-card hub-stack"><div class="hub-label">' + (idx + 1) + '. ' + esc(title) + '</div><div class="hub-row">' +
                q.options.map(function (o, oi) { return '<button type="button" class="hub-chip" data-q="' + idx + '" data-val="' + oi + '">' + esc(o) + '</button>'; }).join('') +
              '</div></div>';
            }
            return '<div class="hub-card hub-stack"><div class="hub-label">' + (idx + 1) + '. ' + esc(title) + '</div><input class="hub-input" data-q-text="' + idx + '" placeholder="Nhập câu trả lời…"></div>';
          }).join('') +
          '<div class="hub-card hub-field"><label class="hub-label">Góp ý thêm (tùy chọn)</label><textarea class="hub-textarea" name="gop_y" maxlength="1500" placeholder="Chia sẻ thêm suy nghĩ của bạn…"></textarea></div>' +
          '<div class="hub-row"><button type="submit" class="hub-btn hub-btn-pri">Gửi khảo sát</button></div>' +
        '</form>';
      window.scrollTo(0, 0);

      root.querySelectorAll('[data-enps]').forEach(function (b) {
        b.addEventListener('click', function () {
          selectedEnps = Number(b.dataset.enps);
          root.querySelectorAll('[data-enps]').forEach(function (x) { x.classList.toggle('is-selected', x === b); });
        });
      });
      root.querySelectorAll('[data-q]').forEach(function (b) {
        b.addEventListener('click', function () {
          var qi = b.dataset.q; ans[qi] = Number(b.dataset.val);
          root.querySelectorAll('[data-q="' + qi + '"]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        });
      });
      root.querySelector('#hub-sv-form').addEventListener('submit', function (e) {
        e.preventDefault();
        if (selectedEnps === null) { toast('Vui lòng chọn điểm eNPS (0–10).', 'warning'); return; }
        var tra_loi = qs.map(function (q, i) {
          var type = typeof q === 'string' ? 'text' : q.type;
          if (type === 'text') {
            var inp = root.querySelector('[data-q-text="' + i + '"]');
            return inp ? inp.value.trim() : '';
          }
          return ans[String(i)] != null ? ans[String(i)] : null;
        });
        if (tra_loi.some(function (v) { return v === null || v === ''; })) { toast('Vui lòng trả lời đủ các câu hỏi.', 'warning'); return; }
        var btn = e.currentTarget.querySelector('button[type="submit"]');
        btn.disabled = true; btn.textContent = 'Đang gửi…';
        req('/api/hub/surveys/submit', 'POST', {
          survey_id: s.id, enps: selectedEnps, tra_loi: tra_loi,
          gop_y: e.currentTarget.gop_y.value.trim()
        }).then(function () {
          toast('Cảm ơn bạn đã hoàn thành khảo sát!', 'success');
          s.da_lam = true;
          renderList();
        }).catch(function (err) { toast(err.message || 'Không gửi được khảo sát.', 'error'); btn.disabled = false; btn.textContent = 'Gửi khảo sát'; });
      });
    }

    function renderList() {
      current = null;
      root.innerHTML =
        '<div class="hub-head"><div class="hub-head-left">' +
          '<button type="button" class="hub-back hub-back-mobile-only" data-sv-close>‹ Quay lại</button>' +
          '<span class="hub-kicker">Alpha Books · Pulse</span>' +
          '<h1 class="hub-title">Khảo sát nhanh</h1>' +
          '<p class="hub-sub">Lắng nghe ý kiến đội ngũ định kỳ để cùng cải thiện môi trường làm việc.</p>' +
        '</div></div>' +
        '<div class="hub-stack">' + (surveys.length ? surveys.map(function (s) {
          return '<div class="hub-card hub-row-between"><div><strong>' + esc(s.tieu_de) + '</strong><div class="hub-sub">' + (s.an_danh ? '🔒 Ẩn danh 100% · ' : '') + (s.da_lam ? 'Đã hoàn thành' : 'Đang mở') + '</div></div>' +
            (s.da_lam ? '<span class="hub-badge hub-badge-lam">✓ Đã tham gia</span>' : '<button type="button" class="hub-btn hub-btn-sm hub-btn-pri" data-sv-pick="' + esc(s.id) + '">Làm khảo sát</button>') +
          '</div>';
        }).join('') : '<div class="hub-state"><strong>Hiện không có khảo sát nào đang mở</strong></div>') + '</div>';
    }

    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-sv-close]')) { closeEmployeeView(true); return; }
      if (e.target.closest('[data-sv-back]')) { renderList(); return; }
      var pick = e.target.closest('[data-sv-pick]');
      if (pick) {
        var found = surveys.find(function (x) { return x.id === pick.dataset.svPick; });
        if (found) renderForm(found);
      }
    });

    req('/api/hub/surveys').then(function (d) {
      surveys = Array.isArray(d.list) ? d.list : [];
      var target = targetId && surveys.find(function (x) { return x.id === targetId && !x.da_lam; });
      if (target) renderForm(target); else renderList();
    }).catch(function () {
      if (root) root.innerHTML = '<div class="hub-state">Không tải được danh sách khảo sát.</div>';
    });
  }

  /* Admin Inline View on /quan-tri (#page) */
  function openAdminView() {
    var box = hub.mountAdminInline('survey',
      '<div class="page-head"><div><h1>Khảo sát nhân sự</h1><p>Tạo đợt khảo sát định kỳ ẩn danh, theo dõi mức độ hài lòng của đội ngũ và xuất báo cáo Excel.</p></div></div>' +
      '<div class="hub-tabs"><button type="button" class="hub-tab is-active" data-as-tab="list">Danh sách &amp; Báo cáo</button><button type="button" class="hub-tab" data-as-tab="create">Tạo khảo sát mới</button></div>' +
      '<div id="hub-as-body"></div>'
    );
    if (!box) return;
    var body = box.querySelector('#hub-as-body');

    function downloadCsv(rep) {
      var rows = [
        ['Khảo sát', rep.survey && rep.survey.tieu_de || ''],
        ['Tổng phản hồi', rep.total_responses || 0],
        ['Điểm eNPS', rep.enps_score == null ? '' : rep.enps_score],
        ['Promoters (9-10)', rep.promoters || 0],
        ['Passives (7-8)', rep.passives || 0],
        ['Detractors (0-6)', rep.detractors || 0],
        [],
        ['Phòng ban', 'Số phản hồi', 'eNPS'],
      ];
      (rep.by_pb || []).forEach(function (p) { rows.push([p.pb, p.total_responses || p.count || 0, p.enps_score == null ? '' : p.enps_score]); });
      rows.push([], ['Góp ý']);
      (rep.feedbacks || []).forEach(function (f) { rows.push([typeof f === 'string' ? f : (f.gop_y || '')]); });
      var csv = '\uFEFF' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = 'bao-cao-enps.csv';
      a.click();
    }

    function showReport(id) {
      body.innerHTML = '<div class="card card-pad"><p class="hub-sub">Đang tải báo cáo…</p></div>';
      req('/api/qt/hub/surveys/report?id=' + encodeURIComponent(id)).then(function (rep) {
        body.innerHTML =
          '<div class="hub-stack">' +
            '<div class="hub-row-between"><button type="button" class="btn sm" id="as-back">‹ Quay lại danh sách</button><button type="button" class="btn btn-primary sm" id="as-csv">Xuất CSV (Excel)</button></div>' +
            '<div class="card card-pad">' +
              '<div class="card-head"><div><h3>' + esc(rep.survey && rep.survey.tieu_de) + '</h3><p>' + (rep.survey && rep.survey.an_danh ? '🔒 Chế độ ẩn danh (phòng ban dưới 3 phản hồi được tự động gộp nhóm)' : 'Chế độ định danh') + '</p></div></div>' +
              '<div class="hub-kpi-grid">' +
                '<div class="hub-kpi"><small>Chỉ số hài lòng (eNPS)</small><b>' + esc(rep.enps_score == null ? '—' : rep.enps_score) + '</b></div>' +
                '<div class="hub-kpi"><small>Tổng phản hồi</small><b>' + esc(rep.total_responses || 0) + '</b></div>' +
                '<div class="hub-kpi"><small>Rất hài lòng (9–10)</small><b>' + esc(rep.promoters || 0) + '</b></div>' +
                '<div class="hub-kpi"><small>Chưa hài lòng (0–6)</small><b>' + esc(rep.detractors || 0) + '</b></div>' +
              '</div>' +
              '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Phòng ban</th><th>Phản hồi</th><th>eNPS</th></tr></thead><tbody>' +
                ((rep.by_pb || []).length ? rep.by_pb.map(function (x) {
                  return '<tr><td>' + esc(x.pb) + '</td><td>' + esc(x.total_responses || x.count || 0) + '</td><td>' + esc(x.enps_score == null ? '—' : x.enps_score) + '</td></tr>';
                }).join('') : '<tr><td colspan="3" class="hub-sub">Chưa có phản hồi.</td></tr>') +
              '</tbody></table></div>' +
            '</div>' +
          '</div>';
        body.querySelector('#as-back').addEventListener('click', renderList);
        body.querySelector('#as-csv').addEventListener('click', function () { downloadCsv(rep); });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được báo cáo.</div>'; });
    }

    function renderList() {
      body.innerHTML = '<div class="card card-pad"><p class="hub-sub">Đang tải danh sách khảo sát…</p></div>';
      req('/api/qt/hub/surveys').then(function (d) {
        var list = Array.isArray(d.list) ? d.list : [];
        body.innerHTML = '<div class="card card-pad">' + (list.length
          ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Đợt khảo sát</th><th>Chế độ</th><th>Trạng thái</th><th>Phản hồi</th><th>Thao tác</th></tr></thead><tbody>' +
            list.map(function (s) {
              return '<tr><td><strong>' + esc(s.tieu_de) + '</strong></td>' +
                '<td>' + (s.an_danh ? 'Ẩn danh' : 'Định danh') + '</td>' +
                '<td><span class="hub-badge ' + (s.trang_thai === 'mo' ? 'hub-badge-lam' : 'hub-badge-khac') + '">' + (s.trang_thai === 'mo' ? 'Đang mở' : 'Đã đóng') + '</span></td>' +
                '<td>' + esc(s.done_count || 0) + '</td>' +
                '<td class="hub-row"><button type="button" class="btn sm" data-as-rep="' + esc(s.id) + '">Báo cáo</button><button type="button" class="btn sm" data-as-toggle="' + esc(s.id) + '" data-st="' + (s.trang_thai === 'mo' ? 'dong' : 'mo') + '">' + (s.trang_thai === 'mo' ? 'Đóng' : 'Mở lại') + '</button></td></tr>';
            }).join('') + '</tbody></table></div>'
          : '<div class="hub-state">Chưa có đợt khảo sát nào.</div>') + '</div>';
        body.querySelectorAll('[data-as-rep]').forEach(function (b) { b.addEventListener('click', function () { showReport(b.dataset.asRep); }); });
        body.querySelectorAll('[data-as-toggle]').forEach(function (b) {
          b.addEventListener('click', function () {
            req('/api/qt/hub/surveys', 'POST', { id: b.dataset.asToggle, trang_thai: b.dataset.st })
              .then(function () { toast('Đã cập nhật trạng thái.', 'success'); renderList(); })
              .catch(function () { toast('Không cập nhật được.', 'error'); });
          });
        });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được danh sách.</div>'; });
    }

    function renderCreate() {
      body.innerHTML =
        '<form class="card card-pad hub-stack" id="hub-as-form">' +
          '<div class="hub-field"><label class="hub-label">Tiêu đề khảo sát</label><input class="hub-input" name="tieu_de" required maxlength="200" placeholder="VD: Khảo sát cảm nhận làm việc Quý 1"></div>' +
          '<div class="hub-field"><label class="hub-label">Mô tả ngắn</label><input class="hub-input" name="mo_ta" maxlength="400" placeholder="Chỉ mất 30 giây để chia sẻ ý kiến của bạn"></div>' +
          '<label class="hub-switch"><span><strong>Bật chế độ Ẩn danh 100%</strong><br><small class="hub-sub">Không lưu mã nhân viên vào bảng phản hồi.</small></span><input type="checkbox" name="an_danh" checked></label>' +
          '<div class="hub-field"><label class="hub-label">Câu hỏi đánh giá nhanh (1–5 sao)</label><input class="hub-input" name="q1" required value="Mức độ hài lòng với môi trường và công cụ làm việc hiện tại?"></div>' +
          '<div class="hub-row"><button type="submit" class="btn btn-primary">Tạo &amp; Mở khảo sát</button></div>' +
        '</form>';
      body.querySelector('#hub-as-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.currentTarget, btn = f.querySelector('button[type="submit"]');
        btn.disabled = true;
        req('/api/qt/hub/surveys', 'POST', {
          tieu_de: f.tieu_de.value.trim(),
          mo_ta: f.mo_ta.value.trim(),
          an_danh: f.an_danh.checked,
          den: { all: 1 },
          cau_hoi: [{ cau_hoi: f.q1.value.trim(), type: 'rating', min: 1, max: 5 }]
        }).then(function () {
          toast('Đã tạo đợt khảo sát mới.', 'success');
          box.querySelector('[data-as-tab="list"]').click();
        }).catch(function (err) { toast(err.message || 'Không tạo được khảo sát.', 'error'); }).finally(function () { btn.disabled = false; });
      });
    }

    box.querySelector('.hub-tabs').addEventListener('click', function (e) {
      var t = e.target.closest('[data-as-tab]');
      if (!t) return;
      box.querySelectorAll('[data-as-tab]').forEach(function (x) { x.classList.toggle('is-active', x === t); });
      if (t.dataset.asTab === 'list') renderList(); else renderCreate();
    });
    renderList();
  }

  hub.modules.survey = { mountHomeBanner: mountHomeBanner, mountHomeNotification: mountHomeNotification, openEmployeeView: openEmployeeView, closeEmployeeView: closeEmployeeView, openAdminView: openAdminView };
})();
