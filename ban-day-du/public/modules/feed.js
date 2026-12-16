(function () {
  'use strict';
  var hub = window.AlphaHub = window.AlphaHub || {};
  hub.modules = hub.modules || {};
  if (hub.modules.feed) return;
  var root, drawer, lightbox, admin, focusBefore;
  var state = { q: '', loai: '', list: [], seq: 0, timer: null, busy: {}, readPending: {} };
  var reacts = [{ key: 'like', icon: '❤️' }, { key: 'clap', icon: '👏' }, { key: 'fire', icon: '🔥' }, { key: 'bulb', icon: '💡' }];
  function escHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeImage(value) {
    var s = String(value || '').trim();
    return /^(https?:\/\/|\/[^\/]|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(s) ? escHtml(s) : '';
  }
  function notice(message, type) {
    if (window.AlphaUX && typeof window.AlphaUX.toast === 'function') window.AlphaUX.toast(escHtml(message), type || 'info');
    else window.alert(message);
  }
  function request(url, method, body) {
    return fetch(url, { method: method || 'GET', credentials: 'same-origin', headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (data) { if (!data || !data.ok) throw new Error('API'); return data; });
  }
  function timeAgo(value) {
    if (!value) return '';
    var date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    var now = new Date(), diff = Math.max(0, now - date), mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Vừa xong';
    if (mins < 60) return mins + ' phút trước';
    if (mins < 1440 && date.toDateString() === now.toDateString()) return Math.floor(mins / 60) + ' giờ trước';
    var yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return 'Hôm qua';
    return date.toLocaleDateString('vi-VN');
  }
  function modal(inner, cls, close) {
    var el = document.createElement('div');
    el.className = 'hub-modal ' + cls;
    el.innerHTML = '<div class="hub-backdrop" data-feed-close></div>' + inner;
    el.addEventListener('click', function (e) { if (e.target.closest('[data-feed-close]')) close(); });
    document.body.appendChild(el);
    return el;
  }
  function findPost(id) { return state.list.find(function (p) { return String(p.id) === String(id); }); }
  function markRead(post) {
    if (!post || post.doc_at || state.readPending[post.id]) return;
    state.readPending[post.id] = true;
    request('/api/tb', 'POST', { id: post.id }).then(function () {
      post.doc_at = new Date().toISOString();
      var card = root && root.querySelector('[data-feed-card="' + CSS.escape(String(post.id)) + '"]');
      if (card) { var badge = card.querySelector('.hub-feed-new'); if (badge) badge.remove(); }
    }).catch(function () {}).finally(function () { delete state.readPending[post.id]; });
  }
  function renderPoll(poll, postId) {
    if (!poll) return '';
    var voted = Array.isArray(poll.my_vote) && poll.my_vote.length > 0, show = voted || poll.closed;
    var options = Array.isArray(poll.options) ? poll.options : [];
    return '<div class="hub-poll" data-poll-id="' + escHtml(poll.id) + '"><div class="hub-poll-head"><strong>' + escHtml(poll.cau_hoi) + '</strong>' + (poll.closed ? '<span>Đã đóng</span>' : '') + '</div><div class="hub-poll-options">' + options.map(function (o) {
      var pct = Math.max(0, Math.min(100, Number(o.pct) || 0));
      var chosen = voted && poll.my_vote.some(function (v) { return Number(v) === Number(o.i); });
      return '<button type="button" class="hub-poll-option' + (chosen ? ' is-chosen' : '') + '" data-feed-vote="' + escHtml(postId) + '" data-option="' + escHtml(o.i) + '"' + (show ? ' disabled' : '') + ' aria-pressed="' + chosen + '"><span class="hub-poll-bar" style="width:' + (show ? pct : 0) + '%"></span><span class="hub-poll-label">' + escHtml(o.label) + '</span>' + (show ? '<span class="hub-poll-pct">' + escHtml(pct) + '% · ' + escHtml(o.count || 0) + '</span>' : '') + '</button>';
    }).join('') + '</div>' + (!show && poll.multi ? '<button type="button" class="hub-primary hub-poll-submit" data-feed-vote-submit="' + escHtml(postId) + '" disabled>Gửi bình chọn</button>' : '') + '<small>' + escHtml(poll.total_votes || 0) + ' lượt bình chọn' + (poll.han ? ' · Hạn: ' + escHtml(new Date(poll.han).toLocaleDateString('vi-VN')) : '') + '</small></div>';
  }
  function renderCard(p) {
    var image = safeImage(p.anh_url);
    var content = String(p.noi_dung || ''), long = content.length > 450;
    return '<article class="hub-feed-card" data-feed-card="' + escHtml(p.id) + '"><div class="hub-feed-author"><span class="hub-feed-author-icon">' + escHtml(String(p.nguoi || 'A').trim().charAt(0).toUpperCase()) + '</span><div><strong>' + escHtml(p.nguoi || 'Alpha Books') + '</strong><small>' + escHtml(timeAgo(p.at)) + '</small></div>' + (!p.doc_at ? '<span class="hub-feed-new">Mới</span>' : '') + '</div><h2>' + escHtml(p.tieu_de) + '</h2><div class="hub-feed-body' + (long ? ' is-clamped' : '') + '">' + escHtml(content) + '</div>' + (long ? '<button type="button" class="hub-feed-more" data-feed-more>Xem thêm</button>' : '') + (image ? '<button type="button" class="hub-feed-image" data-feed-image="' + escHtml(p.id) + '" aria-label="Phóng to ảnh bài viết"><img src="' + image + '" loading="lazy" alt="Ảnh bài viết"></button>' : '') + renderPoll(p.poll, p.id) + '<div class="hub-feed-actions">' + reacts.map(function (r) {
      return '<button type="button" class="hub-react' + (p.my_react === r.key ? ' is-active' : '') + '" data-feed-react="' + escHtml(p.id) + '" data-react="' + r.key + '" aria-pressed="' + (p.my_react === r.key) + '"><span>' + r.icon + '</span><b>' + escHtml((p.reactions || {})[r.key] || 0) + '</b></button>';
    }).join('') + '<button type="button" class="hub-react hub-comment-action" data-feed-comments="' + escHtml(p.id) + '">💬 <span>Bình luận</span> <b>' + escHtml(p.cmt_count || 0) + '</b></button></div></article>';
  }
  function renderList() {
    if (!root) return;
    var target = root.querySelector('.hub-feed-list');
    target.innerHTML = state.list.length ? state.list.map(renderCard).join('') : '<div class="hub-state"><strong>Chưa có bài viết</strong><p>Thử từ khóa hoặc bộ lọc khác.</p></div>';
  }
  function loadFeed() {
    if (!root) return;
    var seq = ++state.seq;
    root.querySelector('.hub-feed-list').innerHTML = '<div class="hub-state"><strong>Đang tải Bảng tin…</strong></div>';
    request('/api/hub/feed?' + new URLSearchParams({ q: state.q, loai: state.loai })).then(function (data) {
      if (!root || seq !== state.seq) return;
      state.list = Array.isArray(data.list) ? data.list : [];
      renderList();
    }).catch(function () {
      if (!root || seq !== state.seq) return;
      root.querySelector('.hub-feed-list').innerHTML = '<div class="hub-state"><strong>Chưa tải được Bảng tin</strong><button type="button" class="hub-primary" data-feed-retry>Thử lại</button></div>';
    });
  }
  function closeDrawer() { if (drawer) { drawer.remove(); drawer = null; } }
  function closeLightbox() { if (lightbox) { lightbox.remove(); lightbox = null; } }
  function closeEmployeeView() {
    state.seq++; clearTimeout(state.timer); closeDrawer(); closeLightbox();
    if (root) { root.remove(); root = null; }
    document.querySelectorAll('.nvx-nav [data-hub-feed]').forEach(function (b) { b.classList.remove('on'); b.removeAttribute('aria-current'); });
    if (focusBefore && focusBefore.isConnected) focusBefore.focus();
  }
  function renderComments(list, isAdmin) {
    return (Array.isArray(list) && list.length ? list.map(function (c) {
      return '<div class="hub-comment"><div><strong>' + escHtml(c.ten || c.ma || 'Nhân viên') + '</strong><small>' + escHtml(timeAgo(c.at)) + (c.an ? ' · Đã ẩn' : '') + '</small></div><p>' + escHtml(c.nd) + '</p>' + (isAdmin ? '<button type="button" data-feed-hide="' + escHtml(c.id) + '" data-hidden="' + (c.an ? 1 : 0) + '">' + (c.an ? 'Hiện' : 'Ẩn') + '</button>' : c.mine ? '<button type="button" data-feed-delete="' + escHtml(c.id) + '">Xóa</button>' : '') + '</div>';
    }).join('') : '<div class="hub-state"><p>Chưa có bình luận.</p></div>');
  }
  function openComments(postId, isAdmin) {
    closeDrawer();
    var post = findPost(postId);
    if (!isAdmin) markRead(post);
    drawer = modal('<section class="hub-comment-drawer" role="dialog" aria-modal="true" aria-labelledby="hub-comment-title"><header><div><small>ALPHA FEED</small><h2 id="hub-comment-title">Bình luận</h2></div><button type="button" class="hub-close" data-feed-close aria-label="Đóng">×</button></header><div class="hub-comment-list"><div class="hub-state">Đang tải…</div></div>' + (isAdmin ? '' : '<form class="hub-comment-form"><textarea name="nd" maxlength="1000" required placeholder="Viết bình luận…" aria-label="Nội dung bình luận"></textarea><button type="submit" class="hub-primary">Gửi</button></form>') + '</section>', 'hub-comment-modal', closeDrawer);
    function refresh() {
      request('/api/hub/feed/comments?tb_id=' + encodeURIComponent(postId)).then(function (data) {
        if (drawer) drawer.querySelector('.hub-comment-list').innerHTML = renderComments(data.list, isAdmin);
      }).catch(function () { if (drawer) drawer.querySelector('.hub-comment-list').innerHTML = '<div class="hub-state">Chưa tải được bình luận.</div>'; });
    }
    drawer.addEventListener('click', function (e) {
      var del = e.target.closest('[data-feed-delete]'), hide = e.target.closest('[data-feed-hide]');
      if (del) request('/api/hub/feed/comments?id=' + encodeURIComponent(del.dataset.feedDelete), 'DELETE').then(function (data) {
        if (post) { post.cmt_count = data.cmt_count; renderList(); } refresh();
      }).catch(function () { notice('Không xóa được bình luận.', 'error'); });
      if (hide) request('/api/qt/hub/feed/comment-hide', 'POST', { id: hide.dataset.feedHide, an: hide.dataset.hidden === '1' ? 0 : 1 }).then(refresh).catch(function () { notice('Không cập nhật được bình luận.', 'error'); });
    });
    if (!isAdmin) drawer.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      var form = e.currentTarget, nd = form.querySelector('[name="nd"]').value.trim(), button = form.querySelector('button');
      if (!nd) return;
      button.disabled = true;
      request('/api/hub/feed/comments', 'POST', { tb_id: postId, nd: nd }).then(function (data) {
        form.reset(); if (post) { post.cmt_count = data.cmt_count; renderList(); } refresh();
      }).catch(function () { notice('Không gửi được bình luận.', 'error'); }).finally(function () { if (drawer) button.disabled = false; });
    });
    refresh();
    drawer.querySelector('.hub-close').focus();
  }
  function vote(post, choices) {
    if (!post || !post.poll || state.busy[post.id] || !choices.length) return;
    state.busy[post.id] = true;
    request('/api/hub/feed/vote', 'POST', { poll_id: post.poll.id, chon: choices }).then(function (data) {
      post.poll = data.poll; renderList();
    }).catch(function () { notice('Không gửi được bình chọn.', 'error'); }).finally(function () { delete state.busy[post.id]; });
  }
  function openEmployeeView() {
    if (root) return;
    focusBefore = document.activeElement;
    document.querySelectorAll('.nvx-nav [data-hub-feed]').forEach(function (b) { b.classList.add('on'); b.setAttribute('aria-current', 'page'); });
    root = modal('<section class="hub-view hub-feed-view" role="dialog" aria-modal="true" aria-labelledby="hub-feed-title"><header class="hub-view-head"><div><small>ALPHA BOOKS · FEED</small><h1 id="hub-feed-title">Bảng tin nội bộ</h1><p>Tin tức, bình chọn và trao đổi cùng đồng nghiệp.</p></div><button type="button" class="hub-close" data-feed-close aria-label="Đóng Bảng tin">×</button></header><div class="hub-search"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></svg><input type="search" placeholder="Tìm bài viết…" aria-label="Tìm bài viết" autocomplete="off"></div><div class="hub-chips hub-feed-filters" role="group" aria-label="Lọc Bảng tin"><button type="button" class="hub-chip is-active" data-feed-filter="" aria-pressed="true">Tất cả</button><button type="button" class="hub-chip" data-feed-filter="poll" aria-pressed="false">Có bình chọn</button><button type="button" class="hub-chip" data-feed-filter="unread" aria-pressed="false">Chưa đọc</button></div><div class="hub-feed-list" aria-live="polite"></div></section>', 'hub-feed-modal', closeEmployeeView);
    root.addEventListener('input', function (e) { if (e.target.matches('.hub-search input')) { state.q = e.target.value; state.seq++; clearTimeout(state.timer); state.timer = setTimeout(loadFeed, 250); } });
    root.addEventListener('click', function (e) {
      var filter = e.target.closest('[data-feed-filter]');
      if (filter) {
        state.loai = filter.dataset.feedFilter;
        root.querySelectorAll('[data-feed-filter]').forEach(function (b) { var on = b === filter; b.classList.toggle('is-active', on); b.setAttribute('aria-pressed', on); });
        loadFeed(); return;
      }
      if (e.target.closest('[data-feed-retry]')) { loadFeed(); return; }
      var more = e.target.closest('[data-feed-more]');
      if (more) { more.previousElementSibling.classList.toggle('is-clamped'); more.textContent = more.previousElementSibling.classList.contains('is-clamped') ? 'Xem thêm' : 'Thu gọn'; return; }
      var image = e.target.closest('[data-feed-image]');
      if (image) {
        var p = findPost(image.dataset.feedImage), src = p && safeImage(p.anh_url);
        if (src) { closeLightbox(); lightbox = modal('<div class="hub-feed-lightbox" role="dialog" aria-modal="true" aria-label="Ảnh bài viết"><button type="button" class="hub-close" data-feed-close aria-label="Đóng">×</button><img src="' + src + '" alt="Ảnh bài viết"></div>', 'hub-lightbox-modal', closeLightbox); }
        return;
      }
      var react = e.target.closest('[data-feed-react]');
      if (react) {
        var post = findPost(react.dataset.feedReact);
        if (!post || state.busy[post.id]) return;
        state.busy[post.id] = true; markRead(post);
        request('/api/hub/feed/react', 'POST', { tb_id: post.id, loai: react.dataset.react }).then(function (data) {
          post.my_react = data.my_react; post.reactions = data.reactions; renderList();
        }).catch(function () { notice('Không cập nhật được cảm xúc.', 'error'); }).finally(function () { delete state.busy[post.id]; });
        return;
      }
      var comments = e.target.closest('[data-feed-comments]');
      if (comments) { openComments(comments.dataset.feedComments, false); return; }
      var option = e.target.closest('[data-feed-vote]');
      if (option) {
        var votedPost = findPost(option.dataset.feedVote);
        if (!votedPost || !votedPost.poll) return;
        if (!votedPost.poll.multi) { vote(votedPost, [Number(option.dataset.option)]); return; }
        option.classList.toggle('is-selected');
        option.setAttribute('aria-pressed', option.classList.contains('is-selected'));
        var send = option.closest('.hub-poll').querySelector('[data-feed-vote-submit]');
        if (send) send.disabled = !option.closest('.hub-poll').querySelector('.is-selected');
        return;
      }
      var submit = e.target.closest('[data-feed-vote-submit]');
      if (submit) {
        var pollEl = submit.closest('.hub-poll');
        vote(findPost(submit.dataset.feedVoteSubmit), Array.from(pollEl.querySelectorAll('.is-selected')).map(function (b) { return Number(b.dataset.option); }));
      }
    });
    root.querySelector('.hub-search input').focus();
    loadFeed();
  }
  function closeAdminView() { closeDrawer(); if (admin) { admin.remove(); admin = null; } }
  function pollFields(poll) {
    var options = poll && Array.isArray(poll.options) ? poll.options.map(function (o) { return o.label; }) : ['', ''];
    while (options.length < 2) options.push('');
    var han = poll && poll.han ? new Date(poll.han).toISOString().slice(0, 10) : '';
    return '<div class="hub-poll-editor"><label>Câu hỏi<input name="cau_hoi" maxlength="300" value="' + escHtml(poll && poll.cau_hoi || '') + '" placeholder="Bạn nghĩ sao về…?"></label><div class="hub-poll-edit-options">' + options.map(function (o) { return '<div class="hub-poll-edit-row"><input class="hub-poll-edit-option" maxlength="200" value="' + escHtml(o) + '" placeholder="Lựa chọn"><button type="button" data-poll-remove aria-label="Xóa lựa chọn">×</button></div>'; }).join('') + '</div><button type="button" class="hub-secondary" data-poll-add>+ Thêm lựa chọn</button><label class="hub-feed-check"><input type="checkbox" name="multi"' + (poll && poll.multi ? ' checked' : '') + '> Cho phép chọn nhiều</label><label>Ngày hết hạn (tùy chọn)<input type="date" name="han" value="' + escHtml(han) + '"></label></div>';
  }
  function pollValue(container) {
    var question = container.querySelector('[name="cau_hoi"]').value.trim();
    var options = Array.from(container.querySelectorAll('.hub-poll-edit-option')).map(function (el) { return el.value.trim(); });
    if (!question || options.length < 2 || options.length > 6 || options.some(function (o) { return !o; })) throw new Error('Nhập câu hỏi và 2–6 lựa chọn bình chọn.');
    var date = container.querySelector('[name="han"]').value;
    return { cau_hoi: question, options: options, multi: container.querySelector('[name="multi"]').checked ? 1 : 0, han: date ? new Date(date + 'T23:59:59+07:00').getTime() : null };
  }
  function addPollRow(container) {
    var list = container.querySelector('.hub-poll-edit-options');
    if (list.children.length >= 6) return;
    var row = document.createElement('div');
    row.className = 'hub-poll-edit-row';
    row.innerHTML = '<input class="hub-poll-edit-option" maxlength="200" placeholder="Lựa chọn"><button type="button" data-poll-remove aria-label="Xóa lựa chọn">×</button>';
    list.appendChild(row);
    row.querySelector('input').focus();
  }
  function adminTab(tab) {
    if (!admin) return;
    admin.querySelectorAll('[data-admin-tab]').forEach(function (b) {
      var active = b.dataset.adminTab === tab;
      b.classList.toggle('is-active', active); b.setAttribute('aria-selected', active);
    });
    admin.querySelector('.hub-feed-compose').hidden = tab !== 'compose';
    admin.querySelector('.hub-feed-stats').hidden = tab !== 'stats';
    if (tab === 'stats') loadStats();
  }
  function loadStats() {
    if (!admin) return;
    var target = admin.querySelector('.hub-feed-stats');
    target.innerHTML = '<div class="hub-state">Đang tải thống kê…</div>';
    request('/api/qt/hub/feed/stats').then(function (data) {
      if (!admin) return;
      var list = Array.isArray(data.list) ? data.list : [];
      target.innerHTML = list.length ? list.map(function (p) {
        var poll = p.poll, votes = poll && poll.total_votes != null ? poll.total_votes : 0;
        return '<article class="hub-feed-stat-card"><div><h3>' + escHtml(p.tieu_de) + '</h3><small>' + escHtml(p.nguoi) + ' · ' + escHtml(timeAgo(p.at)) + '</small></div><div class="hub-feed-stat-numbers"><span><b>' + escHtml(p.n || 0) + '</b> người nhận</span><span><b>' + escHtml(p.doc_count || 0) + '</b> lượt xem</span><span><b>' + escHtml(p.react_count || 0) + '</b> cảm xúc</span><span><b>' + escHtml(p.cmt_count || 0) + '</b> bình luận</span><span><b>' + escHtml(votes) + '</b> phiếu</span>' + (p.cmt_hidden ? '<span>' + escHtml(p.cmt_hidden) + ' đã ẩn</span>' : '') + '</div><div class="hub-feed-stat-actions"><button type="button" data-admin-comments="' + escHtml(p.id) + '">Bình luận</button><button type="button" data-admin-poll="' + escHtml(p.id) + '">Gắn/Sửa Poll</button></div></article>';
      }).join('') : '<div class="hub-state"><strong>Chưa có bài viết</strong></div>';
      admin._stats = list;
    }).catch(function () { if (admin) target.innerHTML = '<div class="hub-state"><strong>Chưa tải được thống kê</strong><button type="button" class="hub-primary" data-stats-retry>Thử lại</button></div>'; });
  }
  function openPollEditor(postId) {
    if (!admin) return;
    var post = (admin._stats || []).find(function (p) { return String(p.id) === String(postId); });
    if (!post) return;
    closeDrawer();
    drawer = modal('<section class="hub-comment-drawer hub-poll-manage" role="dialog" aria-modal="true" aria-labelledby="hub-poll-manage-title"><header><div><small>ALPHA FEED</small><h2 id="hub-poll-manage-title">Gắn/Sửa Poll</h2></div><button type="button" class="hub-close" data-feed-close aria-label="Đóng">×</button></header><form class="hub-poll-manage-form">' + pollFields(post.poll) + '<div class="hub-feed-form-actions"><button type="submit" class="hub-primary">Lưu Poll</button>' + (post.poll ? '<button type="button" class="hub-danger" data-poll-delete>Xóa Poll</button>' : '') + '</div></form></section>', 'hub-comment-modal', closeDrawer);
    drawer.addEventListener('click', function (e) {
      if (e.target.closest('[data-poll-add]')) addPollRow(drawer);
      var remove = e.target.closest('[data-poll-remove]');
      if (remove && drawer.querySelectorAll('.hub-poll-edit-row').length > 2) remove.closest('.hub-poll-edit-row').remove();
      if (e.target.closest('[data-poll-delete]')) {
        if (!window.confirm('Xóa Poll khỏi bài viết này?')) return;
        request('/api/qt/hub/feed/poll', 'POST', { tb_id: postId, xoa: true }).then(function () { notice('Đã xóa Poll.', 'success'); closeDrawer(); loadStats(); }).catch(function () { notice('Không xóa được Poll.', 'error'); });
      }
    });
    drawer.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      var value;
      try { value = pollValue(drawer); } catch (err) { notice(err.message, 'error'); return; }
      var button = drawer.querySelector('[type="submit"]'); button.disabled = true;
      request('/api/qt/hub/feed/poll', 'POST', Object.assign({ tb_id: postId }, value)).then(function () {
        notice('Đã lưu Poll.', 'success'); closeDrawer(); loadStats();
      }).catch(function () { notice('Không lưu được Poll.', 'error'); if (drawer) button.disabled = false; });
    });
    drawer.querySelector('.hub-close').focus();
  }
  function openAdminView() {
    if (admin) return;
    focusBefore = document.activeElement;
    admin = modal('<section class="hub-view hub-feed-admin-view" role="dialog" aria-modal="true" aria-labelledby="hub-feed-admin-title"><header class="hub-view-head"><div><small>ALPHA HUB · QUẢN TRỊ</small><h1 id="hub-feed-admin-title">Bảng tin &amp; Poll</h1><p>Đăng bài và theo dõi tương tác nội bộ.</p></div><button type="button" class="hub-close" data-feed-close aria-label="Đóng">×</button></header><div class="hub-feed-admin-tabs" role="tablist"><button type="button" role="tab" data-admin-tab="compose" class="is-active" aria-selected="true">Đăng bài mới</button><button type="button" role="tab" data-admin-tab="stats" aria-selected="false">Thống kê &amp; Kiểm duyệt</button></div><form class="hub-feed-compose"><label>Tiêu đề<input name="tieu_de" maxlength="200" required placeholder="Tiêu đề bài viết"></label><label>Nội dung<textarea name="noi_dung" maxlength="6000" required placeholder="Nội dung thông báo…"></textarea></label><label>Đối tượng<select name="den"><option value="all">Toàn công ty</option></select></label><label>Ảnh bài viết <small>(tối đa 600KB)</small><input type="file" name="anh_file" accept="image/png,image/jpeg,image/webp"></label><div class="hub-feed-image-preview" hidden><img alt="Xem trước ảnh"><button type="button" data-remove-image>Xóa ảnh</button></div><label class="hub-feed-check"><input type="checkbox" name="use_poll"> + Đính kèm Bình chọn (Poll)</label><div class="hub-feed-compose-poll" hidden>' + pollFields(null) + '</div><div class="hub-feed-form-actions"><button type="submit" class="hub-primary">Đăng bài</button></div></form><div class="hub-feed-stats" hidden></div></section>', 'hub-feed-admin-modal', closeAdminView);
    admin._image = '';
    admin.addEventListener('click', function (e) {
      var tab = e.target.closest('[data-admin-tab]'); if (tab) { adminTab(tab.dataset.adminTab); return; }
      if (e.target.closest('[data-poll-add]')) { addPollRow(admin); return; }
      var remove = e.target.closest('[data-poll-remove]');
      if (remove && admin.querySelectorAll('.hub-poll-edit-row').length > 2) { remove.closest('.hub-poll-edit-row').remove(); return; }
      if (e.target.closest('[data-remove-image]')) {
        admin._image = ''; admin.querySelector('[name="anh_file"]').value = '';
        admin.querySelector('.hub-feed-image-preview').hidden = true; return;
      }
      if (e.target.closest('[data-stats-retry]')) { loadStats(); return; }
      var comments = e.target.closest('[data-admin-comments]'); if (comments) { openComments(comments.dataset.adminComments, true); return; }
      var poll = e.target.closest('[data-admin-poll]'); if (poll) openPollEditor(poll.dataset.adminPoll);
    });
    admin.querySelector('[name="use_poll"]').addEventListener('change', function (e) { admin.querySelector('.hub-feed-compose-poll').hidden = !e.target.checked; });
    admin.querySelector('[name="anh_file"]').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0], input = e.target;
      if (!file) return;
      if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 600 * 1024) { notice('Chọn ảnh PNG, JPG hoặc WebP tối đa 600KB.', 'error'); input.value = ''; return; }
      var reader = new FileReader();
      reader.onload = function () {
        if (!admin || input.files[0] !== file) return;
        admin._image = String(reader.result || '');
        var preview = admin.querySelector('.hub-feed-image-preview');
        preview.querySelector('img').src = admin._image; preview.hidden = false;
      };
      reader.readAsDataURL(file);
    });
    admin.querySelector('.hub-feed-compose').addEventListener('submit', function (e) {
      e.preventDefault();
      var form = e.currentTarget, poll = null;
      try { if (form.querySelector('[name="use_poll"]').checked) poll = pollValue(form.querySelector('.hub-feed-compose-poll')); }
      catch (err) { notice(err.message, 'error'); return; }
      var button = form.querySelector('[type="submit"]'); button.disabled = true;
      request('/api/qt/hub/feed/post', 'POST', {
        tieu_de: form.querySelector('[name="tieu_de"]').value.trim(),
        noi_dung: form.querySelector('[name="noi_dung"]').value.trim(),
        cty: '', den: { all: 1 }, anh: admin._image || '', popup: 0, poll: poll
      }).then(function () {
        notice('Đã đăng bài viết.', 'success');
        if (!admin) return;
        form.reset(); admin._image = ''; admin.querySelector('.hub-feed-image-preview').hidden = true;
        admin.querySelector('.hub-feed-compose-poll').hidden = true;
        adminTab('stats');
      }).catch(function () { notice('Không đăng được bài viết.', 'error'); }).finally(function () { if (admin) button.disabled = false; });
    });
    admin.querySelector('.hub-close').focus();
  }
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (lightbox) closeLightbox(); else if (drawer) closeDrawer(); else if (admin) closeAdminView(); else if (root) closeEmployeeView();
  });
  hub.modules.feed = { openEmployeeView: openEmployeeView, closeEmployeeView: closeEmployeeView, openAdminView: openAdminView };
})();
