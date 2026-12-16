export const MILESTONES_MIGRATE_V15 = [
  'CREATE TABLE IF NOT EXISTS milestone_card (id TEXT PRIMARY KEY, loai TEXT NOT NULL, ma TEXT NOT NULL, ten TEXT NOT NULL, pb TEXT, ngay TEXT NOT NULL, nam INTEGER DEFAULT 0, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS ms_card_ngay ON milestone_card(ngay DESC)',
  "CREATE TABLE IF NOT EXISTS milestone_wish (id INTEGER PRIMARY KEY AUTOINCREMENT, card_id TEXT NOT NULL, from_ma TEXT NOT NULL, from_ten TEXT NOT NULL, nd TEXT NOT NULL, icon TEXT DEFAULT '🎉', at INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS ms_wish_card ON milestone_wish(card_id, at)'
];

const DAY = 86400000;
const isoVN = t => new Date(t + 7 * 3600000).toISOString().slice(0, 10);
const upMa = v => String(v || '').trim().toUpperCase();
const parse = v => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } };
const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const defaults = { sinh_nhat: true, ky_niem: true, nhan_su_moi: true, gio: 8, phut: 30, an_sn: [] };
const icons = ['🎉', '🎂', '💐', '👏', '❤️', '🌟'];
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { milestoneStatus: status }); };

function config(raw, normalize = upMa) {
  const value = parse(raw) || {}, out = { ...defaults, an_sn: [] };
  for (const key of ['sinh_nhat', 'ky_niem', 'nhan_su_moi']) if (typeof value[key] === 'boolean') out[key] = value[key];
  for (const [key, max] of [['gio', 23], ['phut', 59]]) if (Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= max) out[key] = value[key];
  if (Array.isArray(value.an_sn)) out.an_sn = [...new Set(value.an_sn.filter(x => typeof x === 'string').map(normalize).filter(Boolean))];
  return out;
}

function date(value) {
  if (typeof value !== 'string') return '';
  const s = value.trim(), parts = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  const result = parts ? `${parts[3]}-${parts[2]}-${parts[1]}` : s;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result)) return '';
  const time = Date.parse(result + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === result ? result : '';
}

// Helpers use the worker signatures: getCfg(db), setCfg(db, object), pushTo(db, cfg, origin, mas, message).
export async function milestoneCron(env, helpers) {
  const db = env.DB;
  if (helpers.ensureSchema) await helpers.ensureSchema(db);
  return scan(db, await helpers.getCfg(db), helpers, false);
}

async function scan(db, cfg, helpers, force) {
  const now = helpers.now ?? Date.now(), iso = helpers.isoVN || isoVN, normalize = helpers.upMa || upMa;
  const today = iso(now), settings = config(cfg.ms_cfg, normalize), local = new Date(now + 7 * 3600000);
  if (!force && cfg.ms_last_run === today) return { created: 0, skipped: 'already_run' };
  if (!force && local.getUTCHours() * 60 + local.getUTCMinutes() < settings.gio * 60 + settings.phut) return { created: 0, skipped: 'before_time' };
  const staff = (await db.prepare('SELECT n.ma, n.ten, n.pb, h.du_lieu FROM nv n LEFT JOIN ho_so h ON h.ma = n.ma WHERE n.active = 1').all()).results;
  const hidden = new Set(settings.an_sn), cards = [], cutoff = iso(now - 2 * DAY);
  for (const nv of staff) {
    const hs = parse(nv.du_lieu) || {}, ma = normalize(nv.ma), vao = date(hs.vao);
    const add = (id, loai, nam = 0) => cards.push(stmt(db, 'INSERT INTO milestone_card (id, loai, ma, ten, pb, ngay, nam, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING', id, loai, ma, hs.ten || nv.ten, hs.pb || nv.pb || '', today, nam, now));
    const birthPair = Array.isArray(hs.info) ? hs.info.find(x => Array.isArray(x) && /ngày sinh/i.test(x[0])) : null;
    const birth = date(birthPair?.[1]);
    if (settings.sinh_nhat && !hidden.has(ma) && birth && birth.slice(5) === today.slice(5)) add(`ms_sn_${today}_${ma}`, 'sinh_nhat');
    const years = Number(today.slice(0, 4)) - Number(vao.slice(0, 4));
    if (settings.ky_niem && vao && vao.slice(5) === today.slice(5) && years >= 1) add(`ms_kn_${today}_${ma}`, 'ky_niem', years);
    if (settings.nhan_su_moi && vao && vao >= cutoff && vao <= today) add(`ms_new_${vao}_${ma}`, 'nhan_su_moi');
  }
  let created = 0;
  for (let i = 0; i < cards.length; i += 80) {
    const results = await db.batch(cards.slice(i, i + 80));
    created += results.reduce((sum, r) => sum + (r.meta?.changes || 0), 0);
  }
  await helpers.setCfg(db, { ms_last_run: today });
  if (created && helpers.pushTo) await helpers.pushTo(db, cfg, cfg.origin || '', [...new Set(staff.map(n => normalize(n.ma)))], {
    t: 'Cột mốc Alpha Books', b: `Hôm nay có ${created} cột mốc mới. Cùng gửi lời chúc đến đồng nghiệp!`, u: '/?tab=hub', tag: `milestones_${today}`
  });
  return { created, today };
}

