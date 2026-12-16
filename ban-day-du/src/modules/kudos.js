export const KUDOS_MIGRATE_V17 = [
  'CREATE TABLE IF NOT EXISTS coin_wallet (ma TEXT PRIMARY KEY, give_balance INTEGER NOT NULL DEFAULT 0, spend_balance INTEGER NOT NULL DEFAULT 0, total_received INTEGER NOT NULL DEFAULT 0, total_given INTEGER NOT NULL DEFAULT 0, reset_ym TEXT, updated_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS coin_tx (id TEXT PRIMARY KEY, ma TEXT NOT NULL, wallet TEXT NOT NULL, delta INTEGER NOT NULL, balance_after INTEGER NOT NULL, loai TEXT NOT NULL, ref_id TEXT, note TEXT, actor_ma TEXT, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS coin_tx_ma_at ON coin_tx(ma, at DESC)',
  'CREATE INDEX IF NOT EXISTS coin_tx_loai_ref ON coin_tx(loai, ref_id)',
  'CREATE TABLE IF NOT EXISTS kudos (id TEXT PRIMARY KEY, from_ma TEXT NOT NULL, from_ten TEXT NOT NULL, to_ma TEXT NOT NULL, to_ten TEXT NOT NULL, to_pb TEXT, coins INTEGER NOT NULL, value_tag TEXT NOT NULL, message TEXT NOT NULL, an INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS kudos_at ON kudos(at DESC)',
  'CREATE INDEX IF NOT EXISTS kudos_to ON kudos(to_ma, at DESC)',
  'CREATE INDEX IF NOT EXISTS kudos_from_to ON kudos(from_ma, to_ma, at DESC)',
  'CREATE TABLE IF NOT EXISTS kudos_react (kudos_id TEXT NOT NULL, ma TEXT NOT NULL, icon TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kudos_id, ma))'
];

const HOUR = 3600000;
const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const rows = async (db, sql, ...args) => (await stmt(db, sql, ...args).all()).results;
const parse = v => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } };
const upMa = v => String(v || '').trim().toUpperCase();
const ymVN = now => new Date(now + 7 * HOUR).toISOString().slice(0, 7);
const uid = randHex => 'kc_' + (randHex ? randHex(16) : crypto.randomUUID());
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { kudosStatus: status }); };
const icons = ['👏', '❤️', '🔥'];
const defaults = {
  monthly_give: 100, max_pair_month: 50, min_per_send: 5, max_per_send: 50,
  quick_amounts: [10, 20, 30, 50],
  values: [
    { id: 'tri_thuc', label: 'Tri thức', icon: '📚', color: '#1B365D' },
    { id: 'tan_tam', label: 'Tận tâm', icon: '💛', color: '#D9531E' },
    { id: 'dong_doi', label: 'Đồng đội', icon: '🤝', color: '#0F766E' },
    { id: 'sang_tao', label: 'Sáng tạo', icon: '💡', color: '#7C3AED' },
    { id: 'trach_nhiem', label: 'Trách nhiệm', icon: '🎯', color: '#B45309' }
  ]
};

function config(cfg = {}) {
  const raw = parse(cfg.kudos_cfg) || {};
  const value = { ...defaults, ...raw };
  validateConfig(value);
  return value;
}

function validateConfig(v) {
  for (const k of ['monthly_give', 'max_pair_month', 'min_per_send', 'max_per_send']) {
    if (!Number.isSafeInteger(v[k]) || v[k] < (k === 'min_per_send' || k === 'max_per_send' ? 1 : 0) || v[k] > 100000000) fail('Định mức Xu không hợp lệ.');
  }
  if (v.min_per_send > v.max_per_send || !Array.isArray(v.quick_amounts) || v.quick_amounts.length > 20 || v.quick_amounts.some(n => !Number.isSafeInteger(n) || n < v.min_per_send || n > v.max_per_send)) fail('Mức Xu gửi nhanh không hợp lệ.');
  if (!Array.isArray(v.values) || !v.values.length || v.values.length > 30 || v.values.some(x => !x || typeof x.id !== 'string' || !/^[a-z0-9_]{1,40}$/.test(x.id) || typeof x.label !== 'string' || !x.label.trim() || x.label.length > 80 || typeof x.icon !== 'string' || !x.icon || x.icon.length > 20 || typeof x.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(x.color)) || new Set(v.values.map(x => x.id)).size !== v.values.length) fail('Giá trị cốt lõi không hợp lệ.');
}

