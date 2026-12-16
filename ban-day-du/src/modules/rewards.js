import { adjustCoin, ensureWallet } from './kudos.js';
import { putMedia, getMediaResponse, deleteMedia } from './r2-media.js';

export const REWARDS_MIGRATE_V18 = [
  'CREATE TABLE IF NOT EXISTS reward_item (id TEXT PRIMARY KEY, ten TEXT NOT NULL, mo_ta TEXT, loai TEXT NOT NULL, cost INTEGER NOT NULL, stock INTEGER, max_per_user INTEGER DEFAULT 0, r2_key TEXT, anh_b64 TEXT, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER DEFAULT 0, created_at INTEGER NOT NULL)',
  "CREATE TABLE IF NOT EXISTS reward_order (id TEXT PRIMARY KEY, item_id TEXT NOT NULL, item_ten TEXT NOT NULL, ma TEXT NOT NULL, ten TEXT NOT NULL, cn TEXT, cost INTEGER NOT NULL, qty INTEGER NOT NULL DEFAULT 1, note TEXT, status TEXT NOT NULL DEFAULT 'pending', admin_note TEXT, handled_by TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS reward_order_ma ON reward_order(ma, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS reward_order_status ON reward_order(status, created_at DESC)',
  'CREATE TABLE IF NOT EXISTS badge_def (id TEXT PRIMARY KEY, ten TEXT NOT NULL, mo_ta TEXT, icon TEXT NOT NULL, rule_type TEXT NOT NULL, threshold INTEGER DEFAULT 0, bonus_coins INTEGER DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)',
  'CREATE TABLE IF NOT EXISTS nv_badge (ma TEXT NOT NULL, badge_id TEXT NOT NULL, granted_by TEXT, note TEXT, at INTEGER NOT NULL, PRIMARY KEY (ma, badge_id))'
];

const HOUR = 3600000;
const DAY = 86400000;
const VN_OFFSET = 7 * HOUR;

const DEFAULT_BADGES = [
  { id: 'streak_10', ten: 'Chiến binh Đúng giờ', mo_ta: 'Đi làm đúng giờ 10 ngày liên tiếp', icon: '🔥', rule_type: 'ontime_streak', threshold: 10, bonus_coins: 20, active: 1 },
  { id: 'streak_20', ten: 'Bậc thầy Chuyên cần', mo_ta: 'Đi làm đúng giờ 20 ngày liên tiếp', icon: '⚡', rule_type: 'ontime_streak', threshold: 20, bonus_coins: 50, active: 1 },
  { id: 'kudos_5', ten: 'Người truyền lửa', mo_ta: 'Gửi tặng 5 lời khen Kudos cho đồng nghiệp', icon: '💛', rule_type: 'kudos_give', threshold: 5, bonus_coins: 15, active: 1 },
  { id: 'kudos_recv_5', ten: 'Ngôi sao Đồng đội', mo_ta: 'Nhận được 5 lời khen Kudos từ đồng nghiệp', icon: '🌟', rule_type: 'kudos_recv', threshold: 5, bonus_coins: 15, active: 1 }
];

const BADGE_RULE_TYPES = ['ontime_streak', 'kudos_give', 'kudos_recv', 'event_checkin', 'manual'];
const ORDER_STATUSES = ['pending', 'approved', 'fulfilled', 'rejected'];
const ADMIN_TARGET_STATUSES = ['approved', 'fulfilled', 'rejected'];

const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const first = (db, sql, ...args) => stmt(db, sql, ...args).first();
const rows = async (db, sql, ...args) => (await stmt(db, sql, ...args).all()).results;
const changes = r => Number(r?.meta?.changes ?? r?.changes ?? 0);
const upMa = v => String(v || '').trim().toUpperCase();
const ymVN = now => new Date(now + VN_OFFSET).toISOString().slice(0, 7);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { rewardsStatus: status }); };

const routes = {
  '/api/hub/rewards/items': ['GET'],
  '/api/hub/rewards/img': ['GET'],
  '/api/hub/rewards/redeem': ['POST'],
  '/api/hub/rewards/orders': ['GET'],
  '/api/hub/gamification/me': ['GET'],
  '/api/qt/hub/rewards/items': ['GET', 'POST'],
  '/api/qt/hub/rewards/orders': ['GET'],
  '/api/qt/hub/rewards/orders/status': ['POST'],
  '/api/qt/hub/badges': ['GET', 'POST']
};