const routes = {
  '/api/hub/milestones': ['GET'], '/api/hub/milestones/wish': ['POST'],
  '/api/qt/hub/milestones/config': ['GET', 'POST'], '/api/qt/hub/milestones/run-now': ['POST'],
  '/api/qt/hub/milestones/overview': ['GET']
};

async function overview(db, cfg, ctx) {
  const now = ctx.now ?? Date.now(), iso = ctx.isoVN || isoVN, normalize = ctx.upMa || upMa;
  const today = iso(now), ymNow = today.slice(0, 7);
  const query = (ctx.url || new URL(ctx.req.url)).searchParams;
  const range = ['day', 'week', 'month'].includes(query.get('range')) ? query.get('range') : 'month';
  const pbFilter = (query.get('pb') || '').trim(), loaiFilter = (query.get('loai') || '').trim();
  const settings = config(cfg.ms_cfg, normalize), hidden = new Set(settings.an_sn);
  const targetDays = new Set();
  if (range === 'day') targetDays.add(today);
  else if (range === 'week') { for (let i = 0; i < 7; i++) targetDays.add(iso(now + i * DAY)); }
  else {
    const ym = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.get('ym') || '') ? query.get('ym') : ymNow;
    const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5));
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (let d = 1; d <= lastDay; d++) targetDays.add(`${ym}-${String(d).padStart(2, '0')}`);
  }
  const mmddToDate = new Map();
  for (const d of targetDays) mmddToDate.set(d.slice(5), d);
  const [staffRes, wishesRes] = await Promise.all([
    db.prepare('SELECT n.ma, n.ten, n.pb, h.du_lieu FROM nv n LEFT JOIN ho_so h ON h.ma = n.ma WHERE n.active = 1').all(),
    db.prepare('SELECT card_id, COUNT(*) AS cnt FROM milestone_wish GROUP BY card_id').all()
  ]);
  const wishCount = new Map(wishesRes.results.map(r => [r.card_id, r.cnt]));
  const depts = new Set(), items = [];
  for (const row of staffRes.results) {
    const ma = normalize(row.ma), hs = parse(row.du_lieu) || {};
    const ten = (typeof hs.ten === 'string' && hs.ten.trim()) || row.ten || ma;
    const pb = (typeof hs.pb === 'string' && hs.pb.trim()) || row.pb || '';
    if (pb) depts.add(pb);
    const info = Array.isArray(hs.info) ? hs.info : [];
    const dobPair = info.find(x => Array.isArray(x) && /ngày sinh/i.test(String(x[0] || '')));
    const dob = dobPair ? date(String(dobPair[1] || '')) : '';
    const vao = date(typeof hs.vao === 'string' ? hs.vao : '');
    if (dob && !hidden.has(ma) && mmddToDate.has(dob.slice(5))) {
      const ngay = mmddToDate.get(dob.slice(5)), cardId = `ms_sn_${ngay}_${ma}`;
      items.push({ id: cardId, loai: 'sinh_nhat', ma, ten, pb, ngay, nam: 0, detail: `Sinh nhật (${dob.slice(8, 10)}/${dob.slice(5, 7)})`, wishes: wishCount.get(cardId) || 0 });
    }
    if (vao && mmddToDate.has(vao.slice(5))) {
      const ngay = mmddToDate.get(vao.slice(5)), yrs = Number(ngay.slice(0, 4)) - Number(vao.slice(0, 4));
      if (yrs >= 1) {
        const cardId = `ms_kn_${ngay}_${ma}`;
        items.push({ id: cardId, loai: 'ky_niem', ma, ten, pb, ngay, nam: yrs, detail: `Tròn ${yrs} năm gắn bó`, wishes: wishCount.get(cardId) || 0 });
      }
    }
    if (vao && targetDays.has(vao)) {
      const cardId = `ms_new_${vao}_${ma}`;
      items.push({ id: cardId, loai: 'nhan_su_moi', ma, ten, pb, ngay: vao, nam: 0, detail: 'Nhân sự mới gia nhập', wishes: wishCount.get(cardId) || 0 });
    }
  }
  const filtered = items
    .filter(x => (!pbFilter || x.pb === pbFilter) && (!loaiFilter || x.loai === loaiFilter))
    .sort((a, b) => a.ngay.localeCompare(b.ngay) || a.pb.localeCompare(b.pb, 'vi') || a.ten.localeCompare(b.ten, 'vi'));
  const summary = { total: filtered.length, sinh_nhat: 0, ky_niem: 0, nhan_su_moi: 0 };
  for (const x of filtered) summary[x.loai]++;
  return { ok: true, today, range, summary, departments: [...depts].sort((a, b) => a.localeCompare(b, 'vi')), list: filtered };
}