function monthRange(ym, quarter = false) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || Number(ym.slice(0, 4)) < 1000) fail('Tháng không hợp lệ.');
  const year = Number(ym.slice(0, 4)), month = Number(ym.slice(5)) - 1;
  const start = quarter ? Math.floor(month / 3) * 3 : month;
  return [Date.UTC(year, start, 1) - 7 * HOUR, Date.UTC(year, start + (quarter ? 3 : 1), 1) - 7 * HOUR];
}

// These statements must stay in one D1 batch: the ledger records the actual reset delta.
function walletStatements(db, ma, cfg, now, helpers = {}) {
  const ym = ymVN(now), amount = config(cfg).monthly_give;
  return [
    stmt(db, 'INSERT INTO coin_wallet (ma, updated_at) VALUES (?, ?) ON CONFLICT(ma) DO NOTHING', ma, now),
    stmt(db, `INSERT INTO coin_tx (id, ma, wallet, delta, balance_after, loai, ref_id, note, actor_ma, at)
      SELECT ?, ma, 'give', ? - give_balance, ?, 'monthly_grant', ?, ?, NULL, ? FROM coin_wallet
      WHERE ma = ? AND reset_ym IS NOT ?`, uid(helpers.randHex), amount, amount, ym, 'Định mức Xu tặng hàng tháng', now, ma, ym),
    stmt(db, 'UPDATE coin_wallet SET give_balance = ?, reset_ym = ?, updated_at = ? WHERE ma = ? AND reset_ym IS NOT ?', amount, ym, now, ma, ym)
  ];
}

export async function ensureWallet(db, ma, cfg, now = Date.now(), helpers = {}) {
  ma = upMa(ma);
  if (!ma) fail('Thiếu mã nhân viên.');
  const result = await db.batch([...walletStatements(db, ma, cfg, now, helpers), stmt(db, 'SELECT * FROM coin_wallet WHERE ma = ?', ma)]);
  return result[result.length - 1].results[0];
}

// An internal batch plan lets a send include all recipient credits in the same transaction.
// Public callers omit plan; a failed debit never creates a ledger entry.
export async function adjustCoin(db, options, plan = null) {
  const { wallet, delta, loai, ref_id = null, note = null, actor_ma = null, now = Date.now(), cfg = {}, randHex } = options;
  const ma = upMa(options.ma);
  if (!ma || !['give', 'spend'].includes(wallet) || !Number.isSafeInteger(delta) || delta === 0 || typeof loai !== 'string' || !loai) fail('Giao dịch Xu không hợp lệ.');
  const col = wallet + '_balance', id = uid(randHex);
  const total = loai === 'kudos_send' && delta < 0 ? ', total_given = total_given + ' + (-delta) : loai === 'kudos_recv' && delta > 0 ? ', total_received = total_received + ' + delta : '';
  const statements = walletStatements(db, ma, cfg, now, { randHex });
  const updateIndex = statements.length;
  statements.push(stmt(db, `UPDATE coin_wallet SET ${col} = ${col} + ?, updated_at = ?${total} WHERE ma = ? AND ${col} >= ? AND ${col} <= ?`, delta, now, ma, Math.max(0, -delta), Number.MAX_SAFE_INTEGER - Math.max(0, delta)));
  statements.push(stmt(db, `INSERT INTO coin_tx (id, ma, wallet, delta, balance_after, loai, ref_id, note, actor_ma, at)
    SELECT ?, ma, ?, ?, ${col}, ?, ?, ?, ?, ? FROM coin_wallet WHERE ma = ? AND changes() = 1`, id, wallet, delta, loai, ref_id, note, actor_ma, now, ma));
  statements.push(stmt(db, 'SELECT balance_after FROM coin_tx WHERE id = ?', id));
  if (plan) {
    plan.push(...statements);
    // Abort the whole send if a recipient credit could not be applied (including overflow).
    plan.push(stmt(db, `INSERT INTO coin_tx (id, ma, wallet, delta, balance_after, loai, at)
      SELECT ?, ?, ?, 0, NULL, 'credit_failed', ? WHERE NOT EXISTS (SELECT 1 FROM coin_tx WHERE id = ?)`, uid(randHex), ma, wallet, now, id));
    return { ok: true, tx_id: id };
  }
  const result = await db.batch(statements);
  if (result[updateIndex].meta?.changes !== 1) return { ok: false, error: delta < 0 ? 'Số dư không đủ.' : 'Số dư vượt giới hạn.' };
  return { ok: true, balance: result[result.length - 1].results[0].balance_after, tx_id: id };
}

