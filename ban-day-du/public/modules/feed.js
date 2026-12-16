(function () {
  'use strict';
  var hub = window.AlphaHub = window.AlphaHub || {};
  hub.modules = hub.modules || {};
  var esc = function (v) { return hub.escHtml ? hub.escHtml(v) : String(v == null ? '' : v); };
  var toast = function (m, t) { if (hub.toast) hub.toast(m, t); else window.alert(m); };

  var root = null;
  var state = { q: '', loai: '', list: [], seq: 0, timer: null, busy: {}, commentPostId: null };
  var reacts = [{ k: 'like', i: '❤️' }, { k: 'clap', i: '👏' }, { k: 'fire', i: '🔥' }, { k: 'bulb', i: '💡' }];

  function req(url, method, body) {
    return fetch(url, {
      method: method || 'GET', credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { if (!d || !d.ok) throw new Error(d && d.loi || 'API'); return d; });
  }

  function safeImg(v) {
    var s = String(v || '').trim();
    return /^(https?:\/\/|\/[^\/]|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(s) ? esc(s) : '';
  }

  function timeAgo(v) {
    if (!v) return '';
    var d = new Date(v); if (!Number.isFinite(d.getTime())) return '';
    var diff = Math.max(0, Date.now() - d.getTime()), m = Math.floor(diff / 60000);
    if (m < 1) return 'Vừa xong';
    if (m < 60) return m + ' phút trước';
    if (m < 1440) return Math.floor(m / 60) + ' giờ trước';
    return d.toLocaleDateString('vi-VN');
  }

  function findPost(id) { return state.list.find(function (p) { return String(p.id) === String(id); }); }

  function markRead(post) {
    if (!post || post.doc_at) return;
    post.doc_at = Date.now();
    req('/api/tb', 'POST', { id: post.id }).catch(function () {});
  }

  function pollHtml(poll, postId) {
    if (!poll) return '';
    var voted = Array.isArray(poll.my_vote) && poll.my_vote.length > 0;
    var show = voted || poll.closed;
    var opts = Array.isArray(poll.options) ? poll.options : [];
    return '<div class="hub-poll" data-poll-id="' + esc(poll.id) + '">' +
      '<div class="hub-poll-head"><strong>' + esc(poll.cau_hoi) + '</strong>' + (poll.closed ? '<span class="hub-badge hub-badge-khac">Đã đóng</span>' : '') + '</div>' +
      '<div class="hub-poll-options">' + opts.map(function (o) {
        var pct = Math.max(0, Math.min(100, Number(o.pct) || 0));
        var chosen = voted && poll.my_vote.some(function (x) { return Number(x) === Number(o.i); });
        return '<button type="button" class="hub-poll-option' + (chosen ? ' is-chosen' : '') + '" data-vote-post="' + esc(postId) + '" data-vote-opt="' + esc(o.i) + '"' + (poll.closed ? ' disabled' : '') + '>' +
          '<span class="hub-poll-bar" style="width:' + (show ? pct : 0) + '%"></span>' +
          '<span class="hub-poll-label">' + esc(o.label) + '</span>' +
          (show ? '<span class="hub-poll-pct">' + pct + '% · ' + esc(o.count || 0) + '</span>' : '') +
        '</button>';
      }).join('') + '</div>' +
      '<div class="hub-sub" style="margin-top:8px;font-size:12px">' + esc(poll.total_votes || 0) + ' lượt bình chọn' + (poll.han ? ' · Hạn: ' + esc(new Date(poll.han).toLocaleDateString('vi-VN')) : '') + '</div>' +
    '</div>';
  }

  function cardHtml(p) {
    var img = safeImg(p.anh_url);
    var body = String(p.noi_dung || ''), long = body.length > 420;
    return '<article class="hub-feed-card" data-post="' + esc(p.id) + '">' +
      '<div class="hub-feed-author">' +
        '<span class="hub-feed-author-ico">' + esc(String(p.nguoi || 'A').trim().charAt(0).toUpperCase()) + '</span>' +
        '<div><strong>' + esc(p.nguoi || 'Alpha Books') + '</strong><small>' + esc(timeAgo(p.at)) + '</small></div>' +
        (!p.doc_at ? '<span class="hub-badge hub-badge-new">Mới</span>' : '') +
      '</div>' +
      '<h2>' + esc(p.tieu_de) + '</h2>' +
      '<div class="hub-feed-body' + (long ? ' is-clamped' : '') + '">' + esc(body) + '</div>' +
      (long ? '<button type="button" class="hub-link-btn" data-more>Xem thêm</button>' : '') +
      (img ? '<img class="hub-feed-img" src="' + img + '" loading="lazy" alt="Ảnh bài viết">' : '') +
      pollHtml(p.poll, p.id) +
      '<div class="hub-feed-actions">' +
        reacts.map(function (r) {
          return '<button type="button" class="hub-react' + (p.my_react === r.k ? ' is-active' : '') + '" data-react-post="' + esc(p.id) + '" data-react-key="' + r.k + '">' + r.i + ' <b>' + esc((p.reactions || {})[r.k] || 0) + '</b></button>';
        }).join('') +
        '<button type="button" class="hub-react" data-open-cmt="' + esc(p.id) + '">💬 Bình luận <b>' + esc(p.cmt_count || 0) + '</b></button>' +
      '</div>' +
    '</article>';
  }

  function renderCommentsInline(postId) {
    if (!root) return;
    state.commentPostId = postId;
    var post = findPost(postId);
    markRead(post);
    root.innerHTML =
      '<div class="hub-head"><div class="hub-head-left">' +
        '<button type="button" class="hub-back" data-feed-back>‹ Quay lại bảng tin</button>' +
        '<span class="hub-kicker">Thảo luận bài viết</span>' +
        '<h1 class="hub-title">' + esc(post ? post.tieu_de : 'Bình luận') + '</h1>' +
      '</div></div>' +
      '<div class="hub-stack">' +
        '<form class="hub-card hub-stack" id="hub-cmt-form">' +
          '<textarea class="hub-textarea" name="nd" maxlength="1000" required placeholder="Viết bình luận của bạn…"></textarea>' +
          '<div class="hub-row"><button type="submit" class="hub-btn hub-btn-pri">Gửi bình luận</button></div>' +
        '</form>' +
        '<div class="hub-stack" id="hub-cmt-list"><div class="hub-state">Đang tải bình luận…</div></div>' +
      '</div>';
    window.scrollTo(0, 0);

    function refresh() {
      req('/api/hub/feed/comments?tb_id=' + encodeURIComponent(postId)).then(function (d) {
        var box = root && root.querySelector('#hub-cmt-list');
        if (!box) return;
        var list = Array.isArray(d.list) ? d.list : [];
        box.innerHTML = list.length ? list.map(function (c) {
          return '<div class="hub-comment-item"><div class="hub-row-between"><strong>' + esc(c.ten || c.ma) + '</strong><small class="hub-sub">' + esc(timeAgo(c.at)) + '</small></div><p>' + esc(c.nd) + '</p>' +
            (c.mine ? '<div style="margin-top:8px"><button type="button" class="hub-btn hub-btn-sm hub-btn-danger" data-del-cmt="' + esc(c.id) + '">Xóa</button></div>' : '') +
          '</div>';
        }).join('') : '<div class="hub-state"><strong>Chưa có bình luận nào</strong><p>Hãy là người đầu tiên chia sẻ ý kiến.</p></div>';
      }).catch(function () {
        var box = root && root.querySelector('#hub-cmt-list');
        if (box) box.innerHTML = '<div class="hub-state">Không tải được bình luận.</div>';
      });
    }

    var form = root.querySelector('#hub-cmt-form');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var ta = form.querySelector('textarea'), nd = ta.value.trim(), btn = form.querySelector('button');
      if (!nd) return;
      btn.disabled = true;
      req('/api/hub/feed/comments', 'POST', { tb_id: postId, nd: nd }).then(function (d) {
        ta.value = '';
        if (post) post.cmt_count = d.cmt_count;
        refresh();
      }).catch(function () { toast('Không gửi được bình luận.', 'error'); }).finally(function () { btn.disabled = false; });
    });
    root.querySelector('#hub-cmt-list').addEventListener('click', function (e) {
      var del = e.target.closest('[data-del-cmt]');
      if (!del) return;
      req('/api/hub/feed/comments?id=' + encodeURIComponent(del.dataset.delCmt), 'DELETE').then(function (d) {
        if (post) post.cmt_count = d.cmt_count;
        refresh();
      }).catch(function () { toast('Không xóa được bình luận.', 'error'); });
    });
    refresh();
  }

  function renderFeedList() {
    if (!root || state.commentPostId) return;
    var el = root.querySelector('#hub-feed-list');
    if (!el) return;
    el.innerHTML = state.list.length
      ? state.list.map(cardHtml).join('')
      : '<div class="hub-state"><strong>Chưa có bài viết</strong><p>Thử từ khóa hoặc bộ lọc khác.</p></div>';
  }

  function renderFeedShell() {
    if (!root) return;
    state.commentPostId = null;
    root.innerHTML =
      '<div class="hub-head"><div class="hub-head-left">' +
        '<button type="button" class="hub-back hub-back-mobile-only" data-feed-close>‹ Quay lại</button>' +
        '<span class="hub-kicker">Alpha Books · Feed</span>' +
        '<h1 class="hub-title">Bảng tin nội bộ</h1>' +
        '<p class="hub-sub">Thông báo, bình chọn và trao đổi trực tiếp cùng đồng nghiệp.</p>' +
      '</div></div>' +
      '<div class="hub-search"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></svg><input type="search" value="' + esc(state.q) + '" placeholder="Tìm bài viết…" autocomplete="off"></div>' +
      '<div class="hub-chips" style="margin-bottom:14px">' +
        [['', 'Tất cả'], ['poll', 'Có bình chọn'], ['unread', 'Chưa đọc']].map(function (x) {
          return '<button type="button" class="hub-chip' + (state.loai === x[0] ? ' is-active' : '') + '" data-feed-filter="' + x[0] + '">' + x[1] + '</button>';
        }).join('') +
      '</div>' +
      '<div class="hub-stack" id="hub-feed-list"><div class="hub-state"><strong>Đang tải bảng tin…</strong></div></div>';
    if (state.list.length) renderFeedList();
  }

  function loadFeed() {
    if (!root) return;
    var seq = ++state.seq;
    req('/api/hub/feed?' + new URLSearchParams({ q: state.q, loai: state.loai })).then(function (d) {
      if (!root || seq !== state.seq) return;
      state.list = Array.isArray(d.list) ? d.list : [];
      renderFeedList();
    }).catch(function () {
      if (!root || seq !== state.seq) return;
      var el = root.querySelector('#hub-feed-list');
      if (el) el.innerHTML = '<div class="hub-state"><strong>Chưa tải được bảng tin</strong><button type="button" class="hub-btn hub-btn-pri" data-feed-retry>Thử lại</button></div>';
    });
  }

  function closeEmployeeView(restoreTab) {
    state.seq++; clearTimeout(state.timer); state.commentPostId = null;
    if (root) { root = null; if (hub.unmountInline) hub.unmountInline(restoreTab); }
  }

  function openEmployeeView() {
    root = hub.mountInline('feed', '');
    if (!root) return;
    renderFeedShell();
    root.addEventListener('input', function (e) {
      if (e.target.matches('.hub-search input')) {
        state.q = e.target.value; state.seq++; clearTimeout(state.timer); state.timer = setTimeout(loadFeed, 250);
      }
    });
    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-feed-close]')) { closeEmployeeView(true); return; }
      if (e.target.closest('[data-feed-back]')) { renderFeedShell(); loadFeed(); return; }
      if (e.target.closest('[data-feed-retry]')) { loadFeed(); return; }
      var flt = e.target.closest('[data-feed-filter]');
      if (flt) {
        state.loai = flt.dataset.feedFilter;
        root.querySelectorAll('[data-feed-filter]').forEach(function (b) { b.classList.toggle('is-active', b === flt); });
        loadFeed(); return;
      }
      var more = e.target.closest('[data-more]');
      if (more) {
        var b = more.previousElementSibling; b.classList.toggle('is-clamped');
        more.textContent = b.classList.contains('is-clamped') ? 'Xem thêm' : 'Thu gọn'; return;
      }
      var rBtn = e.target.closest('[data-react-post]');
      if (rBtn) {
        var pid = rBtn.dataset.reactPost, key = rBtn.dataset.reactKey, post = findPost(pid);
        if (!post || state.busy[pid]) return;
        state.busy[pid] = true; markRead(post);
        req('/api/hub/feed/react', 'POST', { tb_id: pid, loai: key }).then(function (d) {
          post.my_react = d.my_react; post.reactions = d.reactions; renderFeedList();
        }).catch(function () { toast('Không gửi được cảm xúc.', 'error'); }).finally(function () { delete state.busy[pid]; });
        return;
      }
      var vBtn = e.target.closest('[data-vote-post]');
      if (vBtn) {
        var vpid = vBtn.dataset.votePost, opt = Number(vBtn.dataset.voteOpt), vp = findPost(vpid);
        if (!vp || !vp.poll || vp.poll.closed || state.busy[vpid]) return;
        state.busy[vpid] = true; markRead(vp);
        req('/api/hub/feed/vote', 'POST', { poll_id: vp.poll.id, chon: [opt] }).then(function (d) {
          vp.poll = d.poll; renderFeedList(); toast('Đã ghi nhận bình chọn.', 'success');
        }).catch(function () { toast('Không gửi được bình chọn.', 'error'); }).finally(function () { delete state.busy[vpid]; });
        return;
      }
      var cBtn = e.target.closest('[data-open-cmt]');
      if (cBtn) { renderCommentsInline(cBtn.dataset.openCmt); }
    });
    loadFeed();
  }

  /* Admin Inline View on /quan-tri (#page) */
  function openAdminView() {
    var box = hub.mountAdminInline('feed',
      '<div class="page-head"><div><h1>Bảng tin &amp; Bình chọn</h1><p>Đăng bài truyền thông nội bộ kèm Poll bình chọn và theo dõi tương tác nhân viên.</p></div></div>' +
      '<div class="hub-tabs"><button type="button" class="hub-tab is-active" data-af-tab="compose">Đăng bài mới</button><button type="button" class="hub-tab" data-af-tab="stats">Thống kê &amp; Kiểm duyệt</button></div>' +
      '<div id="hub-af-body"></div>'
    );
    if (!box) return;
    var body = box.querySelector('#hub-af-body');

    function renderCompose() {
      body.innerHTML =
        '<form class="card card-pad hub-stack" id="hub-af-form">' +
          '<div class="hub-field"><label class="hub-label">Tiêu đề bài viết</label><input class="hub-input" name="tieu_de" maxlength="200" required placeholder="VD: Thông báo lịch sự kiện nội bộ tháng 12"></div>' +
          '<div class="hub-field"><label class="hub-label">Nội dung</label><textarea class="hub-textarea" name="noi_dung" maxlength="6000" required placeholder="Nhập nội dung bài viết…"></textarea></div>' +
          '<label class="hub-switch"><span><strong>Đính kèm Bình chọn (Poll)</strong><br><small class="hub-sub">Cho phép nhân viên bỏ phiếu trực tiếp ngay trên bài viết.</small></span><input type="checkbox" id="hub-af-has-poll"></label>' +
          '<div id="hub-af-poll-box" class="hub-stack" style="display:none;padding:12px;border-radius:12px;background:var(--bg-surface-subtle,var(--surface-2,#F4ECE2))">' +
            '<div class="hub-field"><label class="hub-label">Câu hỏi bình chọn</label><input class="hub-input" name="poll_q" maxlength="200" placeholder="VD: Bạn chọn khung giờ nào?"></div>' +
            '<div class="hub-field"><label class="hub-label">Các lựa chọn (mỗi dòng 1 lựa chọn, từ 2 đến 6 dòng)</label><textarea class="hub-textarea" name="poll_opts" placeholder="Lựa chọn 1\nLựa chọn 2\nLựa chọn 3"></textarea></div>' +
          '</div>' +
          '<div class="hub-row"><button type="submit" class="btn btn-primary">Đăng bài lên Bảng tin</button></div>' +
        '</form>';
      var chk = body.querySelector('#hub-af-has-poll'), pbox = body.querySelector('#hub-af-poll-box');
      chk.addEventListener('change', function () { pbox.style.display = chk.checked ? 'flex' : 'none'; });
      body.querySelector('#hub-af-form').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.currentTarget, btn = f.querySelector('button[type="submit"]');
        var payload = { tieu_de: f.tieu_de.value.trim(), noi_dung: f.noi_dung.value.trim(), den: { all: 1 } };
        if (chk.checked) {
          var opts = f.poll_opts.value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
          if (!f.poll_q.value.trim() || opts.length < 2) { toast('Nhập câu hỏi và ít nhất 2 lựa chọn Poll.', 'warning'); return; }
          payload.poll = { cau_hoi: f.poll_q.value.trim(), options: opts.slice(0, 6), multi: false };
        }
        btn.disabled = true; btn.textContent = 'Đang đăng…';
        req('/api/qt/hub/feed/post', 'POST', payload).then(function () {
          toast('Đã đăng bài lên Bảng tin nội bộ.', 'success');
          f.reset(); pbox.style.display = 'none';
        }).catch(function (err) { toast(err.message || 'Không đăng được bài.', 'error'); }).finally(function () { btn.disabled = false; btn.textContent = 'Đăng bài lên Bảng tin'; });
      });
    }

    function renderStats() {
      body.innerHTML = '<div class="card card-pad"><p class="hub-sub">Đang tải thống kê…</p></div>';
      req('/api/qt/hub/feed/stats').then(function (d) {
        var list = Array.isArray(d.list) ? d.list : [];
        body.innerHTML = '<div class="card card-pad">' + (list.length
          ? '<div class="hub-table-wrap"><table class="hub-table"><thead><tr><th>Bài viết</th><th>Đã xem</th><th>Cảm xúc</th><th>Bình luận</th><th>Poll</th><th>Kiểm duyệt</th></tr></thead><tbody>' +
            list.map(function (x) {
              return '<tr><td><strong>' + esc(x.tieu_de) + '</strong><br><small class="hub-sub">' + esc(x.nguoi || '') + ' · ' + esc(timeAgo(x.at)) + '</small></td>' +
                '<td>' + esc(x.doc_count || 0) + '/' + esc(x.n || 0) + '</td>' +
                '<td>' + esc(x.react_count || 0) + '</td>' +
                '<td>' + esc(x.cmt_count || 0) + (x.cmt_hidden ? ' (' + x.cmt_hidden + ' ẩn)' : '') + '</td>' +
                '<td>' + (x.poll ? esc(x.poll.total_votes || 0) + ' phiếu' : '—') + '</td>' +
                '<td><button type="button" class="btn sm" data-mod-cmt="' + esc(x.id) + '">Xem bình luận</button></td></tr>';
            }).join('') + '</tbody></table></div><div id="hub-af-mod" style="margin-top:14px"></div>'
          : '<div class="hub-state">Chưa có bài viết nào.</div>') + '</div>';
        body.addEventListener('click', function (e) {
          var b = e.target.closest('[data-mod-cmt]');
          if (!b) return;
          var pid = b.dataset.modCmt, mod = body.querySelector('#hub-af-mod');
          if (!mod) return;
          mod.innerHTML = '<p class="hub-sub">Đang tải bình luận…</p>';
          req('/api/hub/feed/comments?tb_id=' + encodeURIComponent(pid)).then(function (cd) {
            var cl = Array.isArray(cd.list) ? cd.list : [];
            mod.innerHTML = '<div class="hub-stack">' + (cl.length ? cl.map(function (c) {
              return '<div class="hub-comment-item"><div class="hub-row-between"><strong>' + esc(c.ten || c.ma) + (c.an ? ' (Đã ẩn)' : '') + '</strong><button type="button" class="btn sm" data-toggle-hide="' + esc(c.id) + '" data-an="' + (c.an ? 0 : 1) + '">' + (c.an ? 'Hiện lại' : 'Ẩn bình luận') + '</button></div><p>' + esc(c.nd) + '</p></div>';
            }).join('') : '<p class="hub-sub">Bài viết chưa có bình luận nào.</p>') + '</div>';
          });
        });
        body.addEventListener('click', function (e) {
          var h = e.target.closest('[data-toggle-hide]');
          if (!h) return;
          req('/api/qt/hub/feed/comment-hide', 'POST', { id: Number(h.dataset.toggleHide), an: Number(h.dataset.an) })
            .then(function () { toast('Đã cập nhật trạng thái bình luận.', 'success'); renderStats(); })
            .catch(function () { toast('Không cập nhật được.', 'error'); });
        });
      }).catch(function () { body.innerHTML = '<div class="hub-state">Không tải được thống kê.</div>'; });
    }

    box.querySelector('.hub-tabs').addEventListener('click', function (e) {
      var t = e.target.closest('[data-af-tab]');
      if (!t) return;
      box.querySelectorAll('[data-af-tab]').forEach(function (x) { x.classList.toggle('is-active', x === t); });
      if (t.dataset.afTab === 'compose') renderCompose(); else renderStats();
    });
    renderCompose();
  }

  function mountHomeFeed(container) {
    if (!container) return;
    req('/api/hub/feed').then(function (d) {
      if (!container.isConnected) return;
      var items = (Array.isArray(d.list) ? d.list : []).slice(0, 3);
      if (!items.length) { container.replaceChildren(); return; }
      container.innerHTML =
        '<section class="hub-home-feed">' +
          '<div class="hub-home-feed-head">' +
            '<span class="hub-ms-head-title">📰 Bảng tin nội bộ</span>' +
            '<button type="button" class="hub-ms-more" data-home-feed-all>Xem tất cả ›</button>' +
          '</div>' +
          '<div class="hub-home-feed-grid">' +
            items.map(function (p) {
              var totalReact = p.reactions ? ((p.reactions.like || 0) + (p.reactions.clap || 0) + (p.reactions.fire || 0) + (p.reactions.bulb || 0)) : 0;
              return '<button type="button" class="hub-home-feed-item" data-home-feed-open>' +
                '<strong>' + (!p.doc_at ? '<span class="hub-home-feed-unread" aria-label="Chưa đọc"></span>' : '') + esc(p.tieu_de || 'Thông báo') + '</strong>' +
                '<p>' + esc(p.noi_dung || '') + '</p>' +
                '<div class="hub-home-feed-meta">' +
                  '<span>' + esc(p.nguoi || 'Ban điều hành') + (p.poll ? ' · 📊 Bình chọn' : '') + '</span>' +
                  '<span>' + fmtTime(p.at) + (totalReact ? ' · 👍 ' + totalReact : '') + (p.cmt_count ? ' · 💬 ' + p.cmt_count : '') + '</span>' +
                '</div>' +
              '</button>';
            }).join('') +
          '</div>' +
        '</section>';
      container.onclick = function (e) {
        if (e.target.closest('[data-home-feed-all], [data-home-feed-open]')) hub.openEmployee('feed');
      };
    }).catch(function () { if (container.isConnected) container.replaceChildren(); });
  }

  hub.modules.feed = { openEmployeeView: openEmployeeView, closeEmployeeView: closeEmployeeView, openAdminView: openAdminView, mountHomeFeed: mountHomeFeed };
})();
