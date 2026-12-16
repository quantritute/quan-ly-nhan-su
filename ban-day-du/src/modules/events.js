import { putMedia, getMediaResponse, deleteMedia } from './r2-media.js';
import { qrcode } from '../qrcode.mjs';

export const EVENTS_MIGRATE_V19 = [
  'CREATE TABLE IF NOT EXISTS club (id TEXT PRIMARY KEY, ten TEXT NOT NULL, mo_ta TEXT, lich_sinh_hoat TEXT, leader_ma TEXT, r2_key TEXT, anh_b64 TEXT, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)',
  "CREATE TABLE IF NOT EXISTS club_member (club_id TEXT NOT NULL, ma TEXT NOT NULL, ten TEXT NOT NULL, pb TEXT, vai_tro TEXT NOT NULL DEFAULT 'member', joined_at INTEGER NOT NULL, PRIMARY KEY (club_id, ma))",
  'CREATE INDEX IF NOT EXISTS club_member_ma ON club_member(ma)',
  "CREATE TABLE IF NOT EXISTS event (id TEXT PRIMARY KEY, club_id TEXT, tieu_de TEXT NOT NULL, mo_ta TEXT, loai TEXT NOT NULL, start_at INTEGER NOT NULL, end_at INTEGER NOT NULL, dia_diem TEXT, scope_cn TEXT, capacity INTEGER DEFAULT 0, bonus_coins INTEGER DEFAULT 0, checkin_code TEXT, r2_key TEXT, anh_b64 TEXT, status TEXT NOT NULL DEFAULT 'open', reminded_24h INTEGER DEFAULT 0, reminded_1h INTEGER DEFAULT 0, created_by TEXT, created_at INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS event_start ON event(start_at DESC)',
  'CREATE TABLE IF NOT EXISTS event_rsvp (event_id TEXT NOT NULL, ma TEXT NOT NULL, ten TEXT NOT NULL, pb TEXT, status TEXT NOT NULL, checked_in_at INTEGER, coin_awarded INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (event_id, ma))',
  'CREATE INDEX IF NOT EXISTS event_rsvp_ma ON event_rsvp(ma, status)'
];

const HOUR = 3600000;
const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const first = (db, sql, ...args) => stmt(db, sql, ...args).first();
const rows = async (db, sql, ...args) => (await stmt(db, sql, ...args).all()).results;
const changes = r => Number(r.meta?.changes ?? r.changes ?? 0);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { eventsStatus: status }); };
const normalize = v => String(v || '').trim().toUpperCase();
const text = (v, max = 10000) => {
  if (typeof v !== 'string' || v.length > max) fail('Nội dung không hợp lệ.');
  return v.trim();
};
const integer = v => {
  if (!Number.isSafeInteger(v) || v < 0) fail('Giá trị số không hợp lệ.');
  return v;
};
const routes = {
  '/api/hub/events': ['GET'], '/api/hub/events/rsvp': ['POST'],
  '/api/hub/events/checkin': ['POST'], '/api/hub/clubs': ['GET'],
  '/api/hub/clubs/membership': ['POST'], '/api/hub/events/img': ['GET'],
  '/api/qt/hub/events': ['GET', 'POST'], '/api/qt/hub/events/qr': ['GET'],
  '/api/qt/hub/events/attendees': ['GET'], '/api/qt/hub/clubs': ['GET', 'POST']
};

async function push(db, helpers, mas, message) {
  if (!mas.length || !helpers.pushTo) return;
  const cfg = helpers.cfg || (helpers.getCfg ? await helpers.getCfg(db) : {});
  await helpers.pushTo(db, cfg, helpers.url?.origin || cfg.origin || '', mas, message);
}