export async function kudosCron(env, helpers) {
  const db = env.DB, now = helpers.now ?? Date.now(), ym = ymVN(now);
  if (helpers.ensureSchema) await helpers.ensureSchema(db);
  const cfg = await helpers.getCfg(db);
  if (cfg.kudos_last_reset_ym === ym) return { reset: 0, ym };
  const staff = await rows(db, 'SELECT ma FROM nv WHERE active = 1');
  for (const n of staff) await ensureWallet(db, n.ma, cfg, now, helpers);
  await helpers.setCfg(db, { kudos_last_reset_ym: ym });
  return { reset: staff.length, ym };
}

const staffSql = `SELECT n.ma, COALESCE(NULLIF(json_extract(h.du_lieu, '$.ten'), ''), n.ten) AS ten,
  COALESCE(NULLIF(json_extract(h.du_lieu, '$.pb'), ''), n.pb, '') AS pb,
  COALESCE(json_extract(h.du_lieu, '$.cn'), '') AS cn
  FROM nv n LEFT JOIN ho_so h ON h.ma = n.ma`;
const routes = {
  '/api/hub/kudos/wallet': ['GET'], '/api/hub/kudos/peers': ['GET'],
  '/api/hub/kudos/feed': ['GET'], '/api/hub/kudos/send': ['POST'],
  '/api/hub/kudos/react': ['POST'], '/api/hub/kudos/leaderboard': ['GET'],
  '/api/qt/hub/kudos/config': ['GET', 'POST'], '/api/qt/hub/kudos/grant': ['POST'],
  '/api/qt/hub/kudos/hide': ['POST'], '/api/qt/hub/kudos/export': ['GET'],
  '/api/qt/hub/kudos/report': ['GET'], '/api/qt/hub/kudos/logs': ['GET'],
  '/api/qt/hub/kudos/adjustments': ['GET']
};

async function push(ctx, cfg, mas, message) {
  try { if (ctx.pushTo) await ctx.pushTo(ctx.db, cfg, ctx.url?.origin || new URL(ctx.req.url).origin, mas, message); }
  catch { /* Notifications are best effort; coin transfers have already committed. */ }
}

export async function handleKudosApi(ctx) {
  if (!routes[ctx.p]) return null;
  try { return await handle(ctx); }
  catch (error) {
    if (error.kudosStatus) return ctx.json({ ok: false, loi: error.message, error: error.message }, error.kudosStatus);
    throw error;
  }
}