export async function handleMilestonesApi(ctx) {
  if (!routes[ctx.p]) return null;
  try {
    const { p, req, db, json } = ctx, body = ctx.body || {}, now = ctx.now ?? Date.now();
    const user = p.startsWith('/api/qt/') ? await ctx.qtUser(db, req) : await ctx.sess('nv') || await ctx.qtUser(db, req);
    if (!user) fail('Chưa đăng nhập.', 401);
    if (!routes[p].includes(req.method)) return json({ ok: false, loi: 'Phương thức không được hỗ trợ.' }, 405, { Allow: routes[p].join(', ') });
    const me = user.nv || user, normalize = ctx.upMa || upMa;
    if (p.endsWith('/config')) {
      if (req.method === 'GET') return json({ ok: true, config: config(ctx.cfg.ms_cfg, normalize) });
      for (const key of ['sinh_nhat', 'ky_niem', 'nhan_su_moi']) if (typeof body[key] !== 'boolean') fail('Cấu hình bật/tắt không hợp lệ.');
      if (!Number.isInteger(body.gio) || body.gio < 0 || body.gio > 23 || !Number.isInteger(body.phut) || body.phut < 0 || body.phut > 59 || !Array.isArray(body.an_sn) || body.an_sn.some(x => typeof x !== 'string')) fail('Giờ chạy hoặc danh sách ẩn không hợp lệ.');
      const value = config(body, normalize);
      await ctx.setCfg(db, { ms_cfg: JSON.stringify(value) });
      return json({ ok: true, config: value });
    }
    if (p.endsWith('/overview')) return json(await overview(db, ctx.cfg, ctx));
    if (p.endsWith('/run-now')) return json({ ok: true, ...await scan(db, ctx.cfg, ctx, true) });
    if (p.endsWith('/wish')) {
      const nd = typeof body.nd === 'string' ? body.nd.trim() : '', icon = body.icon ?? '🎉';
      if (!nd || [...nd].length > 300 || !icons.includes(icon) || typeof body.card_id !== 'string') fail('Lời chúc hoặc biểu tượng không hợp lệ.');
      if (!await stmt(db, 'SELECT id FROM milestone_card WHERE id = ?', body.card_id).first()) fail('Không tìm thấy cột mốc.', 404);
      const wish = { card_id: body.card_id, from_ma: normalize(me.ma), from_ten: me.ten || '', nd, icon, at: now };
      const result = await stmt(db, 'INSERT INTO milestone_wish (card_id, from_ma, from_ten, nd, icon, at) VALUES (?, ?, ?, ?, ?, ?)', wish.card_id, wish.from_ma, wish.from_ten, nd, icon, now).run();
      return json({ ok: true, wish: { id: result.meta.last_row_id, ...wish } });
    }
    const iso = ctx.isoVN || isoVN, today = iso(now);
    const list = (await stmt(db, 'SELECT * FROM milestone_card WHERE ngay >= ? AND ngay <= ? ORDER BY ngay DESC, at DESC, id', iso(now - 2 * DAY), today).all()).results;
    for (const card of list) {
      card.wishes = (await stmt(db, 'SELECT * FROM milestone_wish WHERE card_id = ? ORDER BY at DESC, id DESC LIMIT 50', card.id).all()).results;
      card.my_wished = !!await stmt(db, 'SELECT 1 AS found FROM milestone_wish WHERE card_id = ? AND from_ma = ? LIMIT 1', card.id, normalize(me.ma)).first();
    }
    return json({ ok: true, today, list });
  } catch (error) {
    if (error.milestoneStatus) return ctx.json({ ok: false, loi: error.message }, error.milestoneStatus);
    throw error;
  }
}