export async function eventsCron(env, helpers = {}) {
  const db = env.DB, now = helpers.now ?? Date.now();
  if (helpers.ensureSchema) await helpers.ensureSchema(db);
  let reminded = 0;
  for (const [flag, hours] of [['reminded_24h', 24], ['reminded_1h', 1]]) {
    const list = await rows(db, `SELECT id, tieu_de FROM event WHERE status = 'open' AND ${flag} = 0 AND start_at > ? AND start_at <= ?`, now, now + hours * HOUR);
    for (const event of list) {
      const claim = await stmt(db, `UPDATE event SET ${flag} = 1 WHERE id = ? AND ${flag} = 0 AND status = 'open' AND start_at > ? AND start_at <= ?`, event.id, now, now + hours * HOUR).run();
      if (changes(claim) !== 1) continue;
      const people = await rows(db, "SELECT ma FROM event_rsvp WHERE event_id = ? AND status = 'going'", event.id);
      await push(db, helpers, people.map(x => x.ma), { t: 'Sự kiện Alpha Books', b: `${event.tieu_de} sẽ bắt đầu trong ${hours} giờ tới.`, u: '/?tab=hub', tag: `event_${event.id}_${hours}h` });
      reminded++;
    }
  }
  return { reminded };
}

function decodeImage(value) {
  if (typeof value !== 'string' || value.length > 820000) fail('Ảnh tối đa 600KB.');
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) fail('Ảnh phải là JPEG, PNG hoặc WebP dạng data URL.');
  let bytes;
  try { bytes = Uint8Array.from(atob(match[2]), c => c.charCodeAt(0)); } catch { fail('Ảnh không hợp lệ.'); }
  if (!bytes.length || bytes.length > 600 * 1024) fail('Ảnh tối đa 600KB.');
  const hex = [...bytes.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
  const valid = match[1] === 'image/jpeg' ? hex.startsWith('ffd8ff') : match[1] === 'image/png' ? hex.startsWith('89504e470d0a1a0a') : hex.startsWith('52494646') && hex.slice(16, 24) === '57454250';
  if (!valid) fail('Định dạng ảnh không khớp nội dung.');
  return { bytes, mime: match[1] };
}

// A fresh key prevents a failed database write from replacing the previous image.
async function saveWithImage(ctx, table, item, old, body, extra = []) {
  let freshKey = null;
  if (Object.hasOwn(body, 'anh_b64')) {
    item.r2_key = null; item.anh_b64 = null;
    if (body.anh_b64 !== null && body.anh_b64 !== '') {
      const { bytes, mime } = decodeImage(body.anh_b64);
      const result = await putMedia(ctx.env, `events/${table}/${item.id}/${crypto.randomUUID()}`, bytes, mime);
      item.r2_key = result.key;
      freshKey = result.key;
      if (result.storage === 'fallback') item.anh_b64 = body.anh_b64;
    }
  }
  const keys = Object.keys(item);
  const write = old
    ? stmt(ctx.db, `UPDATE ${table} SET ${keys.filter(k => k !== 'id').map(k => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.filter(k => k !== 'id').map(k => item[k]), item.id)
    : stmt(ctx.db, `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map(k => item[k]));
  try { await ctx.db.batch([write, ...extra]); }
  catch (error) { if (freshKey) await deleteMedia(ctx.env, freshKey); throw error; }
  if (old?.r2_key && Object.hasOwn(body, 'anh_b64') && old.r2_key !== item.r2_key) await deleteMedia(ctx.env, old.r2_key);
}

function mediaView(row, type) {
  const { r2_key, anh_b64, ...item } = row;
  item.co_anh = Boolean(r2_key || anh_b64);
  item.anh_url = item.co_anh ? `/api/hub/events/img?type=${type}&id=${encodeURIComponent(item.id)}` : '';
  return item;
}

const eventSelect = `SELECT e.*, c.ten AS club_ten,
  (SELECT COUNT(*) FROM event_rsvp r WHERE r.event_id = e.id AND r.status = 'going') AS going_count,
  (SELECT COUNT(*) FROM event_rsvp r WHERE r.event_id = e.id AND r.status = 'waitlist') AS waitlist_count,
  (SELECT COUNT(*) FROM event_rsvp r WHERE r.event_id = e.id AND r.checked_in_at IS NOT NULL) AS checked_in_count,
  (SELECT status FROM event_rsvp r WHERE r.event_id = e.id AND r.ma = ?) AS my_status,
  (SELECT checked_in_at FROM event_rsvp r WHERE r.event_id = e.id AND r.ma = ?) AS my_checked_in
  FROM event e LEFT JOIN club c ON c.id = e.club_id`;

