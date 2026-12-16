(function () {
  'use strict';
  var hub = window.AlphaHub = window.AlphaHub || {};
  hub.modules = hub.modules || {};
  var pending = hub._pending = hub._pending || {};
  hub.loadModule = function (name) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) return Promise.reject(new Error('Tên module không hợp lệ'));
    if (hub.modules[name]) return Promise.resolve(hub.modules[name]);
    if (pending[name]) return pending[name];
    pending[name] = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = '/modules/' + name + '.js';
      script.async = true;
      script.onload = function () { hub.modules[name] ? resolve(hub.modules[name]) : reject(new Error('Module chưa đăng ký: ' + name)); };
      script.onerror = function () { reject(new Error('Không tải được module: ' + name)); };
      document.head.appendChild(script);
    }).catch(function (err) { delete pending[name]; throw err; });
    return pending[name];
  };
  function toast(message) {
    if (window.AlphaUX && typeof window.AlphaUX.toast === 'function') window.AlphaUX.toast(message, 'error');
    else window.alert(message);
  }
  var employeeOpenSeq = 0;
  function closeViews() {
    employeeOpenSeq++;
    if (hub.modules.directory) hub.modules.directory.closeEmployeeView();
    if (hub.modules.feed) hub.modules.feed.closeEmployeeView();
    if (hub.modules.milestones) hub.modules.milestones.closeEmployeeView();
    if (hub.modules.survey) hub.modules.survey.closeEmployeeView();
  }
  function openEmployee(name) {
    closeViews();
    var seq = employeeOpenSeq;
    hub.loadModule(name).then(function (mod) { if (seq === employeeOpenSeq) mod.openEmployeeView(); }).catch(function () {
      toast('Không mở được ' + (name === 'feed' ? 'Bảng tin' : 'Danh bạ') + '. Vui lòng thử lại.');
    });
  }
  function navButton(name, label, icon) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'hub-nav-btn';
    button.setAttribute('data-hub-' + name, '');
    button.setAttribute('aria-label', label);
    button.innerHTML = icon + '<span>' + label + '</span>';
    button.addEventListener('click', function () { openEmployee(name); });
    return button;
  }
  var homeMounted = false;
  function mountHomeBanners() {
    if (homeMounted) return;
    var nav = document.querySelector('.nvx-nav');
    if (!nav || nav.classList.contains('hide')) return;
    var host = document.querySelector('#nv-main, main, .nvx-wrap');
    if (!host) return;
    homeMounted = true;
    var slot = document.getElementById('alpha-hub-home-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'alpha-hub-home-slot';
      slot.style.cssText = 'display:flex;flex-direction:column;gap:10px;margin:0 0 12px;';
      var target = host.querySelector('.nvx-home, .card, section') || host.firstChild;
      if (target && target.parentNode) target.parentNode.insertBefore(slot, target);
      else host.prepend(slot);
    }
    var msSlot = document.createElement('div');
    var svSlot = document.createElement('div');
    slot.appendChild(svSlot);
    slot.appendChild(msSlot);
    hub.loadModule('survey').then(function (mod) { if (mod.mountHomeBanner) mod.mountHomeBanner(svSlot); }).catch(function () {});
    hub.loadModule('milestones').then(function (mod) { if (mod.mountHomeBanner) mod.mountHomeBanner(msSlot); }).catch(function () {});
  }
  function employeeNav() {
    var nav = document.querySelector('.nvx-nav');
    if (!nav || nav.classList.contains('hide')) return;
    mountHomeBanners();
    var directory = nav.querySelector('[data-hub-directory]');
    if (!directory) {
      directory = navButton('directory', 'Danh bạ', '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="7.5" r="3"/><path d="M3.5 19v-1.2A4.8 4.8 0 0 1 8.3 13h1.4a4.8 4.8 0 0 1 4.8 4.8V19M16.5 5.5h4M16.5 9.5h4M17 14h3.5M17 18h3.5"/></svg>');
      var spacer = nav.querySelector('.dk-sp');
      if (spacer) nav.insertBefore(directory, spacer); else nav.appendChild(directory);
    }
    if (!nav.querySelector('[data-hub-feed]')) {
      var feed = navButton('feed', 'Bảng tin', '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3.5" width="18" height="17" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/><circle cx="17" cy="16" r="1" fill="currentColor" stroke="none"/></svg>');
      directory.insertAdjacentElement('afterend', feed);
    }
  }
  var adminShell;
  function closeAdminShell() { if (adminShell) { adminShell.remove(); adminShell = null; } }
  function openAdminShell() {
    if (adminShell) return;
    adminShell = document.createElement('div');
    adminShell.className = 'hub-modal hub-admin-chooser';
    adminShell.innerHTML = '<div class="hub-backdrop" data-hub-close></div><section class="hub-admin-panel" role="dialog" aria-modal="true" aria-labelledby="hub-chooser-title"><button type="button" class="hub-close" data-hub-close aria-label="Đóng">×</button><small>ALPHA HUB</small><h2 id="hub-chooser-title">Quản lý Alpha Hub</h2><p>Chọn công cụ quản trị.</p><div class="hub-admin-choices"><button type="button" data-hub-choice="feed"><strong>Bảng tin &amp; Poll</strong><span>Đăng bài, xem thống kê và kiểm duyệt bình luận</span></button><button type="button" data-hub-choice="directory"><strong>Cấu hình Danh bạ</strong><span>Quản lý thông tin liên hệ hiển thị cho nhân viên</span></button><button type="button" data-hub-choice="milestones"><strong>Cột mốc &amp; Chúc mừng</strong><span>Bật/tắt tự chúc mừng sinh nhật, kỷ niệm và nhân sự mới</span></button><button type="button" data-hub-choice="survey"><strong>Khảo sát &amp; eNPS</strong><span>Tạo đợt khảo sát ẩn danh, xem điểm eNPS và xuất CSV</span></button></div></section>';
    adminShell.addEventListener('click', function (e) {
      if (e.target.closest('[data-hub-close]')) { closeAdminShell(); return; }
      var choice = e.target.closest('[data-hub-choice]');
      if (!choice) return;
      var name = choice.dataset.hubChoice;
      closeAdminShell();
      hub.loadModule(name).then(function (mod) {
        if (name === 'directory') mod.openAdminConfig(); else mod.openAdminView();
      }).catch(function () { toast('Không mở được công cụ Alpha Hub. Vui lòng thử lại.'); });
    });
    document.body.appendChild(adminShell);
    adminShell.querySelector('.hub-close').focus();
  }
  function adminButton() {
    var tools = document.querySelector('.top-tools');
    if (!tools || document.querySelector('[data-hub-admin]')) return;
    fetch('/api/qt/hub/directory/config', { credentials: 'same-origin' }).then(function (res) {
      if (!res.ok || !tools.isConnected || document.querySelector('[data-hub-admin]')) return;
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'hub-admin-trigger';
      button.setAttribute('data-hub-admin', '');
      button.textContent = 'Alpha Hub';
      button.addEventListener('click', openAdminShell);
      tools.prepend(button);
    }).catch(function () {});
  }
  function start() {
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeAdminShell(); });
    if (location.pathname.replace(/\/$/, '') === '/quan-tri') {
      adminButton();
      var adminTimer;
      new MutationObserver(function () { clearTimeout(adminTimer); adminTimer = setTimeout(adminButton, 300); }).observe(document.body, { childList: true, subtree: true });
    } else if (location.pathname === '/' || location.pathname === '/index.html') {
      employeeNav();
      var navTimer;
      new MutationObserver(function () { clearTimeout(navTimer); navTimer = setTimeout(employeeNav, 40); }).observe(document.body, { childList: true, subtree: true });
      document.addEventListener('click', function (event) {
        if (event.target.closest('.nvx-nav [data-tab], .nvx-nav [data-qt], .nvx-nav [data-view]')) closeViews();
      }, true);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})();