async function handle(ctx) {
  const { db, p, req, json } = ctx, cfg = ctx.cfg || {}, body = ctx.body || {}, now = ctx.now ?? Date.now();
  const adminRoute = p.startsWith('/api/qt/');
  const employee = adminRoute ? null : await ctx.sess('nv');
  const admin = adminRoute || !employee ? await ctx.qtUser(db, req) : null;
  const user = employee || admin;
  if (!user) fail('Chưa đăng nhập.', 401);
  if (!routes[p].includes(req.method)) return json({ ok: false, loi: 'Phương thức không được hỗ trợ.' }, 405, { Allow: routes[p].join(', ') });
  const me = user.nv || user, ma = upMa(me.ma), settings = config(cfg), query = (ctx.url || new URL(req.url)).searchParams;
  if (p.endsWith('/config')) {
    if (req.method === 'GET') return json({ ok: true, config: settings });
    const value = Object.fromEntries(Object.keys(defaults).map(k => [k, body[k] ?? settings[k]]));
    validateConfig(value);
    await ctx.setCfg(db, { kudos_cfg: JSON.stringify(value) });
    return json({ ok: true, config: value });
  }
  if (p.endsWith('/grant')) {
    const target = upMa(body.ma), note = typeof body.note === 'string' ? body.note.trim() : '';
    if (!Number.isSafeInteger(body.delta) || !body.delta || [...note].length < 3 || [...note].length > 200) fail('Số Xu hoặc lý do điều chỉnh không hợp lệ.');
    if (!await stmt(db, 'SELECT ma FROM nv WHERE ma = ? AND active = 1', target).first()) fail('Không tìm thấy nhân viên đang hoạt động.', 404);
    const result = await adjustCoin(db, { ma: target, wallet: 'spend', delta: body.delta, loai: 'admin_grant', note, actor_ma: ma || null, now, cfg, randHex: ctx.randHex });
    if (!result.ok) fail(result.error, 409);
    if (body.delta > 0) await push(ctx, cfg, [target], { t: 'Alpha Coin', b: `Bạn được cộng ${body.delta} Xu. ${note}`, u: '/?tab=hub', tag: result.tx_id });
    return json(result);
  }
  if (p.endsWith('/hide')) {
    if (typeof body.id !== 'string' || ![0, 1].includes(body.an)) fail('Bài Kudos hoặc trạng thái không hợp lệ.');
    const result = await stmt(db, 'UPDATE kudos SET an = ? WHERE id = ?', body.an, body.id).run();
    if (result.meta?.changes !== 1) fail('Không tìm thấy bài Kudos.', 404);
    return json({ ok: true });
  }
  if (p.endsWith('/export')) return exportCsv(db, query.get('ym') || ymVN(now));
  if (p.endsWith('/report')) {
    const ym = query.get('ym') || ymVN(now), pb = (query.get('pb') || '').trim();
    const [start, end] = monthRange(ym);
    const pbCond = pb ? ' AND COALESCE(to_pb, \'\') = ?' : '', pbArgs = pb ? [pb] : [];
    const [summary, topRecv, topGive, topDepts, byValue, depts, adjSum] = await Promise.all([
      stmt(db, `SELECT COUNT(*) AS total_kudos, COALESCE(SUM(coins), 0) AS total_coins, COUNT(DISTINCT from_ma) AS unique_senders, COUNT(DISTINCT to_ma) AS unique_receivers FROM kudos WHERE an = 0 AND at >= ? AND at < ?${pbCond}`, start, end, ...pbArgs).first(),
      rows(db, `SELECT to_ma AS ma, MAX(to_ten) AS ten, COALESCE(MAX(to_pb), '') AS pb, SUM(coins) AS coins, COUNT(*) AS count FROM kudos WHERE an = 0 AND at >= ? AND at < ?${pbCond} GROUP BY to_ma ORDER BY coins DESC, count DESC, ma LIMIT 30`, start, end, ...pbArgs),
      rows(db, `SELECT from_ma AS ma, MAX(from_ten) AS ten, SUM(coins) AS coins, COUNT(*) AS count FROM kudos WHERE an = 0 AND at >= ? AND at < ?${pbCond} GROUP BY from_ma ORDER BY coins DESC, count DESC, ma LIMIT 30`, start, end, ...pbArgs),
      rows(db, "SELECT COALESCE(NULLIF(to_pb, ''), 'Chưa phân phòng') AS pb, SUM(coins) AS coins, COUNT(*) AS count, COUNT(DISTINCT to_ma) AS receivers FROM kudos WHERE an = 0 AND at >= ? AND at < ? GROUP BY COALESCE(NULLIF(to_pb, ''), 'Chưa phân phòng') ORDER BY coins DESC, pb LIMIT 30", start, end),
      rows(db, `SELECT value_tag, SUM(coins) AS coins, COUNT(*) AS count FROM kudos WHERE an = 0 AND at >= ? AND at < ?${pbCond} GROUP BY value_tag ORDER BY count DESC, coins DESC`, start, end, ...pbArgs),
      rows(db, "SELECT DISTINCT COALESCE(NULLIF(json_extract(h.du_lieu, '$.pb'), ''), n.pb, '') AS pb FROM nv n LEFT JOIN ho_so h ON h.ma = n.ma WHERE n.active = 1 AND pb != '' ORDER BY pb"),
      stmt(db, "SELECT COUNT(*) AS adj_count, COALESCE(SUM(CASE WHEN delta > 0 THEN delta ELSE 0 END), 0) AS adj_plus, COALESCE(SUM(CASE WHEN delta < 0 THEN -delta ELSE 0 END), 0) AS adj_minus FROM coin_tx WHERE loai = 'admin_grant' AND at >= ? AND at < ?", start, end).first()
    ]);
    return json({ ok: true, ym, pb, config: settings, summary: { ...summary, ...adjSum }, top_received: topRecv, top_given: topGive, top_departments: topDepts, by_value: byValue, departments: depts.map(d => d.pb).filter(Boolean) });
  }
  if (p.endsWith('/logs')) {
    const ym = query.get('ym') || ymVN(now), pb = (query.get('pb') || '').trim(), tag = (query.get('tag') || '').trim(), an = query.get('an') || 'all', q = (query.get('q') || '').trim().toLowerCase();
    const [start, end] = monthRange(ym);
    const where = ['k.at >= ?', 'k.at < ?'], args = [start, end];
    if (pb) { where.push("COALESCE(k.to_pb, '') = ?"); args.push(pb); }
    if (tag) { where.push('k.value_tag = ?'); args.push(tag); }
    if (an === '0' || an === '1') { where.push('k.an = ?'); args.push(Number(an)); }
    if (q) { where.push('(lower(k.from_ma) LIKE ? OR lower(k.from_ten) LIKE ? OR lower(k.to_ma) LIKE ? OR lower(k.to_ten) LIKE ? OR lower(k.message) LIKE ?)'); const like = `%${q}%`; args.push(like, like, like, like, like); }
    const list = await rows(db, `SELECT k.* FROM kudos k WHERE ${where.join(' AND ')} ORDER BY k.at DESC, k.id DESC LIMIT 200`, ...args);
    return json({ ok: true, ym, list });
  }
  if (p.endsWith('/adjustments')) {
    const ym = query.get('ym') || ymVN(now), pb = (query.get('pb') || '').trim(), q = (query.get('q') || '').trim().toLowerCase();
    const [start, end] = monthRange(ym);
    const where = ["t.loai = 'admin_grant'", 't.at >= ?', 't.at < ?'], args = [start, end];
    if (pb) { where.push("COALESCE(NULLIF(json_extract(h.du_lieu, '$.pb'), ''), n.pb, '') = ?"); args.push(pb); }
    if (q) { where.push("(lower(t.ma) LIKE ? OR lower(COALESCE(NULLIF(json_extract(h.du_lieu, '$.ten'), ''), n.ten, '')) LIKE ? OR lower(COALESCE(t.note, '')) LIKE ?)"); const like = `%${q}%`; args.push(like, like, like); }
    const list = await rows(db, `SELECT t.id, t.ma, COALESCE(NULLIF(json_extract(h.du_lieu, '$.ten'), ''), n.ten, t.ma) AS ten, COALESCE(NULLIF(json_extract(h.du_lieu, '$.pb'), ''), n.pb, '') AS pb, t.delta, t.balance_after, t.note, COALESCE(t.actor_ma, 'quantri') AS actor_ma, t.at FROM coin_tx t LEFT JOIN nv n ON n.ma = t.ma LEFT JOIN ho_so h ON h.ma = t.ma WHERE ${where.join(' AND ')} ORDER BY t.at DESC, t.id DESC LIMIT 200`, ...args);
    let total_plus = 0, total_minus = 0;
    for (const r of list) { if (r.delta > 0) total_plus += r.delta; else total_minus += -r.delta; }
    return json({ ok: true, ym, summary: { count: list.length, total_plus, total_minus }, list });
  }
  if (p.endsWith('/leaderboard')) {
    const period = query.get('period') || 'month';
    if (!['month', 'quarter'].includes(period)) fail('Kỳ thống kê không hợp lệ.');
    const [start, end] = monthRange(ymVN(now), period === 'quarter');
    const top = async direction => rows(db, `SELECT ${direction}_ma AS ma, MAX(${direction}_ten) AS ten, SUM(coins) AS coins, COUNT(*) AS count FROM kudos WHERE an = 0 AND at >= ? AND at < ? GROUP BY ${direction}_ma ORDER BY coins DESC, ma LIMIT 20`, start, end);
    return json({ ok: true, period, top_received: await top('to'), top_given: await top('from'), top_departments: await rows(db, "SELECT COALESCE(to_pb, '') AS pb, SUM(coins) AS coins, COUNT(*) AS count FROM kudos WHERE an = 0 AND at >= ? AND at < ? GROUP BY COALESCE(to_pb, '') ORDER BY coins DESC, pb LIMIT 20", start, end) });
  }
  if (p.endsWith('/feed')) {
    const canSeeAll = query.get('all') === '1' && (admin || await ctx.qtUser(db, req));
    const where = [canSeeAll ? '1 = 1' : 'k.an = 0'], args = [];
    for (const [param, col] of [['tag', 'value_tag'], ['pb', 'to_pb']]) if (query.get(param)) { where.push(`k.${col} = ?`); args.push(query.get(param)); }
    if (query.get('cursor')) {
      const c = parse(query.get('cursor'));
      if (!Array.isArray(c) || c.length !== 2 || !Number.isSafeInteger(c[0]) || typeof c[1] !== 'string' || c[1].length > 100) fail('Con trỏ trang không hợp lệ.');
      where.push('(k.at < ? OR (k.at = ? AND k.id < ?))'); args.push(c[0], c[0], c[1]);
    }
    const limit = query.has('limit') ? Number(query.get('limit')) : 20;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail('Số lượng bài phải từ 1 đến 100.');
    const list = await rows(db, `SELECT k.*,
      (SELECT COUNT(*) FROM kudos_react r WHERE r.kudos_id = k.id AND r.icon = '👏') AS clap,
      (SELECT COUNT(*) FROM kudos_react r WHERE r.kudos_id = k.id AND r.icon = '❤️') AS heart,
      (SELECT COUNT(*) FROM kudos_react r WHERE r.kudos_id = k.id AND r.icon = '🔥') AS fire,
      (SELECT icon FROM kudos_react r WHERE r.kudos_id = k.id AND r.ma = ?) AS my_react
      FROM kudos k WHERE ${where.join(' AND ')} ORDER BY k.at DESC, k.id DESC LIMIT ?`, ma, ...args, limit + 1);
    const more = list.length > limit;
    if (more) list.pop();
    for (const k of list) { k.reactions = { clap: k.clap, heart: k.heart, fire: k.fire }; k.my_react ||= ''; }
    const last = list[list.length - 1];
    return json({ ok: true, list, next_cursor: more ? JSON.stringify([last.at, last.id]) : null });
  }
  if (p.endsWith('/peers')) {
    const q = (query.get('q') || '').trim().slice(0, 100);
    return json({ ok: true, list: await rows(db, `SELECT * FROM (${staffSql} WHERE n.active = 1 AND n.ma <> ?) WHERE instr(lower(ma), lower(?)) > 0 OR instr(lower(ten), lower(?)) > 0 ORDER BY ten, ma LIMIT 50`, ma, q, q) });
  }
  if (!ma) fail('Cần tài khoản có mã nhân viên để sử dụng ví Xu.', 403);
  if (p.endsWith('/wallet')) return json({ ok: true, wallet: await ensureWallet(db, ma, cfg, now, ctx), config: settings, txs: await rows(db, 'SELECT * FROM coin_tx WHERE ma = ? ORDER BY at DESC, id DESC LIMIT 20', ma) });
  if (p.endsWith('/react')) {
    if (typeof body.kudos_id !== 'string' || !['', ...icons].includes(body.icon)) fail('Bài Kudos hoặc biểu tượng không hợp lệ.');
    if (!await stmt(db, 'SELECT id FROM kudos WHERE id = ? AND an = 0', body.kudos_id).first()) fail('Không tìm thấy bài Kudos.', 404);
    const commands = body.icon === '' ? [stmt(db, 'DELETE FROM kudos_react WHERE kudos_id = ? AND ma = ?', body.kudos_id, ma)] : [
      stmt(db, `INSERT INTO kudos_react (kudos_id, ma, icon, at) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM kudos WHERE id = ? AND an = 0)
        ON CONFLICT(kudos_id, ma) DO UPDATE SET icon = CASE WHEN kudos_react.icon = excluded.icon THEN '' ELSE excluded.icon END, at = excluded.at`, body.kudos_id, ma, body.icon, now, body.kudos_id),
      stmt(db, "DELETE FROM kudos_react WHERE kudos_id = ? AND ma = ? AND icon = ''", body.kudos_id, ma)
    ];
    const result = await db.batch([...commands, stmt(db, 'SELECT icon FROM kudos_react WHERE kudos_id = ? AND ma = ?', body.kudos_id, ma)]);
    return json({ ok: true, my_react: result[result.length - 1].results[0]?.icon || '' });
  }
  return send(ctx, me, ma, cfg, settings, body, now);
}