export async function handleEventsApi(ctx) {
  if (!routes[ctx.p]) return null;
  try { return await handle(ctx); }
  catch (error) {
    if (error.eventsStatus) return ctx.json({ ok: false, loi: error.message }, error.eventsStatus);
    throw error;
  }
}

async function handle(ctx) {
  const { db, req, p, json } = ctx, now = ctx.now ?? Date.now();
  const url = ctx.url || new URL(req.url), body = ctx.body || {};
  const admin = await ctx.qtUser(db, req), session = await ctx.sess('nv');
  const user = session || admin;
  if (!user) fail('Chưa đăng nhập.', 401);
  if (!routes[p].includes(req.method)) return json({ ok: false, loi: 'Phương thức không được hỗ trợ.' }, 405, { Allow: routes[p].join(', ') });
  const me = user.nv || user, ma = normalize(me.ma);
  const requireMa = () => { if (!ma) fail('Cần tài khoản nhân viên.', 403); };
  const leader = async id => Boolean(ma && id && await first(db, 'SELECT id FROM club WHERE id = ? AND leader_ma = ? AND active = 1', id, ma));
  const authorize = async clubId => { if (!admin && !await leader(clubId)) fail('Không có quyền quản lý sự kiện này.', 403); };
  const getEvent = async id => {
    if (typeof id !== 'string' || !id) fail('Thiếu mã sự kiện.');
    const event = await first(db, 'SELECT * FROM event WHERE id = ?', id);
    if (!event) fail('Không tìm thấy sự kiện.', 404);
    return event;
  };

  if (p === '/api/hub/events/img') {
    const type = url.searchParams.get('type');
    if (!['event', 'club'].includes(type)) fail('Loại ảnh không hợp lệ.');
    const item = await first(db, `SELECT r2_key, anh_b64 FROM ${type} WHERE id = ?`, url.searchParams.get('id'));
    if (!item) fail('Không tìm thấy ảnh.', 404);
    if (item.r2_key) {
      const response = await getMediaResponse(ctx.env, item.r2_key);
      if (response) return response;
    }
    if (!item.anh_b64) fail('Không tìm thấy ảnh.', 404);
    const { bytes, mime } = decodeImage(item.anh_b64);
    return new Response(bytes, { headers: { 'content-type': mime, 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' } });
  }

  if (p === '/api/hub/events' || (p === '/api/qt/hub/events' && req.method === 'GET')) {
    const management = p.startsWith('/api/qt/'), where = [], args = [ma, ma];
    if (management && !admin) {
      if (!ma || !await first(db, 'SELECT id FROM club WHERE leader_ma = ? AND active = 1', ma)) fail('Không có quyền quản lý.', 403);
      where.push('c.leader_ma = ? AND c.active = 1'); args.push(ma);
    }
    if (!management) {
      const scope = url.searchParams.get('scope') || 'upcoming';
      if (!['upcoming', 'past', 'mine'].includes(scope)) fail('Phạm vi không hợp lệ.');
      if (scope === 'mine') { where.push("EXISTS (SELECT 1 FROM event_rsvp r WHERE r.event_id = e.id AND r.ma = ? AND r.status IN ('going', 'waitlist'))"); args.push(ma); }
      else { where.push(scope === 'past' ? 'e.end_at <= ?' : 'e.end_at > ?'); args.push(now); }
    }
    if (url.searchParams.get('club_id')) { where.push('e.club_id = ?'); args.push(url.searchParams.get('club_id')); }
    const list = await rows(db, eventSelect + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY e.start_at DESC, e.id', ...args);
    return json({ ok: true, list: list.map(row => { const item = mediaView(row, 'event'); if (!management) delete item.checkin_code; return item; }) });
  }

  if (p === '/api/hub/events/rsvp') {
    requireMa();
    if (!['join', 'cancel'].includes(body.action)) fail('Thao tác không hợp lệ.');
    const event = await getEvent(body.event_id);
    if (body.action === 'join') {
      if (event.status !== 'open' || event.end_at <= now) fail('Sự kiện đã đóng hoặc kết thúc.');
      // Admission and capacity counting execute in a single SQLite statement.
      await stmt(db, `INSERT INTO event_rsvp (event_id, ma, ten, pb, status, at)
        SELECT e.id, ?, ?, ?, CASE WHEN e.capacity > 0 AND (SELECT COUNT(*) FROM event_rsvp WHERE event_id = e.id AND status = 'going' AND ma <> ?) >= e.capacity THEN 'waitlist' ELSE 'going' END, ?
        FROM event e WHERE e.id = ? AND e.status = 'open' AND e.end_at > ?
        ON CONFLICT(event_id, ma) DO UPDATE SET status = excluded.status, at = excluded.at
        WHERE event_rsvp.status = 'cancelled'`, ma, me.ten || ma, me.pb || '', ma, now, event.id, now).run();
    } else {
      const result = await db.batch([
        stmt(db, "UPDATE event_rsvp SET status = 'cancelled' WHERE event_id = ? AND ma = ? AND status = 'going'", event.id, ma),
        stmt(db, `UPDATE event_rsvp SET status = 'going' WHERE event_id = ? AND ma = (
          SELECT ma FROM event_rsvp WHERE event_id = ? AND status = 'waitlist' ORDER BY at ASC, ma ASC LIMIT 1)
          AND changes() = 1 AND EXISTS (SELECT 1 FROM event e WHERE e.id = ? AND e.capacity > 0
            AND (SELECT COUNT(*) FROM event_rsvp WHERE event_id = e.id AND status = 'going') < e.capacity)
          RETURNING ma`, event.id, event.id, event.id),
        stmt(db, "UPDATE event_rsvp SET status = 'cancelled' WHERE event_id = ? AND ma = ? AND status = 'waitlist'", event.id, ma)
      ]);
      const promoted = result[1].results || [];
      await push(db, ctx, promoted.map(x => x.ma), { t: 'Đã có chỗ tham gia!', b: `Bạn đã được xác nhận tham gia ${event.tieu_de}.`, u: '/?tab=hub', tag: `event_${event.id}_seat` });
    }
    return json({ ok: true, rsvp: await first(db, 'SELECT * FROM event_rsvp WHERE event_id = ? AND ma = ?', event.id, ma) });
  }

  if (p === '/api/hub/events/checkin') {
    requireMa();
    const event = await getEvent(body.event_id);
    let code = text(body.code, 200);
    if (/^ALPHA-EVENT:/i.test(code)) {
      const parts = code.split(':');
      if (parts.length !== 3 || parts[1] !== event.id) fail('Mã QR không thuộc sự kiện này.');
      code = parts[2];
    }
    if (!/^[a-z0-9]{6}$/i.test(code) || normalize(code) !== event.checkin_code?.toUpperCase()) fail('Mã check-in không đúng.');
    if (event.status !== 'open' || now < event.start_at - HOUR || now > event.end_at + HOUR) fail('Ngoài thời gian check-in.');
    await stmt(db, `INSERT INTO event_rsvp (event_id, ma, ten, pb, status, checked_in_at, at) VALUES (?, ?, ?, ?, 'going', ?, ?)
      ON CONFLICT(event_id, ma) DO UPDATE SET checked_in_at = COALESCE(event_rsvp.checked_in_at, excluded.checked_in_at), status = 'going'`, event.id, ma, me.ten || ma, me.pb || '', now, now).run();
    let awarded = false;
    if (event.bonus_coins > 0 && ctx.adjustCoin) {
      const claim = await stmt(db, 'UPDATE event_rsvp SET coin_awarded = 1 WHERE event_id = ? AND ma = ? AND coin_awarded = 0', event.id, ma).run();
      if (changes(claim) === 1) {
        // Helper contract: adjustCoin(db, { ma, wallet, delta, loai, ref_id, ... }).
        // Never release a claim after an ambiguous helper failure: that could pay twice.
        const credit = await ctx.adjustCoin(db, { ma, wallet: 'spend', delta: event.bonus_coins, loai: 'event_bonus', ref_id: event.id, now, cfg: ctx.cfg || {} });
        if (credit?.ok === false) fail('Đã check-in nhưng chưa cộng được xu. Vui lòng báo quản trị viên đối soát.', 503);
        awarded = true;
      }
    }
    return json({ ok: true, awarded, rsvp: await first(db, 'SELECT * FROM event_rsvp WHERE event_id = ? AND ma = ?', event.id, ma) });
  }

  if (p === '/api/hub/clubs/membership') {
    requireMa();
    if (!['join', 'leave'].includes(body.action) || typeof body.club_id !== 'string') fail('Thao tác không hợp lệ.');
    const club = await first(db, 'SELECT * FROM club WHERE id = ?', body.club_id);
    if (!club) fail('Không tìm thấy CLB.', 404);
    if (body.action === 'join') {
      if (!club.active) fail('CLB đã ẩn.');
      await stmt(db, 'INSERT INTO club_member (club_id, ma, ten, pb, vai_tro, joined_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(club_id, ma) DO NOTHING', club.id, ma, me.ten || ma, me.pb || '', club.leader_ma === ma ? 'leader' : 'member', now).run();
    } else {
      if (club.leader_ma === ma) fail('Cần chuyển chủ nhiệm trước khi rời CLB.');
      await stmt(db, 'DELETE FROM club_member WHERE club_id = ? AND ma = ?', club.id, ma).run();
    }
    return json({ ok: true });
  }

  if (p === '/api/hub/clubs' || p === '/api/qt/hub/clubs') {
    const management = p.startsWith('/api/qt/');
    if (management && !admin) fail('Chỉ quản trị viên được quản lý CLB.', 403);
    if (req.method === 'GET') {
      const list = await rows(db, `SELECT c.*, (SELECT COUNT(*) FROM club_member m WHERE m.club_id = c.id) AS member_count,
        EXISTS(SELECT 1 FROM club_member m WHERE m.club_id = c.id AND m.ma = ?) AS joined,
        CASE WHEN c.leader_ma = ? AND ? <> '' THEN 1 ELSE 0 END AS is_leader
        FROM club c ${management ? '' : 'WHERE c.active = 1'} ORDER BY c.ten, c.id`, ma, ma, ma);
      return json({ ok: true, list: list.map(c => mediaView(c, 'club')) });
    }
    const old = body.id ? await first(db, 'SELECT * FROM club WHERE id = ?', text(body.id, 100)) : null;
    if (body.id && !old) fail('Không tìm thấy CLB.', 404);
    const item = { id: old?.id || crypto.randomUUID(), ten: old?.ten || '', mo_ta: old?.mo_ta || '', lich_sinh_hoat: old?.lich_sinh_hoat || '', leader_ma: old?.leader_ma || null, active: old?.active ?? 1, created_at: old?.created_at ?? now };
    for (const k of ['ten', 'mo_ta', 'lich_sinh_hoat']) if (Object.hasOwn(body, k)) item[k] = text(body[k]);
    if (!item.ten) fail('Cần tên CLB.');
    if (Object.hasOwn(body, 'active')) { if (![0, 1].includes(body.active)) fail('Trạng thái CLB không hợp lệ.'); item.active = body.active; }
    if (Object.hasOwn(body, 'leader_ma')) item.leader_ma = body.leader_ma ? normalize(text(body.leader_ma, 100)) : null;
    const extra = [stmt(db, "UPDATE club_member SET vai_tro = 'member' WHERE club_id = ? AND vai_tro = 'leader'", item.id)];
    if (item.leader_ma) {
      const staff = await first(db, 'SELECT ma, ten, pb FROM nv WHERE ma = ? AND active = 1', item.leader_ma);
      if (!staff) fail('Chủ nhiệm phải là nhân viên đang hoạt động.');
      extra.push(stmt(db, "INSERT INTO club_member (club_id, ma, ten, pb, vai_tro, joined_at) VALUES (?, ?, ?, ?, 'leader', ?) ON CONFLICT(club_id, ma) DO UPDATE SET vai_tro = 'leader', ten = excluded.ten, pb = excluded.pb", item.id, item.leader_ma, staff.ten, staff.pb || '', now));
    }
    await saveWithImage(ctx, 'club', item, old, body, extra);
    return json({ ok: true, id: item.id });
  }

  if (p === '/api/qt/hub/events/qr' || p === '/api/qt/hub/events/attendees') {
    const event = await getEvent(url.searchParams.get('id'));
    await authorize(event.club_id);
    if (p.endsWith('/qr')) {
      const qr_payload = `ALPHA-EVENT:${event.id}:${event.checkin_code}`, qr = qrcode(0, 'M');
      qr.addData(qr_payload); qr.make();
      return json({ ok: true, id: event.id, tieu_de: event.tieu_de, checkin_code: event.checkin_code, qr_payload, qr_svg: qr.createSvgTag({ cellSize: 8, margin: 4, scalable: true }) });
    }
    const list = await rows(db, 'SELECT * FROM event_rsvp WHERE event_id = ? ORDER BY at ASC, ma ASC', event.id);
    if (url.searchParams.get('format') === 'csv') {
      const keys = ['ma', 'ten', 'pb', 'status', 'checked_in_at', 'coin_awarded', 'at'];
      const cell = value => { let s = String(value ?? ''); if (/^[\s\u0000-\u001f]*[=+@-]/.test(s) || /^[\t\r\n]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
      return new Response('\uFEFF' + [keys, ...list.map(r => keys.map(k => r[k]))].map(row => row.map(cell).join(',')).join('\r\n'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="event-attendees.csv"', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' } });
    }
    return json({ ok: true, list });
  }

  if (p === '/api/qt/hub/events' && req.method === 'POST') {
    const old = body.id ? await getEvent(body.id) : null;
    if (old) await authorize(old.club_id);
    const item = {
      id: old?.id || crypto.randomUUID(), club_id: old?.club_id || null,
      tieu_de: old?.tieu_de || '', mo_ta: old?.mo_ta || '', loai: old?.loai || 'event',
      start_at: old?.start_at ?? 0, end_at: old?.end_at ?? 0, dia_diem: old?.dia_diem || '', scope_cn: old?.scope_cn || null,
      capacity: old?.capacity ?? 0, bonus_coins: old?.bonus_coins ?? 0, status: old?.status || 'open',
      created_by: old?.created_by ?? ma, created_at: old?.created_at ?? now
    };
    if (Object.hasOwn(body, 'club_id')) item.club_id = body.club_id ? text(body.club_id, 100) : null;
    await authorize(item.club_id);
    if (item.club_id && !await first(db, 'SELECT id FROM club WHERE id = ? AND active = 1', item.club_id)) fail('CLB không hoạt động.');
    for (const k of ['tieu_de', 'mo_ta', 'loai', 'dia_diem', 'status']) if (Object.hasOwn(body, k)) item[k] = text(body[k]);
    if (Object.hasOwn(body, 'scope_cn')) item.scope_cn = body.scope_cn === null ? null : text(body.scope_cn, 500);
    for (const k of ['start_at', 'end_at', 'capacity', 'bonus_coins']) if (Object.hasOwn(body, k)) item[k] = integer(body[k]);
    if (!item.tieu_de || !item.loai || !item.start_at || item.end_at <= item.start_at || !['open', 'closed', 'cancelled'].includes(item.status)) fail('Thông tin sự kiện không hợp lệ.');
    if (!old) item.checkin_code = Array.from(crypto.getRandomValues(new Uint8Array(6)), n => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 32]).join('');
    if (old && old.start_at !== item.start_at) { item.reminded_24h = 0; item.reminded_1h = 0; }
    await saveWithImage(ctx, 'event', item, old, body);
    return json({ ok: true, id: item.id });
  }
  return null;
}
