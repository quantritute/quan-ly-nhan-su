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

  function currentYm() {
    var d = new Date(Date.now() + 7 * 3600000);
    return d.toISOString().slice(0, 7);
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
    var period = 'month', cfg = null, wallet = null, txs = [], peers = [], selectedPeers = [];
    var sendOpen = false, txOpen = false, chosenVal = 'tri_thuc', wallBound = false;

    function valInfo(id) {
      var list = (cfg && cfg.values) || [];
      return list.find(function (v) { return v.id === id; }) || { label: id, icon: '⭐' };
    }

    function txLabel(tx) {
      if (tx.note) return tx.note;
      var map = {
        kudos_send: 'Tặng Kudos cho đồng nghiệp',
        kudos_recv: 'Nhận Kudos từ đồng nghiệp',
        admin_grant: 'Thưởng / Điều chỉnh từ Quản trị',
        event_bonus: 'Thưởng check-in sự kiện',
        reward_redeem: 'Đổi quà Alpha Coin',
        reward_refund: 'Hoàn Xu đơn đổi quà',
        monthly_grant: 'Cấp định mức hàng tháng'
      };
      return map[tx.loai] || 'Giao dịch Alpha Coin';
    }

    function syncPanels() {
      var sendWrap = container.querySelector('#hub-k-send-wrap');
      var txWrap = container.querySelector('#hub-k-tx-wrap');
      var btnSend = container.querySelector('[data-k-toggle-send]');
      var btnTx = container.querySelector('[data-k-toggle-tx]');
      if (sendWrap) sendWrap.hidden = !sendOpen;
      if (txWrap) txWrap.hidden = !txOpen;
      if (btnSend) {
        btnSend.setAttribute('aria-expanded', sendOpen ? 'true' : 'false');
        btnSend.textContent = sendOpen ? '− Thu gọn' : '+ Tặng Kudos';
      }
      if (btnTx) {
        btnTx.setAttribute('aria-expanded', txOpen ? 'true' : 'false');
        btnTx.style.borderColor = txOpen ? 'var(--m, #D95F18)' : 'var(--mline, var(--border-subtle, #EADFD2))';
        btnTx.style.color = txOpen ? 'var(--m, #D95F18)' : 'var(--mtx, var(--text-primary, #1C1917))';
      }
    }

    function paintShell() {
      var cardCss = 'background:var(--mcard,var(--bg-surface,#fff));border:1px solid var(--mline,var(--border-subtle,#EADFD2));border-radius:16px;';
      container.innerHTML =
        '<div class="hub-stack" style="gap:14px">' +
          '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">' +
            '<div style="' + cardCss + 'padding:12px 14px">' +
              '<div style="font-size:12px;font-weight:600;color:var(--mmut,var(--text-muted,#6E6259))">Quỹ tặng tháng</div>' +
              '<div style="font-size:22px;font-weight:800;line-height:1.2;margin-top:4px;color:var(--m,#D95F18)">' + esc(wallet ? wallet.give_balance : '—') + ' <span style="font-size:12.5px;font-weight:600;color:var(--mmut,var(--text-muted,#6E6259))">Xu</span></div>' +
            '</div>' +
            '<div style="' + cardCss + 'padding:12px 14px">' +
              '<div style="font-size:12px;font-weight:600;color:var(--mmut,var(--text-muted,#6E6259))">Ví đổi quà</div>' +
              '<div style="font-size:22px;font-weight:800;line-height:1.2;margin-top:4px;color:var(--mtx,var(--text-primary,#1C1917))">' + esc(wallet ? wallet.spend_balance : '—') + ' <span style="font-size:12.5px;font-weight:600;color:var(--mmut,var(--text-muted,#6E6259))">Xu</span></div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
            '<button type="button" data-k-toggle-send aria-expanded="false" style="display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:38px;padding:0 16px;border-radius:999px;border:none;background:var(--m,#D95F18);color:#fff;font:inherit;font-size:13.5px;font-weight:700;cursor:pointer">+ Tặng Kudos</button>' +
            '<button type="button" data-k-toggle-tx aria-expanded="false" style="display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:38px;padding:0 14px;border-radius:999px;border:1px solid var(--mline,var(--border-subtle,#EADFD2));background:var(--mcard,var(--bg-surface,#fff));color:var(--mtx,var(--text-primary,#1C1917));font:inherit;font-size:13px;font-weight:600;cursor:pointer">Lịch sử giao dịch</button>' +
          '</div>' +
          '<div id="hub-k-send-wrap" hidden></div>' +
          '<div id="hub-k-tx-wrap" hidden></div>' +
          '<section class="hub-stack" style="gap:10px">' +
            '<div class="hub-row-between"><h2 style="margin:0;font-size:15.5px;font-weight:700;color:var(--mtx,var(--text-primary,#1C1917))">Tường vinh danh</h2></div>' +
            '<div id="hub-k-wall"><div class="hub-state">Đang tải Tường vinh danh…</div></div>' +
          '</section>' +
          '<section class="hub-stack" style="gap:10px">' +
            '<div id="hub-k-board"><div class="hub-state">Đang tải Bảng xếp hạng…</div></div>' +
          '</section>' +
        '</div>';

      renderSendForm(container.querySelector('#hub-k-send-wrap'));
      renderTxHistory(container.querySelector('#hub-k-tx-wrap'));
      syncPanels();

      container.querySelector('[data-k-toggle-send]').addEventListener('click', function () {
        sendOpen = !sendOpen;
        if (sendOpen) txOpen = false;
        syncPanels();
      });
      container.querySelector('[data-k-toggle-tx]').addEventListener('click', function () {
        txOpen = !txOpen;
        if (txOpen) sendOpen = false;
        syncPanels();
      });

      loadWall(container.querySelector('#hub-k-wall'));
      loadBoard(container.querySelector('#hub-k-board'));
    }

    function renderTxHistory(wrap) {
      var cardCss = 'background:var(--mcard,var(--bg-surface,#fff));border:1px solid var(--mline,var(--border-subtle,#EADFD2));border-radius:16px;padding:14px 16px;';
      wrap.innerHTML =
        '<div class="hub-stack" style="' + cardCss + 'gap:10px">' +
          '<div class="hub-row-between">' +
            '<strong style="font-size:14.5px;color:var(--mtx,var(--text-primary,#1C1917))">Lịch sử giao dịch Xu</strong>' +
            '<button type="button" class="hub-btn hub-btn-sm" style="border-radius:999px" data-k-close-tx>Thu gọn</button>' +
          '</div>' +
          (txs.length ? '<div class="hub-stack" style="gap:8px">' + txs.map(function (t) {
            var pos = Number(t.delta) >= 0;
            return '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-radius:12px;background:var(--moff,var(--bg-surface-subtle,#FAF5EE));border:1px solid var(--mline,var(--border-subtle,#EADFD2))">' +
              '<div style="min-width:0">' +
                '<div style="font-size:13px;font-weight:600;color:var(--mtx,var(--text-primary,#1C1917))">' + esc(txLabel(t)) + '</div>' +
                '<div style="font-size:11.5px;color:var(--mmut,var(--text-muted,#6E6259));margin-top:2px">' + esc(fmtTime(t.at)) + (t.balance_after != null ? ' · Số dư: ' + esc(t.balance_after) + ' Xu' : '') + '</div>' +
              '</div>' +
              '<span style="flex-shrink:0;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;background:' + (pos ? 'var(--alpha-orange-soft,#FDECE1)' : 'var(--mcard,var(--bg-surface,#fff))') + ';color:' + (pos ? 'var(--m,#D95F18)' : 'var(--mmut,var(--text-muted,#6E6259))') + ';border:1px solid var(--mline,var(--border-subtle,#EADFD2))">' + (pos ? '+' : '') + esc(t.delta) + ' Xu</span>' +
            '</div>';
          }).join('') + '</div>' : '<div class="hub-state" style="padding:18px 12px">Chưa có giao dịch Xu nào.</div>') +
        '</div>';
      wrap.querySelector('[data-k-close-tx]').addEventListener('click', function () {
        txOpen = false;
        syncPanels();
      });
    }

    function loadWall(body) {
      req('/api/hub/kudos/feed?limit=30').then(function (d) {
        var list = d.list || [];
        var cardCss = 'background:var(--mcard,var(--bg-surface,#fff));border:1px solid var(--mline,var(--border-subtle,#EADFD2));border-radius:16px;padding:14px 16px;';
        body.innerHTML = '<div class="hub-stack" style="gap:10px">' + (list.length ? list.map(function (k) {
          var v = valInfo(k.value_tag);
          return '<article class="hub-stack" style="' + cardCss + 'gap:10px">' +
            '<div class="hub-row-between" style="align-items:flex-start">' +
              '<div style="font-size:14px;line-height:1.4;color:var(--mtx,var(--text-primary,#1C1917))"><strong>' + esc(k.from_ten) + '</strong> <span style="color:var(--mmut,var(--text-muted,#6E6259))">→</span> <strong>' + esc(k.to_ten) + '</strong>' + (k.to_pb ? ' <small style="color:var(--mmut,var(--text-muted,#6E6259))">(' + esc(k.to_pb) + ')</small>' : '') + '</div>' +
              '<span style="flex-shrink:0;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;background:var(--alpha-orange-soft,#FDECE1);color:var(--m,#D95F18);border:1px solid var(--mline,var(--border-subtle,#EADFD2))">+' + esc(k.coins) + ' xu</span>' +
            '</div>' +
            '<div class="hub-row" style="gap:8px">' +
              '<span class="hub-badge hub-badge-khac" style="background:var(--moff,var(--bg-surface-subtle,#FAF5EE));border-color:var(--mline,var(--border-subtle,#EADFD2));color:var(--mtx,var(--text-primary,#1C1917))">' + esc(v.icon) + ' ' + esc(v.label) + '</span>' +
              '<small style="font-size:12px;color:var(--mmut,var(--text-muted,#6E6259))">' + esc(fmtTime(k.at)) + '</small>' +
            '</div>' +
            '<div class="hub-feed-body" style="color:var(--mtx,var(--text-primary,#1C1917));font-size:13.5px;line-height:1.5">' + esc(k.message) + '</div>' +
            '<div class="hub-row" style="gap:6px">' + ['👏', '❤️', '🔥'].map(function (ic) {
              var cnt = ic === '👏' ? k.reactions.clap : ic === '❤️' ? k.reactions.heart : k.reactions.fire;
              return '<button type="button" class="hub-react' + (k.my_react === ic ? ' is-active' : '') + '" style="padding:4px 10px;font-size:12.5px" data-k-react="' + esc(k.id) + '" data-ic="' + ic + '">' + ic + ' <b>' + esc(cnt || 0) + '</b></button>';
            }).join('') + '</div>' +
          '</article>';
        }).join('') : '<div class="hub-state"><strong>Chưa có bài Kudos nào</strong><p>Hãy là người đầu tiên gửi lời cảm ơn tới đồng nghiệp!</p></div>') + '</div>';

        if (!wallBound) {
          wallBound = true;
          body.addEventListener('click', function (e) {
            var r = e.target.closest('[data-k-react]');
            if (!r) return;
            req('/api/hub/kudos/react', 'POST', { kudos_id: r.dataset.kReact, icon: r.dataset.ic })
              .then(function () { loadWall(body); })
              .catch(function () { toast('Không thả cảm xúc được.', 'error'); });
          });
        }
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được Tường vinh danh.</div>'; });
    }

    function renderSendForm(wrap) {
      var vals = (cfg && cfg.values) || [];
      var amounts = (cfg && cfg.quick_amounts) || [10, 20, 30, 50];
      if (!vals.some(function (v) { return v.id === chosenVal; }) && vals[0]) chosenVal = vals[0].id;
      var cardCss = 'background:var(--mcard,var(--bg-surface,#fff));border:1px solid var(--mline,var(--border-subtle,#EADFD2));border-radius:16px;padding:16px;';
      wrap.innerHTML =
        '<form class="hub-stack" id="hub-k-send-form" style="' + cardCss + 'gap:12px">' +
          '<div class="hub-row-between">' +
            '<strong style="font-size:15px;color:var(--mtx,var(--text-primary,#1C1917))">Gửi lời cảm ơn &amp; Kudos</strong>' +
            '<button type="button" class="hub-btn hub-btn-sm" style="border-radius:999px" data-k-close-send>Thu gọn</button>' +
          '</div>' +
          '<div class="hub-field"><label class="hub-label">Tìm đồng nghiệp muốn tặng</label><input class="hub-input" id="k-peer-q" placeholder="Nhập tên hoặc mã nhân viên…"><div class="hub-chips" id="k-peer-results" style="margin-top:6px"></div></div>' +
          '<div class="hub-field"><label class="hub-label">Người nhận đã chọn</label><div class="hub-chips" id="k-peer-selected"><span class="hub-sub">Chưa chọn đồng nghiệp nào</span></div></div>' +
          '<div class="hub-field"><label class="hub-label">Số Xu tặng mỗi người</label><div class="hub-row">' +
            amounts.map(function (n, i) { return '<button type="button" class="hub-chip' + (i === 0 ? ' is-active' : '') + '" data-k-amt="' + n + '">' + n + ' Xu</button>'; }).join('') +
            '<input class="hub-input" type="number" id="k-coins" style="width:105px" value="' + amounts[0] + '" min="' + esc((cfg && cfg.min_per_send) || 5) + '" max="' + esc((cfg && cfg.max_per_send) || 50) + '">' +
          '</div></div>' +
          '<div class="hub-field"><label class="hub-label">Giá trị cốt lõi</label><div class="hub-chips">' +
            vals.map(function (v) { return '<button type="button" class="hub-chip' + (v.id === chosenVal ? ' is-active' : '') + '" data-k-val="' + esc(v.id) + '">' + esc(v.icon) + ' ' + esc(v.label) + '</button>'; }).join('') +
          '</div></div>' +
          '<div class="hub-field"><label class="hub-label">Lời cảm ơn (tối thiểu 10 ký tự)</label><textarea class="hub-textarea" name="msg" minlength="10" maxlength="400" required placeholder="Cảm ơn bạn đã hỗ trợ rất nhiệt tình trong dự án vừa rồi…"></textarea></div>' +
          '<div class="hub-row-between">' +
            '<button type="button" class="hub-btn" style="border-radius:999px" data-k-close-send>Thu gọn</button>' +
            '<button type="submit" class="hub-btn hub-btn-pri" style="border-radius:999px;background:var(--m,#D95F18)">Gửi Kudos ngay</button>' +
          '</div>' +
        '</form>';

      function drawSelected() {
        var el = wrap.querySelector('#k-peer-selected');
        el.innerHTML = selectedPeers.length ? selectedPeers.map(function (p) {
          return '<button type="button" class="hub-chip is-active" data-rm-peer="' + esc(p.ma) + '">' + esc(p.ten) + ' (' + esc(p.ma) + ') ×</button>';
        }).join('') : '<span class="hub-sub">Chưa chọn đồng nghiệp nào</span>';
      }
      function searchPeers(q) {
        req('/api/hub/kudos/peers?q=' + encodeURIComponent(q || '')).then(function (d) {
          peers = d.list || [];
          wrap.querySelector('#k-peer-results').innerHTML = peers.slice(0, 12).map(function (p) {
            return '<button type="button" class="hub-chip" data-add-peer="' + esc(p.ma) + '">+ ' + esc(p.ten) + ' · ' + esc(p.pb || p.ma) + '</button>';
          }).join('') || '<span class="hub-sub">Không tìm thấy đồng nghiệp.</span>';
        }).catch(function () {});
      }
      var timer;
      wrap.querySelector('#k-peer-q').addEventListener('input', function (e) {
        clearTimeout(timer); timer = setTimeout(function () { searchPeers(e.target.value); }, 200);
      });
      wrap.addEventListener('click', function (e) {
        if (e.target.closest('[data-k-close-send]')) { sendOpen = false; syncPanels(); return; }
        var add = e.target.closest('[data-add-peer]');
        if (add) {
          var p = peers.find(function (x) { return x.ma === add.dataset.addPeer; });
          if (p && !selectedPeers.some(function (x) { return x.ma === p.ma; })) { selectedPeers.push(p); drawSelected(); }
          return;
        }
        var rm = e.target.closest('[data-rm-peer]');
        if (rm) { selectedPeers = selectedPeers.filter(function (x) { return x.ma !== rm.dataset.rmPeer; }); drawSelected(); return; }
        var amt = e.target.closest('[data-k-amt]');
        if (amt) {
          wrap.querySelector('#k-coins').value = amt.dataset.kAmt;
          wrap.querySelectorAll('[data-k-amt]').forEach(function (x) { x.classList.toggle('is-active', x === amt); });
          return;
        }
        var val = e.target.closest('[data-k-val]');
        if (val) {
          chosenVal = val.dataset.kVal;
          wrap.querySelectorAll('[data-k-val]').forEach(function (x) { x.classList.toggle('is-active', x === val); });
        }
      });
      wrap.querySelector('#hub-k-send-form').addEventListener('submit', function (e) {
        e.preventDefault();
        if (!selectedPeers.length) { toast('Chọn ít nhất 1 đồng nghiệp để tặng.', 'warning'); return; }
        var btn = e.currentTarget.querySelector('button[type="submit"]');
        btn.disabled = true; btn.textContent = 'Đang gửi…';
        req('/api/hub/kudos/send', 'POST', {
          to_mas: selectedPeers.map(function (x) { return x.ma; }),
          coins: parseInt(wrap.querySelector('#k-coins').value, 10),
          value_tag: chosenVal,
          message: e.currentTarget.msg.value.trim()
        }).then(function () {
          toast('Đã gửi Kudos thành công!', 'success');
          selectedPeers = [];
          sendOpen = false;
          wallBound = false;
          boot();
        }).catch(function (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = 'Gửi Kudos ngay'; });
      });
      drawSelected();
      searchPeers('');
    }

    function loadBoard(body) {
      req('/api/hub/kudos/leaderboard?period=' + period).then(function (d) {
        var cardCss = 'background:var(--mcard,var(--bg-surface,#fff));border:1px solid var(--mline,var(--border-subtle,#EADFD2));border-radius:16px;padding:14px 16px;';
        function tbl(rows, labelCol) {
          if (!rows || !rows.length) return '<p class="hub-sub" style="margin:0">Chưa có dữ liệu kỳ này.</p>';
          return '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>#</th><th>' + labelCol + '</th><th>Lượt</th><th>Tổng Xu</th></tr></thead><tbody>' +
            rows.map(function (r, i) {
              return '<tr><td><strong>' + (i + 1) + '</strong></td><td>' + esc(r.ten || r.pb || r.ma) + '</td><td>' + esc(r.count) + '</td><td><strong style="color:var(--m,#D95F18)">' + esc(r.coins) + ' Xu</strong></td></tr>';
            }).join('') + '</tbody></table></div>';
        }
        body.innerHTML =
          '<div class="hub-stack" style="gap:10px">' +
            '<div class="hub-row-between">' +
              '<h2 style="margin:0;font-size:15.5px;font-weight:700;color:var(--mtx,var(--text-primary,#1C1917))">Bảng xếp hạng</h2>' +
              '<div class="hub-row" style="gap:6px">' +
                '<button type="button" class="hub-chip' + (period === 'month' ? ' is-active' : '') + '" data-kp="month">Tháng này</button>' +
                '<button type="button" class="hub-chip' + (period === 'quarter' ? ' is-active' : '') + '" data-kp="quarter">Quý này</button>' +
              '</div>' +
            '</div>' +
            '<div style="' + cardCss + '"><h3 style="margin:0 0 10px;font-size:14.5px;color:var(--mtx,var(--text-primary,#1C1917))">🏆 Top nhận nhiều Xu nhất</h3>' + tbl(d.top_received, 'Nhân viên') + '</div>' +
            '<div style="' + cardCss + '"><h3 style="margin:0 0 10px;font-size:14.5px;color:var(--mtx,var(--text-primary,#1C1917))">🏢 Top Phòng ban</h3>' + tbl(d.top_departments, 'Phòng ban') + '</div>' +
          '</div>';
        body.querySelectorAll('[data-kp]').forEach(function (b) {
          b.addEventListener('click', function () { period = b.dataset.kp; loadBoard(body); });
        });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được bảng xếp hạng.</div>'; });
    }

    function boot() {
      req('/api/hub/kudos/wallet').then(function (d) {
        wallet = d.wallet; cfg = d.config; txs = d.txs || []; paintShell();
      }).catch(function () { paintShell(); });
    }
    boot();
  }

  function renderEmployeeInto(container) {
    mountPanel(container);
  }

  function openEmployeeView() {
    empRoot = hub.mountInline('kudos', '<div class="hub-state">Đang tải Kudos &amp; Alpha Coin…</div>');
    if (!empRoot) return;
    empRoot.innerHTML =
      '<div class="hub-head"><div class="hub-head-left">' +
        '<button type="button" class="hub-back hub-back-mobile-only" data-k-close>‹ Quay lại</button>' +
        '<span class="hub-kicker">Alpha Books · Culture</span>' +
        '<h1 class="hub-title">Kudos &amp; Alpha Coin</h1>' +
        '<p class="hub-sub">Gửi lời cảm ơn đồng nghiệp gắn với Giá trị cốt lõi và tích lũy Alpha Coin.</p>' +
      '</div></div>' +
      '<div id="hub-k-panel"><div class="hub-state">Đang tải…</div></div>';
    empRoot.querySelectorAll('[data-k-close]').forEach(function (b) {
      b.addEventListener('click', function () { closeEmployeeView(true); });
    });
    mountPanel(empRoot.querySelector('#hub-k-panel'));
  }

  /* ==========================================================================
     2. Admin Inline View (/quan-tri #page) — ZERO Popups, 4 Full Tabs
     ========================================================================== */
  function openAdminView() {
    var ym = currentYm(), pb = '', activeTab = 'report', cfgCache = null;
    var box = hub.mountAdminInline('kudos',
      '<div class="page-head"><div><h1>Ghi nhận &amp; Alpha Coin</h1><p>Báo cáo kết quả ghi nhận theo tháng/phòng ban, bảng xếp hạng, nhật ký Kudos, lịch sử thưởng điều chỉnh và cấu hình định mức.</p></div></div>' +
      '<div class="hub-tabs">' +
        '<button type="button" class="hub-tab is-active" data-ka-tab="report">Báo cáo &amp; BXH</button>' +
        '<button type="button" class="hub-tab" data-ka-tab="logs">Nhật ký ghi nhận</button>' +
        '<button type="button" class="hub-tab" data-ka-tab="grant">Thưởng / Điều chỉnh xu</button>' +
        '<button type="button" class="hub-tab" data-ka-tab="config">Cấu hình</button>' +
      '</div>' +
      '<div id="hub-ka-body"></div>'
    );
    if (!box) return;
    var body = box.querySelector('#hub-ka-body');

    function valLabel(id) {
      var list = (cfgCache && cfgCache.values) || [];
      var f = list.find(function (v) { return v.id === id; });
      return f ? (f.icon + ' ' + f.label) : id;
    }

    /* Tab 1: Báo cáo & BXH theo tháng / phòng ban */
    function renderReport() {
      body.innerHTML = '<div class="card card-pad"><p class="hub-sub">Đang tải báo cáo tháng ' + esc(ym) + '…</p></div>';
      req('/api/qt/hub/kudos/report?' + new URLSearchParams({ ym: ym, pb: pb })).then(function (d) {
        cfgCache = d.config;
        var s = d.summary || {};
        var depts = d.departments || [];
        body.innerHTML =
          '<div class="hub-stack">' +
            '<div class="card card-pad hub-row-between">' +
              '<div class="hub-row">' +
                '<div class="hub-field" style="width:170px"><label class="hub-label">Tháng báo cáo</label><input class="hub-input" type="month" id="ka-ym" value="' + esc(ym) + '"></div>' +
                '<div class="hub-field" style="min-width:210px"><label class="hub-label">Lọc theo phòng ban</label><select class="hub-select" id="ka-pb"><option value="">Tất cả phòng ban</option>' +
                  depts.map(function (x) { return '<option value="' + esc(x) + '"' + (pb === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') +
                '</select></div>' +
              '</div>' +
              '<a class="btn btn-primary" href="/api/qt/hub/kudos/export?ym=' + encodeURIComponent(ym) + '" target="_blank" rel="noopener">Tải CSV tháng ' + esc(ym) + '</a>' +
            '</div>' +
            '<div class="hub-kpi-grid">' +
              '<div class="hub-kpi"><small>Tổng lượt tặng Kudos</small><b>' + esc(s.total_kudos || 0) + '</b></div>' +
              '<div class="hub-kpi"><small>Tổng Xu tặng Kudos</small><b>' + esc(s.total_coins || 0) + '</b></div>' +
              '<div class="hub-kpi"><small>Người tặng / Người nhận</small><b>' + esc(s.unique_senders || 0) + ' / ' + esc(s.unique_receivers || 0) + '</b></div>' +
              '<div class="hub-kpi"><small>Thưởng / Trừ điều chỉnh</small><b>+' + esc(s.adj_plus || 0) + ' / -' + esc(s.adj_minus || 0) + '</b></div>' +
            '</div>' +
            '<div class="card card-pad"><div class="card-head"><div><h3>Bảng xếp hạng Cá nhân nhận Xu (Tháng ' + esc(ym) + ')</h3><p>Xếp hạng theo tổng số Alpha Coin nhận được từ đồng nghiệp.</p></div></div>' +
              (d.top_received.length ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Hạng</th><th>Nhân viên</th><th>Phòng ban</th><th>Số lượt</th><th>Tổng Xu nhận</th></tr></thead><tbody>' +
                d.top_received.map(function (r, i) {
                  return '<tr><td><strong>#' + (i + 1) + '</strong></td><td><strong>' + esc(r.ten) + '</strong> <small class="hub-sub">(' + esc(r.ma) + ')</small></td><td>' + esc(r.pb || '—') + '</td><td>' + esc(r.count) + '</td><td><strong>' + esc(r.coins) + ' Xu</strong></td></tr>';
                }).join('') + '</tbody></table></div>' : '<div class="hub-state">Chưa có lượt tặng Kudos trong tháng này.</div>') +
            '</div>' +
            '<div class="card card-pad"><div class="card-head"><div><h3>Bảng xếp hạng Phòng ban &amp; Phân bổ Giá trị cốt lõi</h3></div></div>' +
              '<div class="hub-grid">' +
                '<div><h4 style="margin:0 0 8px;font-size:14px">Theo Phòng ban</h4>' +
                  (d.top_departments.length ? '<table class="hub-table"><thead><tr><th>Phòng ban</th><th>Lượt</th><th>Xu</th></tr></thead><tbody>' +
                    d.top_departments.map(function (r) { return '<tr><td>' + esc(r.pb) + '</td><td>' + esc(r.count) + '</td><td><strong>' + esc(r.coins) + '</strong></td></tr>'; }).join('') +
                  '</tbody></table>' : '<p class="hub-sub">Chưa có dữ liệu.</p>') +
                '</div>' +
                '<div><h4 style="margin:0 0 8px;font-size:14px">Theo Giá trị cốt lõi</h4>' +
                  (d.by_value.length ? '<table class="hub-table"><thead><tr><th>Giá trị</th><th>Lượt</th><th>Xu</th></tr></thead><tbody>' +
                    d.by_value.map(function (r) { return '<tr><td>' + esc(valLabel(r.value_tag)) + '</td><td>' + esc(r.count) + '</td><td><strong>' + esc(r.coins) + '</strong></td></tr>'; }).join('') +
                  '</tbody></table>' : '<p class="hub-sub">Chưa có dữ liệu.</p>') +
                '</div>' +
              '</div>' +
            '</div>' +
          '</div>';
        body.querySelector('#ka-ym').addEventListener('change', function (e) { ym = e.target.value || currentYm(); renderReport(); });
        body.querySelector('#ka-pb').addEventListener('change', function (e) { pb = e.target.value; renderReport(); });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được báo cáo Kudos.</div>'; });
    }

    /* Tab 2: Log toàn bộ lịch sử Kudos & Kiểm duyệt */
    function renderLogs() {
      var filterAn = 'all', q = '';
      body.innerHTML =
        '<div class="hub-stack">' +
          '<div class="card card-pad hub-row">' +
            '<div class="hub-field" style="width:165px"><label class="hub-label">Tháng</label><input class="hub-input" type="month" id="kl-ym" value="' + esc(ym) + '"></div>' +
            '<div class="hub-field" style="width:160px"><label class="hub-label">Trạng thái</label><select class="hub-select" id="kl-an"><option value="all">Tất cả</option><option value="0">Đang hiển thị</option><option value="1">Đã ẩn</option></select></div>' +
            '<div class="hub-field" style="flex:1;min-width:200px"><label class="hub-label">Tìm kiếm (tên, mã NV, lời nhắn)</label><input class="hub-input" id="kl-q" placeholder="Nhập từ khóa…"></div>' +
          '</div>' +
          '<div class="card card-pad" id="kl-table-box"><p class="hub-sub">Đang tải lịch sử Kudos…</p></div>' +
        '</div>';

      function loadLogs() {
        var tbox = body.querySelector('#kl-table-box');
        req('/api/qt/hub/kudos/logs?' + new URLSearchParams({ ym: ym, pb: pb, an: filterAn, q: q })).then(function (d) {
          var list = d.list || [];
          tbox.innerHTML = list.length ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Thời gian</th><th>Người tặng → Người nhận</th><th>Giá trị &amp; Xu</th><th>Lời nhắn</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>' +
            list.map(function (k) {
              return '<tr><td><small>' + esc(fmtTime(k.at)) + '</small></td>' +
                '<td><strong>' + esc(k.from_ten) + '</strong> (' + esc(k.from_ma) + ')<br>→ <strong>' + esc(k.to_ten) + '</strong> (' + esc(k.to_ma) + ')' + (k.to_pb ? '<br><small class="hub-sub">' + esc(k.to_pb) + '</small>' : '') + '</td>' +
                '<td><span class="hub-badge hub-badge-new">+' + esc(k.coins) + ' Xu</span><br><small>' + esc(valLabel(k.value_tag)) + '</small></td>' +
                '<td style="max-width:300px">' + esc(k.message) + '</td>' +
                '<td><span class="hub-badge ' + (k.an ? 'hub-badge-nghi' : 'hub-badge-lam') + '">' + (k.an ? 'Đã ẩn' : 'Hiển thị') + '</span></td>' +
                '<td><button type="button" class="btn sm" data-kl-hide="' + esc(k.id) + '" data-an="' + (k.an ? 0 : 1) + '">' + (k.an ? 'Khôi phục' : 'Ẩn bài') + '</button></td></tr>';
            }).join('') + '</tbody></table></div>' : '<div class="hub-state">Không có lịch sử Kudos nào khớp bộ lọc.</div>';
          tbox.querySelectorAll('[data-kl-hide]').forEach(function (b) {
            b.addEventListener('click', function () {
              req('/api/qt/hub/kudos/hide', 'POST', { id: b.dataset.klHide, an: Number(b.dataset.an) })
                .then(function () { toast('Đã cập nhật trạng thái bài Kudos.', 'success'); loadLogs(); })
                .catch(function (err) { toast(err.message, 'error'); });
            });
          });
        }).catch(function () { tbox.innerHTML = '<div class="hub-state">Không tải được lịch sử Kudos.</div>'; });
      }

      var tmr;
      body.querySelector('#kl-ym').addEventListener('change', function (e) { ym = e.target.value || currentYm(); loadLogs(); });
      body.querySelector('#kl-an').addEventListener('change', function (e) { filterAn = e.target.value; loadLogs(); });
      body.querySelector('#kl-q').addEventListener('input', function (e) { q = e.target.value; clearTimeout(tmr); tmr = setTimeout(loadLogs, 250); });
      loadLogs();
    }

    /* Tab 3: Thưởng / Điều chỉnh xu + Lịch sử & Kết quả theo tháng */
    function renderGrant() {
      body.innerHTML =
        '<div class="hub-stack">' +
          '<form class="card card-pad hub-stack" id="kg-form">' +
            '<div class="card-head"><div><h3>Tạo lệnh Thưởng / Điều chỉnh Xu</h3><p>Cộng thưởng hoặc trừ điều chỉnh trực tiếp vào Ví Xu tích lũy của nhân viên (có lưu vết đầy đủ).</p></div></div>' +
            '<div class="hub-row">' +
              '<div class="hub-field" style="flex:1;min-width:180px"><label class="hub-label">Mã nhân viên</label><input class="hub-input" name="ma" required placeholder="VD: AB001"></div>' +
              '<div class="hub-field" style="width:200px"><label class="hub-label">Số Xu (+ thưởng / - trừ)</label><input class="hub-input" type="number" name="delta" required placeholder="VD: 50 hoặc -20"></div>' +
            '</div>' +
            '<div class="hub-field"><label class="hub-label">Lý do điều chỉnh (bắt buộc)</label><input class="hub-input" name="note" required minlength="3" maxlength="200" placeholder="VD: Thưởng sáng kiến cải tiến quy trình kho tháng 12"></div>' +
            '<div class="hub-row"><button type="submit" class="btn btn-primary">Áp dụng điều chỉnh Xu</button></div>' +
          '</form>' +
          '<div class="card card-pad hub-stack">' +
            '<div class="hub-row-between">' +
              '<div><h3 style="margin:0;font-size:15px">Lịch sử &amp; Kết quả Thưởng / Điều chỉnh theo tháng</h3><small class="hub-sub" id="kg-sum">Đang tải…</small></div>' +
              '<input class="hub-input" type="month" id="kg-ym" style="width:170px" value="' + esc(ym) + '">' +
            '</div>' +
            '<div id="kg-logs"><p class="hub-sub">Đang tải lịch sử…</p></div>' +
          '</div>' +
        '</div>';

      function loadAdj() {
        req('/api/qt/hub/kudos/adjustments?ym=' + encodeURIComponent(ym)).then(function (d) {
          var sum = d.summary || {};
          body.querySelector('#kg-sum').textContent = 'Tháng ' + ym + ': ' + (sum.count || 0) + ' giao dịch · Tổng thưởng: +' + (sum.total_plus || 0) + ' Xu · Tổng trừ: -' + (sum.total_minus || 0) + ' Xu';
          var list = d.list || [];
          body.querySelector('#kg-logs').innerHTML = list.length ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Thời gian</th><th>Nhân viên</th><th>Phòng ban</th><th>Điều chỉnh</th><th>Số dư sau</th><th>Lý do</th><th>Người thực hiện</th></tr></thead><tbody>' +
            list.map(function (r) {
              return '<tr><td><small>' + esc(fmtTime(r.at)) + '</small></td>' +
                '<td><strong>' + esc(r.ten) + '</strong> (' + esc(r.ma) + ')</td>' +
                '<td>' + esc(r.pb || '—') + '</td>' +
                '<td><span class="hub-badge ' + (r.delta > 0 ? 'hub-badge-lam' : 'hub-badge-nghi') + '">' + (r.delta > 0 ? '+' : '') + esc(r.delta) + ' Xu</span></td>' +
                '<td>' + esc(r.balance_after) + ' Xu</td>' +
                '<td>' + esc(r.note || '—') + '</td>' +
                '<td><small>' + esc(r.actor_ma) + '</small></td></tr>';
            }).join('') + '</tbody></table></div>' : '<div class="hub-state">Chưa có giao dịch thưởng/điều chỉnh nào trong tháng ' + esc(ym) + '.</div>';
        }).catch(function () { body.querySelector('#kg-logs').innerHTML = '<div class="hub-state">Không tải được lịch sử điều chỉnh.</div>'; });
      }

      body.querySelector('#kg-ym').addEventListener('change', function (e) { ym = e.target.value || currentYm(); loadAdj(); });
      body.querySelector('#kg-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.currentTarget, btn = f.querySelector('button[type="submit"]');
        btn.disabled = true;
        req('/api/qt/hub/kudos/grant', 'POST', { ma: f.ma.value.trim(), delta: parseInt(f.delta.value, 10), note: f.note.value.trim() })
          .then(function () { toast('Đã áp dụng điều chỉnh Xu.', 'success'); f.reset(); loadAdj(); })
          .catch(function (err) { toast(err.message, 'error'); })
          .finally(function () { btn.disabled = false; });
      });
      loadAdj();
    }

    /* Tab 4: Cấu hình định mức & 5 giá trị cốt lõi */
    function renderConfig() {
      body.innerHTML = '<div class="card card-pad"><p class="hub-sub">Đang tải cấu hình…</p></div>';
      req('/api/qt/hub/kudos/config').then(function (d) {
        var c = d.config; cfgCache = c;
        body.innerHTML =
          '<form class="card card-pad hub-stack" id="kc-form">' +
            '<div class="card-head"><div><h3>Cấu hình định mức Kudos &amp; Alpha Coin</h3><p>Áp dụng cho toàn bộ nhân sự khi cấp định mức hàng tháng và gửi Kudos.</p></div></div>' +
            '<div class="hub-grid">' +
              '<div class="hub-field"><label class="hub-label">Định mức Xu tặng mỗi tháng</label><input class="hub-input" type="number" name="monthly_give" value="' + esc(c.monthly_give) + '"></div>' +
              '<div class="hub-field"><label class="hub-label">Giới hạn Xu mỗi cặp / tháng</label><input class="hub-input" type="number" name="max_pair_month" value="' + esc(c.max_pair_month) + '"></div>' +
              '<div class="hub-field"><label class="hub-label">Tối thiểu mỗi lần tặng</label><input class="hub-input" type="number" name="min_per_send" value="' + esc(c.min_per_send) + '"></div>' +
              '<div class="hub-field"><label class="hub-label">Tối đa mỗi lần tặng</label><input class="hub-input" type="number" name="max_per_send" value="' + esc(c.max_per_send) + '"></div>' +
            '</div>' +
            '<div class="hub-field"><label class="hub-label">Bộ Giá trị cốt lõi</label>' +
              '<div class="hub-stack">' + c.values.map(function (v, i) {
                return '<div class="hub-row" data-val-row="' + i + '" data-vid="' + esc(v.id) + '">' +
                  '<input class="hub-input" style="flex:1;min-width:180px" data-vk="label" value="' + esc(v.label) + '" placeholder="Tên giá trị">' +
                  '<input class="hub-input" style="width:74px;text-align:center" data-vk="icon" value="' + esc(v.icon) + '" placeholder="Icon">' +
                  '<input class="hub-input" type="color" style="width:54px;height:40px;padding:4px" data-vk="color" value="' + esc(v.color) + '" title="Chọn màu hiển thị">' +
                '</div>';
              }).join('') + '</div>' +
            '</div>' +
            '<div class="hub-row"><button type="submit" class="btn btn-primary">Lưu cấu hình Kudos</button></div>' +
          '</form>';
        body.querySelector('#kc-form').addEventListener('submit', function (e) {
          e.preventDefault();
          var f = e.currentTarget, btn = f.querySelector('button[type="submit"]');
          var values = Array.from(f.querySelectorAll('[data-val-row]')).map(function (row) {
            return {
              id: row.dataset.vid,
              label: row.querySelector('[data-vk="label"]').value.trim(),
              icon: row.querySelector('[data-vk="icon"]').value.trim(),
              color: row.querySelector('[data-vk="color"]').value.trim()
            };
          });
          btn.disabled = true;
          req('/api/qt/hub/kudos/config', 'POST', {
            monthly_give: parseInt(f.monthly_give.value, 10),
            max_pair_month: parseInt(f.max_pair_month.value, 10),
            min_per_send: parseInt(f.min_per_send.value, 10),
            max_per_send: parseInt(f.max_per_send.value, 10),
            values: values
          }).then(function (r) { cfgCache = r.config; toast('Đã lưu cấu hình Kudos.', 'success'); })
            .catch(function (err) { toast(err.message, 'error'); })
            .finally(function () { btn.disabled = false; });
        });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được cấu hình.</div>'; });
    }

    function switchTab(t) {
      activeTab = t;
      box.querySelectorAll('[data-ka-tab]').forEach(function (x) { x.classList.toggle('is-active', x.dataset.kaTab === t); });
      if (t === 'report') renderReport();
      else if (t === 'logs') renderLogs();
      else if (t === 'grant') renderGrant();
      else renderConfig();
    }

    box.querySelector('.hub-tabs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-ka-tab]');
      if (b) switchTab(b.dataset.kaTab);
    });
    switchTab('report');
  }

  hub.modules.kudos = {
    openEmployeeView: openEmployeeView,
    closeEmployeeView: closeEmployeeView,
    mountPanel: mountPanel,
    renderInto: renderEmployeeInto,
    openAdminView: openAdminView
  };
})();