async function send(ctx, me, ma, cfg, settings, body, now) {
  const { db, json } = ctx, coins = body.coins, message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!Array.isArray(body.to_mas) || !body.to_mas.length || body.to_mas.length > 10 || body.to_mas.some(x => typeof x !== 'string' || !x.trim() || x.length > 100)) fail('Chọn từ 1 đến 10 nhân viên hợp lệ.');
  const mas = body.to_mas.map(upMa);
  if (mas.includes(ma)) fail('Không thể tự tặng mình.');
  if (new Set(mas).size !== mas.length) fail('Danh sách người nhận bị trùng.');
  if (!Number.isSafeInteger(coins) || coins < settings.min_per_send || coins > settings.max_per_send || !settings.values.some(v => v.id === body.value_tag) || [...message].length < 10 || [...message].length > 400) fail('Số Xu, giá trị cốt lõi hoặc lời cảm ơn không hợp lệ.');
  const recipients = await rows(db, `${staffSql} WHERE n.active = 1 AND n.ma IN (${mas.map(() => '?').join(',')})`, ...mas);
  if (recipients.length !== mas.length) fail('Người nhận không tồn tại hoặc đã ngừng hoạt động.');
  const wallet = await ensureWallet(db, ma, cfg, now, ctx), total = coins * mas.length;
  if (wallet.give_balance < total) fail('Số dư không đủ.', 409);
  const [start, end] = monthRange(ymVN(now));
  for (const to of mas) {
    const sum = await stmt(db, 'SELECT COALESCE(SUM(coins), 0) AS coins FROM kudos WHERE from_ma = ? AND to_ma = ? AND at >= ? AND at < ?', ma, to, start, end).first();
    if (sum.coins + coins > settings.max_pair_month) fail('Vượt giới hạn Xu tặng cùng một người trong tháng.');
  }
  const id = uid(ctx.randHex), debitId = uid(ctx.randHex);
  const guard = mas.map(() => '(SELECT COALESCE(SUM(coins), 0) FROM kudos WHERE from_ma = ? AND to_ma = ? AND at >= ? AND at < ?) + ? <= ?').join(' AND ');
  const guardArgs = mas.flatMap(to => [ma, to, start, end, coins, settings.max_pair_month]);
  const commands = [
    stmt(db, `UPDATE coin_wallet SET give_balance = give_balance - ?, total_given = total_given + ?, updated_at = ? WHERE ma = ? AND give_balance >= ? AND reset_ym = ? AND ${guard}
      AND (SELECT COUNT(*) FROM nv WHERE active = 1 AND ma IN (${mas.map(() => '?').join(',')})) = ?`, total, total, now, ma, total, ymVN(now), ...guardArgs, ...mas, mas.length),
    // NULL deliberately violates the ledger constraint when the guarded debit lost a race.
    stmt(db, `INSERT INTO coin_tx (id, ma, wallet, delta, balance_after, loai, ref_id, note, actor_ma, at)
      SELECT ?, ma, 'give', ?, CASE WHEN changes() = 1 THEN give_balance ELSE NULL END, 'kudos_send', ?, ?, ?, ? FROM coin_wallet WHERE ma = ?`, debitId, -total, id, message, ma, now, ma)
  ];
  const ids = [];
  for (const recipient of recipients) {
    const kudosId = ids.length === 0 ? id : uid(ctx.randHex);
    ids.push(kudosId);
    commands.push(stmt(db, 'INSERT INTO kudos (id, from_ma, from_ten, to_ma, to_ten, to_pb, coins, value_tag, message, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', kudosId, ma, me.ten || ma, recipient.ma, recipient.ten, recipient.pb, coins, body.value_tag, message, now));
    await adjustCoin(db, { ma: recipient.ma, wallet: 'spend', delta: coins, loai: 'kudos_recv', ref_id: kudosId, note: message, actor_ma: ma, now, cfg, randHex: ctx.randHex }, commands);
  }
  try { await db.batch(commands); }
  catch (error) {
    if (/NOT NULL constraint failed: coin_tx.balance_after/i.test(String(error.message) + ' ' + String(error.cause?.message))) fail('Số dư hoặc giới hạn tặng đã thay đổi. Vui lòng thử lại.', 409);
    throw error;
  }
  await push(ctx, cfg, mas, { t: 'Bạn nhận được Kudos!', b: `${me.ten || ma} tặng bạn ${coins} Xu: ${message}`, u: '/?tab=hub', tag: id });
  return json({ ok: true, ids, coins: total });
}

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s\uFEFF]*[=+\-@]/u.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

async function exportCsv(db, ym) {
  const [start, end] = monthRange(ym);
  const columns = ['record_type', 'id', 'at', 'from_ma', 'from_ten', 'to_ma', 'to_ten', 'to_pb', 'coins', 'value_tag', 'message', 'an', 'ma', 'wallet', 'delta', 'balance_after', 'loai', 'ref_id', 'note', 'actor_ma'];
  const result = await db.batch([
    stmt(db, 'SELECT * FROM kudos WHERE at >= ? AND at < ? ORDER BY at, id', start, end),
    stmt(db, 'SELECT * FROM coin_tx WHERE at >= ? AND at < ? ORDER BY at, id', start, end)
  ]);
  const data = [columns.map(csvCell).join(',')];
  for (let i = 0; i < result.length; i++) for (const row of result[i].results) {
    row.record_type = i === 0 ? 'kudos' : 'coin_tx';
    data.push(columns.map(k => csvCell(row[k])).join(','));
  }
  return new Response('\uFEFF' + data.join('\r\n') + '\r\n', { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="alpha-kudos-${ym}.csv"`, 'Cache-Control': 'no-store' } });
}