function genId(prefix, randHex) {
  const hex = randHex ? randHex(8) : crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${hex}`;
}

function monthRangeVN(ym) {
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5)) - 1;
  return [Date.UTC(year, month, 1) - VN_OFFSET, Date.UTC(year, month + 1, 1) - VN_OFFSET];
}

function text(v, max = 500, required = false, label = 'Nội dung') {
  if (v === undefined || v === null) {
    if (required) fail(`${label} không được để trống.`);
    return '';
  }
  if (typeof v !== 'string' || v.length > max) fail(`${label} không hợp lệ.`);
  const trimmed = v.trim();
  if (required && !trimmed) fail(`${label} không được để trống.`);
  return trimmed;
}

function decodeImage(value) {
  if (typeof value !== 'string' || value.length > 820000) fail('Ảnh tối đa 600KB.');
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) fail('Ảnh phải là JPEG, PNG hoặc WebP dạng data URL.');
  let bytes;
  try {
    bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0));
  } catch {
    fail('Ảnh không hợp lệ.');
  }
  if (!bytes.length || bytes.length > 600 * 1024) fail('Ảnh tối đa 600KB.');
  const hex = [...bytes.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
  const valid = match[1] === 'image/jpeg'
    ? hex.startsWith('ffd8ff')
    : match[1] === 'image/png'
      ? hex.startsWith('89504e470d0a1a0a')
      : hex.startsWith('52494646') && hex.slice(16, 24) === '57454250';
  if (!valid) fail('Định dạng ảnh không khớp nội dung.');
  return { bytes, mime: match[1] };
}

function mediaView(row) {
  const { r2_key, anh_b64, ...item } = row;
  item.co_anh = Boolean(r2_key || anh_b64);
  item.anh_url = item.co_anh ? `/api/hub/rewards/img?id=${encodeURIComponent(item.id)}` : '';
  return item;
}

async function push(ctx, cfg, mas, message) {
  if (!mas.length || !ctx.pushTo) return;
  try {
    const origin = ctx.url?.origin || (ctx.req ? new URL(ctx.req.url).origin : '') || cfg.origin || '';
    await ctx.pushTo(ctx.db, cfg, origin, mas, message);
  } catch {
    /* Notifications are best effort */
  }
}

export async function ensureDefaultBadges(db) {
  const row = await first(db, 'SELECT COUNT(*) AS c FROM badge_def');
  if (Number(row?.c || 0) > 0) return;
  await db.batch(DEFAULT_BADGES.map(b =>
    stmt(db, 'INSERT OR IGNORE INTO badge_def (id, ten, mo_ta, icon, rule_type, threshold, bonus_coins, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      b.id, b.ten, b.mo_ta, b.icon, b.rule_type, b.threshold, b.bonus_coins, b.active)
  ));
}

function parseCutoffMinutes(cfg = {}) {
  const raw = typeof cfg?.gio_vao === 'string' ? cfg.gio_vao.trim() : '';
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw);
  if (!m) return 8 * 60 + 35;
  return Number(m[1]) * 60 + Number(m[2]);
}

export async function computeOntimeStreak(db, ma, now = Date.now(), cfg = {}) {
  const normMa = upMa(ma);
  if (!normMa) return 0;
  const since = now - 60 * DAY;
  const punches = await rows(
    db,
    "SELECT t FROM cham WHERE ma = ? AND loai = 'vao' AND COALESCE(huy, 0) = 0 AND t >= ? AND t <= ? ORDER BY t ASC",
    normMa, since, now
  );
  if (!punches.length) return 0;

  const earliestByDay = new Map();
  for (const p of punches) {
    const t = Number(p.t);
    const vnMs = t + VN_OFFSET;
    const day = new Date(vnMs).toISOString().slice(0, 10);
    if (!earliestByDay.has(day) || t < earliestByDay.get(day)) {
      earliestByDay.set(day, t);
    }
  }

  const cutoffMin = parseCutoffMinutes(cfg);
  const days = [...earliestByDay.keys()].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
  let streak = 0;
  for (const day of days) {
    const vnMs = earliestByDay.get(day) + VN_OFFSET;
    const minOfDay = Math.floor((((vnMs % DAY) + DAY) % DAY) / 60000);
    if (minOfDay <= cutoffMin) streak++;
    else break;
  }
  return streak;
}

async function safeCount(db, sql, ...args) {
  try {
    const r = await first(db, sql, ...args);
    return Number(r?.c || 0);
  } catch {
    return 0;
  }
}

async function evaluateGamification(ctx, ma, now, cfg) {
  const { db } = ctx;
  await ensureDefaultBadges(db);
  const streak = await computeOntimeStreak(db, ma, now, cfg);
  const [kudosGive, kudosRecv, eventCheckin] = await Promise.all([
    safeCount(db, 'SELECT COUNT(*) AS c FROM kudos WHERE from_ma = ? AND an = 0', ma),
    safeCount(db, 'SELECT COUNT(*) AS c FROM kudos WHERE to_ma = ? AND an = 0', ma),
    safeCount(db, 'SELECT COUNT(*) AS c FROM event_rsvp WHERE ma = ? AND checked_in_at IS NOT NULL', ma)
  ]);

  const stats = {
    ontime_streak: streak,
    kudos_give: kudosGive,
    kudos_recv: kudosRecv,
    event_checkin: eventCheckin
  };

  const activeDefs = await rows(db, 'SELECT * FROM badge_def WHERE active = 1 ORDER BY rule_type, threshold, id');
  for (const badge of activeDefs) {
    if (!Object.hasOwn(stats, badge.rule_type)) continue;
    if (badge.threshold <= 0 || stats[badge.rule_type] < badge.threshold) continue;
    const ins = await stmt(
      db,
      "INSERT OR IGNORE INTO nv_badge (ma, badge_id, granted_by, note, at) VALUES (?, ?, 'system', ?, ?)",
      ma, badge.id, `Tự động đạt điều kiện (${stats[badge.rule_type]}/${badge.threshold})`, now
    ).run();
    if (changes(ins) === 1 && Number(badge.bonus_coins) > 0) {
      await adjustCoin(db, {
        ma,
        wallet: 'spend',
        delta: Number(badge.bonus_coins),
        loai: 'streak_bonus',
        ref_id: badge.id,
        note: 'Đạt huy hiệu: ' + badge.ten,
        now,
        cfg,
        randHex: ctx.randHex
      });
    }
  }

  const earned = await rows(
    db,
    `SELECT b.id, b.ten, b.mo_ta, b.icon, b.rule_type, b.threshold, b.bonus_coins, n.granted_by, n.note, n.at
     FROM nv_badge n JOIN badge_def b ON b.id = n.badge_id
     WHERE n.ma = ? ORDER BY n.at DESC, b.id`,
    ma
  );
  const earnedSet = new Set(earned.map(e => e.id));
  const progress = {
    stats,
    items: activeDefs.map(b => ({
      ...b,
      current: Object.hasOwn(stats, b.rule_type) ? stats[b.rule_type] : 0,
      target: b.threshold,
      earned: earnedSet.has(b.id)
    }))
  };

  return { streak, badges: earned, progress };
}

export async function handleRewardsApi(ctx) {
  if (!routes[ctx.p]) return null;
  try {
    return await handle(ctx);
  } catch (error) {
    if (error.rewardsStatus) {
      return ctx.json({ ok: false, loi: error.message, error: error.message }, error.rewardsStatus);
    }
    throw error;
  }
}

async function handle(ctx) {
  const { db, p, req, json } = ctx;
  const cfg = ctx.cfg || {};
  const body = ctx.body || {};
  const now = ctx.now ?? Date.now();
  const url = ctx.url || new URL(req.url);
  const adminRoute = p.startsWith('/api/qt/');

  const employee = adminRoute ? null : await ctx.sess('nv');
  const admin = await ctx.qtUser(db, req);
  const user = adminRoute ? admin : (employee || admin);
  if (!user) fail('Chưa đăng nhập.', 401);
  if (adminRoute && !admin) fail('Không có quyền quản trị.', 403);
  if (!routes[p].includes(req.method)) {
    return json({ ok: false, loi: 'Phương thức không được hỗ trợ.' }, 405, { Allow: routes[p].join(', ') });
  }

  const me = user.nv || user;
  const ma = upMa(me.ma);
  const requireMa = () => {
    if (!ma) fail('Cần tài khoản nhân viên.', 403);
  };

  if (p === '/api/hub/rewards/img') {
    const id = url.searchParams.get('id');
    if (!id) fail('Thiếu mã quà tặng.');
    const item = await first(db, 'SELECT r2_key, anh_b64 FROM reward_item WHERE id = ?', id);
    if (!item) fail('Không tìm thấy ảnh.', 404);
    if (item.r2_key) {
      const response = await getMediaResponse(ctx.env, item.r2_key);
      if (response) return response;
    }
    if (!item.anh_b64) fail('Không tìm thấy ảnh.', 404);
    const { bytes, mime } = decodeImage(item.anh_b64);
    return new Response(bytes, {
      headers: {
        'content-type': mime,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, max-age=3600'
      }
    });
  }

  if (p === '/api/hub/rewards/items') {
    let spendBalance = 0;
    if (ma) {
      const wallet = await ensureWallet(db, ma, cfg, now, ctx);
      spendBalance = Number(wallet?.spend_balance || 0);
    }
    const list = await rows(db, 'SELECT * FROM reward_item WHERE active = 1 ORDER BY sort_order ASC, created_at DESC');
    return json({ ok: true, spend_balance: spendBalance, list: list.map(mediaView) });
  }

  if (p === '/api/hub/rewards/redeem') {
    requireMa();
    const itemId = text(body.item_id, 100, true, 'Mã quà');
    const qty = body.qty === undefined ? 1 : body.qty;
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > 10) fail('Số lượng đổi phải từ 1 đến 10.');
    const cn = text(body.cn, 100, false, 'Chi nhánh') || (me.cn ? String(me.cn).trim() : '');
    const note = text(body.note, 500, false, 'Ghi chú');

    const item = await first(db, 'SELECT * FROM reward_item WHERE id = ? AND active = 1', itemId);
    if (!item) fail('Không tìm thấy quà hoặc quà đã ngừng áp dụng.', 404);
    if (!Number.isSafeInteger(item.cost) || item.cost <= 0) fail('Giá quà không hợp lệ.');

    if (Number(item.max_per_user) > 0) {
      const [start, end] = monthRangeVN(ymVN(now));
      const usedRow = await first(
        db,
        "SELECT COALESCE(SUM(qty), 0) AS used FROM reward_order WHERE ma = ? AND item_id = ? AND status <> 'rejected' AND created_at >= ? AND created_at < ?",
        ma, item.id, start, end
      );
      if (Number(usedRow?.used || 0) + qty > Number(item.max_per_user)) {
        fail(`Bạn đã đạt giới hạn tối đa ${item.max_per_user} phần/tháng cho quà này.`, 409);
      }
    }

    const totalCost = item.cost * qty;
    const wallet = await ensureWallet(db, ma, cfg, now, ctx);
    if (Number(wallet?.spend_balance || 0) < totalCost) fail('Số dư Xu không đủ.', 409);

    const hasStock = item.stock !== null && item.stock !== undefined;
    if (hasStock) {
      const stockRes = await stmt(
        db,
        'UPDATE reward_item SET stock = stock - ? WHERE id = ? AND active = 1 AND stock >= ?',
        qty, item.id, qty
      ).run();
      if (changes(stockRes) !== 1) fail('Quà đã hết hàng.', 409);
    }

    const orderSuffix = (ctx.randHex ? ctx.randHex(2) : crypto.randomUUID().replace(/-/g, '').slice(0, 4)).toUpperCase();
    const orderId = `RW-${ymVN(now).replace('-', '')}-${orderSuffix}`;
    const coinRes = await adjustCoin(db, {
      ma,
      wallet: 'spend',
      delta: -totalCost,
      loai: 'reward_redeem',
      ref_id: orderId,
      note: 'Đổi quà: ' + item.ten,
      actor_ma: ma,
      now,
      cfg,
      randHex: ctx.randHex
    });

    if (!coinRes.ok) {
      if (hasStock) {
        await stmt(db, 'UPDATE reward_item SET stock = stock + ? WHERE id = ? AND stock IS NOT NULL', qty, item.id).run();
      }
      fail(coinRes.error || 'Số dư Xu không đủ.', 409);
    }

    const order = {
      id: orderId,
      item_id: item.id,
      item_ten: item.ten,
      ma,
      ten: me.ten || ma,
      cn: cn || null,
      cost: totalCost,
      qty,
      note: note || null,
      status: 'pending',
      admin_note: null,
      handled_by: null,
      created_at: now,
      updated_at: now
    };

    try {
      await stmt(
        db,
        `INSERT INTO reward_order (id, item_id, item_ten, ma, ten, cn, cost, qty, note, status, admin_note, handled_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        order.id, order.item_id, order.item_ten, order.ma, order.ten, order.cn,
        order.cost, order.qty, order.note, order.status, order.admin_note, order.handled_by,
        order.created_at, order.updated_at
      ).run();
    } catch (error) {
      await adjustCoin(db, {
        ma,
        wallet: 'spend',
        delta: totalCost,
        loai: 'reward_refund',
        ref_id: orderId,
        note: 'Hoàn Xu do lỗi tạo đơn: ' + item.ten,
        actor_ma: ma,
        now,
        cfg,
        randHex: ctx.randHex
      });
      if (hasStock) {
        await stmt(db, 'UPDATE reward_item SET stock = stock + ? WHERE id = ? AND stock IS NOT NULL', qty, item.id).run();
      }
      throw error;
    }

    return json({ ok: true, order, spend_balance: coinRes.balance });
  }

  if (p === '/api/hub/rewards/orders') {
    requireMa();
    const list = await rows(db, 'SELECT * FROM reward_order WHERE ma = ? ORDER BY created_at DESC LIMIT 100', ma);
    return json({ ok: true, list });
  }

  if (p === '/api/hub/gamification/me') {
    requireMa();
    const result = await evaluateGamification(ctx, ma, now, cfg);
    return json({ ok: true, ...result });
  }

  if (p === '/api/qt/hub/rewards/items') {
    if (req.method === 'GET') {
      const list = await rows(db, 'SELECT * FROM reward_item ORDER BY sort_order ASC, created_at DESC');
      return json({ ok: true, list: list.map(mediaView) });
    }

    const old = body.id ? await first(db, 'SELECT * FROM reward_item WHERE id = ?', text(body.id, 100, true, 'Mã quà')) : null;
    if (body.id && !old) fail('Không tìm thấy quà tặng.', 404);

    const ten = text(body.ten ?? old?.ten, 120, true, 'Tên quà');
    const mo_ta = Object.hasOwn(body, 'mo_ta') ? text(body.mo_ta, 1000, false, 'Mô tả') : (old?.mo_ta || '');
    const loai = text(body.loai ?? old?.loai ?? 'other', 40, true, 'Loại quà');
    const cost = body.cost ?? old?.cost;
    if (!Number.isSafeInteger(cost) || cost <= 0) fail('Giá Xu phải là số nguyên dương.');
    const stock = Object.hasOwn(body, 'stock') ? body.stock : (old ? old.stock : null);
    if (stock !== null && (!Number.isSafeInteger(stock) || stock < 0)) fail('Tồn kho phải là số nguyên không âm hoặc để trống.');
    const maxPerUser = body.max_per_user ?? old?.max_per_user ?? 0;
    if (!Number.isSafeInteger(maxPerUser) || maxPerUser < 0) fail('Giới hạn mỗi người không hợp lệ.');
    const active = body.active ?? old?.active ?? 1;
    if (![0, 1].includes(active)) fail('Trạng thái kích hoạt không hợp lệ.');
    const sortOrder = body.sort_order ?? old?.sort_order ?? 0;
    if (!Number.isSafeInteger(sortOrder)) fail('Thứ tự sắp xếp không hợp lệ.');

    const item = {
      id: old ? old.id : genId('rw', ctx.randHex),
      ten,
      mo_ta: mo_ta || null,
      loai,
      cost,
      stock,
      max_per_user: maxPerUser,
      r2_key: old?.r2_key || null,
      anh_b64: old?.anh_b64 || null,
      active,
      sort_order: sortOrder,
      created_at: old ? old.created_at : now
    };

    let freshKey = null;
    if (Object.hasOwn(body, 'anh_b64')) {
      item.r2_key = null;
      item.anh_b64 = null;
      if (body.anh_b64 !== null && body.anh_b64 !== '') {
        const { bytes, mime } = decodeImage(body.anh_b64);
        const putRes = await putMedia(ctx.env, `rewards/${item.id}/${crypto.randomUUID()}`, bytes, mime);
        item.r2_key = putRes.key;
        freshKey = putRes.key;
        if (putRes.storage === 'fallback') item.anh_b64 = body.anh_b64;
      }
    }

    const keys = Object.keys(item);
    const write = old
      ? stmt(db, `UPDATE reward_item SET ${keys.filter(k => k !== 'id').map(k => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.filter(k => k !== 'id').map(k => item[k]), item.id)
      : stmt(db, `INSERT INTO reward_item (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map(k => item[k]));
    try {
      await write.run();
    } catch (error) {
      if (freshKey) await deleteMedia(ctx.env, freshKey);
      throw error;
    }
    if (old?.r2_key && Object.hasOwn(body, 'anh_b64') && old.r2_key !== item.r2_key) {
      await deleteMedia(ctx.env, old.r2_key);
    }

    return json({ ok: true, item: mediaView(item) });
  }

  if (p === '/api/qt/hub/rewards/orders') {
    const status = url.searchParams.get('status');
    if (status && !ORDER_STATUSES.includes(status)) fail('Trạng thái đơn không hợp lệ.');
    const list = status
      ? await rows(db, 'SELECT * FROM reward_order WHERE status = ? ORDER BY created_at DESC LIMIT 200', status)
      : await rows(db, 'SELECT * FROM reward_order ORDER BY created_at DESC LIMIT 200');
    return json({ ok: true, list });
  }

  if (p === '/api/qt/hub/rewards/orders/status') {
    const id = text(body.id, 100, true, 'Mã đơn');
    const nextStatus = text(body.status, 30, true, 'Trạng thái');
    if (!ADMIN_TARGET_STATUSES.includes(nextStatus)) fail('Trạng thái cập nhật không hợp lệ.');
    const adminNote = text(body.admin_note, 500, false, 'Ghi chú quản trị');

    const order = await first(db, 'SELECT * FROM reward_order WHERE id = ?', id);
    if (!order) fail('Không tìm thấy đơn đổi quà.', 404);
    if (order.status === 'rejected' || order.status === 'fulfilled') {
      fail('Đơn đã được xử lý hoàn tất hoặc đã bị từ chối.', 409);
    }
    if (order.status === nextStatus) {
      fail('Đơn đã ở trạng thái này.', 409);
    }

    const handledBy = ma || me.ten || 'admin';
    const upd = await stmt(
      db,
      "UPDATE reward_order SET status = ?, admin_note = ?, handled_by = ?, updated_at = ? WHERE id = ? AND status IN ('pending', 'approved')",
      nextStatus, adminNote || null, handledBy, now, order.id
    ).run();
    if (changes(upd) !== 1) fail('Đơn đã được xử lý trước đó.', 409);

    if (nextStatus === 'rejected') {
      await adjustCoin(db, {
        ma: order.ma,
        wallet: 'spend',
        delta: Number(order.cost),
        loai: 'reward_refund',
        ref_id: order.id,
        note: 'Hoàn Xu đơn đổi quà: ' + order.item_ten,
        actor_ma: ma || null,
        now,
        cfg,
        randHex: ctx.randHex
      });
      await stmt(
        db,
        'UPDATE reward_item SET stock = stock + ? WHERE id = ? AND stock IS NOT NULL',
        Number(order.qty || 1), order.item_id
      ).run();
      await push(ctx, cfg, [order.ma], {
        t: 'Đơn đổi quà bị từ chối',
        b: `Đơn "${order.item_ten}" bị từ chối và đã hoàn ${order.cost} Xu.${adminNote ? ' Lý do: ' + adminNote : ''}`,
        u: '/?tab=hub',
        tag: `rw_${order.id}`
      });
    } else if (nextStatus === 'approved' || nextStatus === 'fulfilled') {
      const label = nextStatus === 'approved' ? 'đã được duyệt' : 'đã hoàn tất trao quà';
      await push(ctx, cfg, [order.ma], {
        t: 'Cập nhật đơn đổi quà',
        b: `Đơn "${order.item_ten}" ${label}.${adminNote ? ' ' + adminNote : ''}`,
        u: '/?tab=hub',
        tag: `rw_${order.id}`
      });
    }

    const updated = await first(db, 'SELECT * FROM reward_order WHERE id = ?', order.id);
    return json({ ok: true, order: updated });
  }

  if (p === '/api/qt/hub/badges') {
    await ensureDefaultBadges(db);
    if (req.method === 'GET') {
      const list = await rows(db, 'SELECT * FROM badge_def ORDER BY rule_type, threshold, id');
      return json({ ok: true, list });
    }

    if (body.action === 'grant') {
      const targetMa = upMa(body.ma);
      const badgeId = text(body.badge_id, 80, true, 'Mã huy hiệu');
      const note = text(body.note, 300, false, 'Ghi chú');
      if (!targetMa) fail('Thiếu mã nhân viên.');
      const nv = await first(db, 'SELECT ma FROM nv WHERE ma = ? AND active = 1', targetMa);
      if (!nv) fail('Không tìm thấy nhân viên đang hoạt động.', 404);
      const badge = await first(db, 'SELECT * FROM badge_def WHERE id = ?', badgeId);
      if (!badge) fail('Không tìm thấy huy hiệu.', 404);

      const ins = await stmt(
        db,
        'INSERT OR IGNORE INTO nv_badge (ma, badge_id, granted_by, note, at) VALUES (?, ?, ?, ?, ?)',
        targetMa, badge.id, ma || me.ten || 'admin', note || null, now
      ).run();
      if (changes(ins) !== 1) fail('Nhân viên đã sở hữu huy hiệu này.', 409);

      if (Number(badge.bonus_coins) > 0) {
        await adjustCoin(db, {
          ma: targetMa,
          wallet: 'spend',
          delta: Number(badge.bonus_coins),
          loai: 'streak_bonus',
          ref_id: badge.id,
          note: 'Nhận huy hiệu: ' + badge.ten,
          actor_ma: ma || null,
          now,
          cfg,
          randHex: ctx.randHex
        });
      }
      await push(ctx, cfg, [targetMa], {
        t: 'Bạn nhận được huy hiệu mới!',
        b: `${badge.icon} ${badge.ten}${badge.bonus_coins > 0 ? ` (+${badge.bonus_coins} Xu)` : ''}`,
        u: '/?tab=hub',
        tag: `badge_${badge.id}`
      });
      return json({ ok: true, granted: true });
    }

    const old = body.id ? await first(db, 'SELECT * FROM badge_def WHERE id = ?', text(body.id, 80, true, 'Mã huy hiệu')) : null;
    const id = old ? old.id : (body.id ? text(body.id, 80, true, 'Mã huy hiệu') : genId('bg', ctx.randHex));
    if (!old && !/^[a-zA-Z0-9_-]{2,80}$/.test(id)) fail('Mã huy hiệu chỉ gồm chữ, số, _ hoặc -.');
    const ten = text(body.ten ?? old?.ten, 80, true, 'Tên huy hiệu');
    const mo_ta = Object.hasOwn(body, 'mo_ta') ? text(body.mo_ta, 300, false, 'Mô tả') : (old?.mo_ta || '');
    const icon = text(body.icon ?? old?.icon, 20, true, 'Biểu tượng');
    const ruleType = text(body.rule_type ?? old?.rule_type ?? 'manual', 40, true, 'Loại điều kiện');
    if (!BADGE_RULE_TYPES.includes(ruleType)) fail('Loại điều kiện huy hiệu không hợp lệ.');
    const threshold = body.threshold ?? old?.threshold ?? 0;
    if (!Number.isSafeInteger(threshold) || threshold < 0) fail('Ngưỡng đạt huy hiệu không hợp lệ.');
    const bonusCoins = body.bonus_coins ?? old?.bonus_coins ?? 0;
    if (!Number.isSafeInteger(bonusCoins) || bonusCoins < 0) fail('Xu thưởng không hợp lệ.');
    const active = body.active ?? old?.active ?? 1;
    if (![0, 1].includes(active)) fail('Trạng thái kích hoạt không hợp lệ.');

    const badge = {
      id,
      ten,
      mo_ta: mo_ta || null,
      icon,
      rule_type: ruleType,
      threshold,
      bonus_coins: bonusCoins,
      active
    };

    if (old) {
      await stmt(
        db,
        'UPDATE badge_def SET ten = ?, mo_ta = ?, icon = ?, rule_type = ?, threshold = ?, bonus_coins = ?, active = ? WHERE id = ?',
        badge.ten, badge.mo_ta, badge.icon, badge.rule_type, badge.threshold, badge.bonus_coins, badge.active, badge.id
      ).run();
    } else {
      await stmt(
        db,
        'INSERT INTO badge_def (id, ten, mo_ta, icon, rule_type, threshold, bonus_coins, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        badge.id, badge.ten, badge.mo_ta, badge.icon, badge.rule_type, badge.threshold, badge.bonus_coins, badge.active
      ).run();
    }
    return json({ ok: true, badge });
  }

  return null;
}
