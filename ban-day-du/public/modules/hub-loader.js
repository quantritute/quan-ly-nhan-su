(function () {
  'use strict';
  var hub = window.AlphaHub = window.AlphaHub || {};
  hub.modules = hub.modules || {};
  var pending = hub._pending = hub._pending || {};

  hub.escHtml = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  hub.toast = function (message, type) {
    if (window.AlphaUX && typeof window.AlphaUX.toast === 'function') {
      window.AlphaUX.toast(hub.escHtml(message), type || 'info');
    } else {
      window.alert(message);
    }
  };

  hub.loadModule = function (name) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) return Promise.reject(new Error('Tên module không hợp lệ'));
    if (hub.modules[name]) return Promise.resolve(hub.modules[name]);
    if (pending[name]) return pending[name];
    pending[name] = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = '/modules/' + name + '.js?v=4';
      script.async = true;
      script.onload = function () {
        if (hub.modules[name]) resolve(hub.modules[name]);
        else reject(new Error('Module chưa đăng ký: ' + name));
      };
      script.onerror = function () { reject(new Error('Không tải được module: ' + name)); };
      document.head.appendChild(script);
    }).catch(function (err) { delete pending[name]; throw err; });
    return pending[name];
  };

  /* ==========================================================================
     1. Employee App (/) — Pure Inline View Engine (ZERO Popups)
     ========================================================================== */
  var empSeq = 0, activeEmp = null, savedEmpTab = null;

  function clearEmpNavActive() {
    document.querySelectorAll('.nvx-nav .hub-nav-btn').forEach(function (b) {
      b.classList.remove('on');
      b.removeAttribute('aria-current');
    });
  }

  hub.mountInline = function (name, innerHtml) {
    var scr = document.querySelector('.nvx-scr');
    if (!scr) return null;
    var old = document.getElementById('alpha-hub-inline');
    if (old) old.remove();
    var nativeOn = document.querySelector('.nvx-nav button.on:not(.hub-nav-btn)');
    if (nativeOn) { savedEmpTab = nativeOn; nativeOn.classList.remove('on'); }
    clearEmpNavActive();
    document.querySelectorAll('.nvx-nav [data-hub-' + name + ']').forEach(function (b) {
      b.classList.add('on');
      b.setAttribute('aria-current', 'page');
    });
    var page = document.createElement('div');
    page.id = 'alpha-hub-inline';
    page.className = 'hub-page hub-page-' + name;
    page.innerHTML = innerHtml;
    scr.classList.add('hub-inline-active');
    scr.appendChild(page);
    scr.scrollTop = 0;
    window.scrollTo(0, 0);
    activeEmp = name;
    return page;
  };

  hub.unmountInline = function (restoreTab) {
    var page = document.getElementById('alpha-hub-inline');
    if (page) page.remove();
    var scr = document.querySelector('.nvx-scr');
    if (scr) scr.classList.remove('hub-inline-active');
    clearEmpNavActive();
    if (restoreTab !== false && savedEmpTab && savedEmpTab.isConnected) savedEmpTab.classList.add('on');
    savedEmpTab = null;
    activeEmp = null;
  };

  hub.closeEmployeeViews = function (restoreTab) {
    empSeq++;
    ['directory', 'feed', 'milestones', 'survey', 'kudos', 'rewards', 'events'].forEach(function (k) {
      if (hub.modules[k] && typeof hub.modules[k].closeEmployeeView === 'function') {
        hub.modules[k].closeEmployeeView(restoreTab);
      }
    });
    if (activeEmp) hub.unmountInline(restoreTab);
  };

  hub.openCultureHub = function (initialTab) {
    hub.closeEmployeeViews(false);
    var seq = empSeq;
    var activeTab = initialTab || 'kudos';
    var page = hub.mountInline('culture',
      '<div class="hub-head"><div class="hub-head-left">' +
        '<button type="button" class="hub-back hub-back-mobile-only" data-culture-close>← Quay lại</button>' +
        '<span class="hub-kicker">Alpha Books · Culture</span>' +
        '<h1 class="hub-title">Gắn kết Alpha Books</h1>' +
        '<p class="hub-sub">Ghi nhận đồng nghiệp, đổi đặc quyền tri thức và tham gia CLB nội bộ.</p>' +
      '</div></div>' +
      '<div class="hub-seg" role="tablist">' +
        '<button type="button" class="hub-seg-btn" role="tab" data-culture-tab="kudos">Kudos &amp; Xu</button>' +
        '<button type="button" class="hub-seg-btn" role="tab" data-culture-tab="rewards">Đổi quà</button>' +
        '<button type="button" class="hub-seg-btn" role="tab" data-culture-tab="events">Sự kiện &amp; CLB</button>' +
      '</div>' +
      '<div data-culture-body><div class="hub-state">Đang tải…</div></div>'
    );
    if (!page) {
      hub.openEmployee(activeTab);
      return;
    }
    var bodyEl = page.querySelector('[data-culture-body]');
    function renderTab(tabName) {
      activeTab = tabName;
      if (!page.isConnected || seq !== empSeq) return;
      page.querySelectorAll('[data-culture-tab]').forEach(function (b) {
        var on = b.dataset.cultureTab === tabName;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      bodyEl.innerHTML = '<div class="hub-state">Đang tải…</div>';
      hub.loadModule(tabName).then(function (mod) {
        if (!page.isConnected || seq !== empSeq || activeTab !== tabName) return;
        if (typeof mod.mountPanel === 'function') mod.mountPanel(bodyEl);
        else if (mod.openEmployeeView) mod.openEmployeeView();
      }).catch(function () {
        if (page.isConnected && seq === empSeq) bodyEl.innerHTML = '<div class="hub-state"><strong>Không tải được phân hệ này</strong><p>Vui lòng thử lại.</p></div>';
      });
    }
    page.addEventListener('click', function (e) {
      if (e.target.closest('[data-culture-close]')) { hub.closeEmployeeViews(true); return; }
      var t = e.target.closest('[data-culture-tab]');
      if (t) renderTab(t.dataset.cultureTab);
    });
    renderTab(activeTab);
  };

  hub.openEmployee = function (name, arg) {
    hub.closeEmployeeViews(false);
    var seq = empSeq;
    hub.loadModule(name).then(function (mod) {
      if (seq === empSeq && mod.openEmployeeView) mod.openEmployeeView(arg);
    }).catch(function () {
      hub.toast('Không mở được tính năng. Vui lòng thử lại.', 'error');
    });
  };

  function makeEmpNavBtn(name, label, iconSvg) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hub-nav-btn';
    btn.setAttribute('data-hub-' + name, '');
    btn.setAttribute('aria-label', label);
    btn.innerHTML = iconSvg + '<span>' + label + '</span>';
    btn.addEventListener('click', function () { hub.openEmployee(name); });
    return btn;
  }

  function mountHomeSlot() {
    var nav = document.querySelector('.nvx-nav');
    if (!nav || nav.classList.contains('hide')) return;
    var host = document.querySelector('.nvx-main.up');
    if (!host) return;
    var punch = host.querySelector('.hb-punch');
    if (!punch) return;
    if (document.getElementById('alpha-hub-milestones-slot')) return;

    // 1. Chào mừng & Cột mốc ngay sau Chấm công hôm nay
    var msSlot = document.getElementById('alpha-hub-milestones-slot');
    if (!msSlot) {
      msSlot = document.createElement('div');
      msSlot.id = 'alpha-hub-milestones-slot';
      punch.insertAdjacentElement('afterend', msSlot);
    }
    hub.loadModule('milestones').then(function (m) {
      if (m.mountHomeBanner) m.mountHomeBanner(msSlot);
    }).catch(function () {});

    // 2. Bảng tin nội bộ kéo xuống khu vực phía dưới Trang chủ
    var feedSlot = document.getElementById('alpha-hub-feed-slot');
    if (!feedSlot) {
      feedSlot = document.createElement('div');
      feedSlot.id = 'alpha-hub-feed-slot';
      host.appendChild(feedSlot);
    }
    hub.loadModule('feed').then(function (m) {
      if (m.mountHomeFeed) m.mountHomeFeed(feedSlot);
    }).catch(function () {});

    // 3. Khảo sát nhanh: KHÔNG đưa banner ra Trang chủ; chỉ hiện nhắc nhẹ trong Việc cần làm khi có khảo sát chưa làm
    var taskHost = host.querySelector('.hb-task');
    if (taskHost) {
      hub.loadModule('survey').then(function (m) {
        if (m.mountHomeNotification) m.mountHomeNotification(taskHost);
      }).catch(function () {});
    }
  }

  function injectProfileCompanyItems() {
    var scr = document.querySelector('.nvx-scr');
    if (!scr || scr.querySelector('[data-hub-me-item]')) return;
    var els = scr.querySelectorAll('button, .row, .nvx-row');
    var anchor = null;
    for (var i = 0; i < els.length; i++) {
      if (/Kho văn bản chung/i.test(els[i].textContent || '')) { anchor = els[i]; break; }
    }
    if (!anchor || !anchor.parentNode) return;
    function makeItem(name, title, sub, svg, style) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hub-me-item';
      btn.setAttribute('data-hub-me-item', name);
      btn.innerHTML = '<span class="hub-me-ico" style="' + style + '">' + svg + '</span><span class="hub-me-txt"><strong>' + title + '</strong><small>' + sub + '</small></span><span class="hub-me-arr">›</span>';
      btn.addEventListener('click', function () { hub.openEmployee(name); });
      return btn;
    }
    anchor.parentNode.appendChild(makeItem('directory', 'Danh bạ nội bộ', 'Tìm đồng nghiệp & trạng thái làm việc', '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="7.5" r="3"/><path d="M3.5 19v-1.2A4.8 4.8 0 0 1 8.3 13h1.4a4.8 4.8 0 0 1 4.8 4.8V19M16.5 5.5h4M16.5 9.5h4"/></svg>', 'background:var(--alpha-orange-soft,#FDECE1);color:var(--alpha-orange,#D95F18)'));
    anchor.parentNode.appendChild(makeItem('feed', 'Bảng tin nội bộ', 'Tin tức, bình chọn & trao đổi', '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3.5" width="18" height="17" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>', 'background:var(--info-soft,#E5EEF8);color:var(--info,#2C5E96)'));
    anchor.parentNode.appendChild(makeItem('survey', 'Khảo sát nhanh', 'Đóng góp ý kiến & điểm eNPS', '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>', 'background:var(--success-soft,#E3F1EB);color:var(--success,#1D6A50)'));
    var cultureItem = makeItem('culture', 'Gắn kết Alpha Books', 'Kudos, Đổi quà, Sự kiện & CLB', '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5s-7-4.4-7-10a4.2 4.2 0 0 1 7-3.1A4.2 4.2 0 0 1 19 10.5c0 5.6-7 10-7 10z"/></svg>', 'background:rgba(217,83,30,0.14);color:#D9531E');
    cultureItem.onclick = function (e) { e.stopImmediatePropagation(); hub.openCultureHub('kudos'); };
    anchor.parentNode.appendChild(cultureItem);
  }

  function syncEmployeeNav() {
    var nav = document.querySelector('.nvx-nav');
    if (!nav || nav.classList.contains('hide')) return;
    mountHomeSlot();
    injectProfileCompanyItems();
    var spacer = nav.querySelector('.dk-sp');
    function ensureBtn(name, label, icon) {
      if (nav.querySelector('[data-hub-' + name + ']')) return;
      var btn = makeEmpNavBtn(name, label, icon);
      if (spacer) nav.insertBefore(btn, spacer); else nav.appendChild(btn);
    }
    ensureBtn('directory', 'Danh bạ', '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="7.5" r="3"/><path d="M3.5 19v-1.2A4.8 4.8 0 0 1 8.3 13h1.4a4.8 4.8 0 0 1 4.8 4.8V19M16.5 5.5h4M16.5 9.5h4M17 14h3.5"/></svg>');
    ensureBtn('feed', 'Bảng tin', '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3.5" width="18" height="17" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>');
    ensureBtn('survey', 'Khảo sát', '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>');
    if (!nav.querySelector('[data-hub-culture]')) {
      var cBtn = document.createElement('button');
      cBtn.type = 'button';
      cBtn.className = 'hub-nav-btn';
      cBtn.setAttribute('data-hub-culture', '');
      cBtn.setAttribute('aria-label', 'Gắn kết');
      cBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5s-7-4.4-7-10a4.2 4.2 0 0 1 7-3.1A4.2 4.2 0 0 1 19 10.5c0 5.6-7 10-7 10z"/></svg><span>Gắn kết</span>';
      cBtn.addEventListener('click', function () { hub.openCultureHub('kudos'); });
      if (spacer) nav.insertBefore(cBtn, spacer); else nav.appendChild(cBtn);
    }
  }

  /* ==========================================================================
     2. Admin Portal (/quan-tri) — Native Sidebar Group + Inline #page
     ========================================================================== */
  var adminSeq = 0, activeAdmin = null, adminAuthChecked = false, adminAuthed = false;

  hub.mountAdminInline = function (name, innerHtml) {
    var pageEl = document.getElementById('page');
    if (!pageEl) return null;
    var old = document.getElementById('alpha-hub-admin-inline');
    if (old) old.remove();
    document.querySelectorAll('#nav .nav-item.active').forEach(function (b) { b.classList.remove('active'); });
    document.querySelectorAll('#nav [data-hub-admin-nav="' + name + '"]').forEach(function (b) { b.classList.add('active'); });
    var box = document.createElement('div');
    box.id = 'alpha-hub-admin-inline';
    box.className = 'hub-admin-page';
    box.innerHTML = innerHtml;
    pageEl.classList.add('hub-admin-active');
    pageEl.appendChild(box);
    window.scrollTo(0, 0);
    activeAdmin = name;
    return box;
  };

  hub.unmountAdminInline = function () {
    var old = document.getElementById('alpha-hub-admin-inline');
    if (old) old.remove();
    var pageEl = document.getElementById('page');
    if (pageEl) pageEl.classList.remove('hub-admin-active');
    document.querySelectorAll('#nav [data-hub-admin-nav]').forEach(function (b) { b.classList.remove('active'); });
    activeAdmin = null;
  };

  hub.openAdmin = function (name) {
    adminSeq++;
    var seq = adminSeq;
    hub.loadModule(name).then(function (mod) {
      if (seq !== adminSeq) return;
      if (name === 'directory' && mod.openAdminConfig) mod.openAdminConfig();
      else if (mod.openAdminView) mod.openAdminView();
    }).catch(function () {
      hub.toast('Không mở được mục quản trị Alpha Hub.', 'error');
    });
  };

  function injectAdminSidebar() {
    var nav = document.getElementById('nav');
    if (!nav || nav.querySelector('[data-hub-admin-group]')) return;
    if (!adminAuthChecked) {
      adminAuthChecked = true;
      fetch('/api/qt/hub/directory/config', { credentials: 'same-origin' }).then(function (res) {
        adminAuthed = res.ok;
        if (adminAuthed) injectAdminSidebar();
      }).catch(function () {});
      return;
    }
    if (!adminAuthed) return;
    var closed = localStorage.getItem('alpha-hub-sb-closed') === '1';
    var group = document.createElement('div');
    group.className = 'tg' + (closed ? ' closed' : '');
    group.setAttribute('data-hub-admin-group', '');
    var items = [
      { id: 'feed', label: 'Bảng tin & Bình chọn', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3.5" width="18" height="17" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/></svg>' },
      { id: 'directory', label: 'Danh bạ nội bộ', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="7.5" r="3"/><path d="M3.5 19v-1.2A4.8 4.8 0 0 1 8.3 13h1.4a4.8 4.8 0 0 1 4.8 4.8V19M16.5 5.5h4M16.5 9.5h4"/></svg>' },
      { id: 'milestones', label: 'Cột mốc & Chúc mừng', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6z"/></svg>' },
      { id: 'survey', label: 'Khảo sát nhân sự', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>' },
      { id: 'kudos', label: 'Ghi nhận & Alpha Coin', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 20.5s-7-4.4-7-10a4.2 4.2 0 0 1 7-3.1A4.2 4.2 0 0 1 19 10.5c0 5.6-7 10-7 10z"/></svg>' },
      { id: 'rewards', label: 'Đổi quà & Huy hiệu', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M7.5 8a2.5 2.5 0 1 1 2.5-2.5V8M16.5 8a2.5 2.5 0 1 0-2.5-2.5V8"/></svg>' },
      { id: 'events', label: 'Sự kiện & Câu lạc bộ', svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/></svg>' },
    ];
    var chev = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
    var grpIco = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2l3 6 6 1-4.5 4.2 1.2 6.3L12 16.6 6.3 19.5l1.2-6.3L3 9l6-1z"/></svg>';
    group.innerHTML =
      '<button type="button" class="tg-h" data-hub-tg aria-expanded="' + (!closed) + '">' + grpIco + '<span>Alpha Hub</span><span class="tg-n">' + items.length + '</span>' + chev + '</button>' +
      '<div class="tg-b">' + items.map(function (it) {
        return '<button type="button" class="nav-item" data-hub-admin-nav="' + it.id + '">' + it.svg + '<span>' + it.label + '</span></button>';
      }).join('') + '</div>';
    group.addEventListener('click', function (e) {
      var head = e.target.closest('[data-hub-tg]');
      if (head) {
        var nowClosed = group.classList.toggle('closed');
        head.setAttribute('aria-expanded', String(!nowClosed));
        try { localStorage.setItem('alpha-hub-sb-closed', nowClosed ? '1' : '0'); } catch (_) {}
        return;
      }
      var btn = e.target.closest('[data-hub-admin-nav]');
      if (!btn) return;
      hub.openAdmin(btn.dataset.hubAdminNav);
      document.body.classList.remove('nav-open');
    });
    nav.appendChild(group);
    var sbAll = document.getElementById('sbAll');
    if (sbAll && !sbAll.dataset.hubWired) {
      sbAll.dataset.hubWired = '1';
      sbAll.addEventListener('click', function () {
        setTimeout(function () {
          var g = document.querySelector('[data-hub-admin-group]');
          if (!g) return;
          var shouldClose = /Mở tất cả/i.test(sbAll.textContent || '');
          g.classList.toggle('closed', shouldClose);
          var h = g.querySelector('[data-hub-tg]');
          if (h) h.setAttribute('aria-expanded', String(!shouldClose));
          try { localStorage.setItem('alpha-hub-sb-closed', shouldClose ? '1' : '0'); } catch (_) {}
        }, 30);
      });
    }
  }

  function start() {
    var path = location.pathname.replace(/\/$/, '');
    if (path === '/quan-tri') {
      injectAdminSidebar();
      var adminTimer;
      new MutationObserver(function () {
        clearTimeout(adminTimer);
        adminTimer = setTimeout(injectAdminSidebar, 200);
      }).observe(document.body, { childList: true, subtree: true });
      document.addEventListener('click', function (e) {
        var nativeNav = e.target.closest('#nav .nav-item:not([data-hub-admin-nav])');
        if (nativeNav && activeAdmin) hub.unmountAdminInline();
      }, true);
    } else if (path === '' || path === '/index.html') {
      syncEmployeeNav();
      var navTimer;
      new MutationObserver(function () {
        clearTimeout(navTimer);
        navTimer = setTimeout(syncEmployeeNav, 60);
      }).observe(document.body, { childList: true, subtree: true });
      document.addEventListener('click', function (e) {
        if (e.target.closest('.nvx-nav [data-tab], .nvx-nav [data-qt], .nvx-nav [data-view]')) {
          hub.closeEmployeeViews(false);
        }
      }, true);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
