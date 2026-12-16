export const SURVEY_MIGRATE_V16 = [
  "CREATE TABLE IF NOT EXISTS survey (id TEXT PRIMARY KEY, cty TEXT, tieu_de TEXT NOT NULL, mo_ta TEXT, an_danh INTEGER DEFAULT 1, den TEXT, cau_hoi TEXT NOT NULL, trang_thai TEXT DEFAULT 'mo', tu INTEGER, den_ngay INTEGER, nguoi TEXT, at INTEGER NOT NULL)",
  'CREATE TABLE IF NOT EXISTS survey_done (survey_id TEXT NOT NULL, ma TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (survey_id, ma))',
  'CREATE TABLE IF NOT EXISTS survey_resp (id INTEGER PRIMARY KEY AUTOINCREMENT, survey_id TEXT NOT NULL, ma TEXT, pb TEXT, cty TEXT, enps INTEGER, tra_loi TEXT NOT NULL, gop_y TEXT, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS survey_resp_sid ON survey_resp(survey_id)'
];

const stmt = (db, sql, ...args) => db.prepare(sql).bind(...args);
const rows = async (db, sql, ...args) => (await stmt(db, sql, ...args).all()).results;
const parse = v => { try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } };
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { surveyStatus: status }); };
const opened = (s, now) => s.trang_thai === 'mo' && (!s.tu || now >= s.tu) && (!s.den_ngay || now <= s.den_ngay);
const anonymous = s => Number(s.an_danh) === 1;

function audience(value) {
  const d = parse(value);
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  if (d.all === 1) return { all: 1 };
  for (const key of ['pb', 'cty']) if (Array.isArray(d[key]) && d[key].length && d[key].every(x => typeof x === 'string' && x.trim())) return { [key]: [...new Set(d[key])] };
  return null;
}
function belongs(s, me) {
  const d = audience(s.den);
  return (!s.cty || s.cty === me.cty) && !!d && (d.all === 1 || d.pb?.includes(me.pb) || d.cty?.includes(me.cty));
}

// Answers are positional. Questions are strings (text) or { cau_hoi, type, options?, min?, max?, required? }.
// Supported types: text, single, multi, rating. Choice answers use zero-based option indices.
function questions(value) {
  const list = parse(value);
  if (!Array.isArray(list) || list.length > 50) fail('Danh sách câu hỏi không hợp lệ.');
  for (const q of list) {
    if (typeof q === 'string') { if (!q.trim() || q.length > 500) fail('Câu hỏi không hợp lệ.'); continue; }
    if (!q || typeof q !== 'object' || typeof q.cau_hoi !== 'string' || !q.cau_hoi.trim() || q.cau_hoi.length > 500 || !['text', 'single', 'multi', 'rating'].includes(q.type)) fail('Câu hỏi không hợp lệ.');
    if (q.required !== undefined && typeof q.required !== 'boolean') fail('Cấu hình câu hỏi không hợp lệ.');
    if (['single', 'multi'].includes(q.type) && (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 20 || q.options.some(x => typeof x !== 'string' || !x.trim() || x.length > 200) || new Set(q.options).size !== q.options.length)) fail('Lựa chọn không hợp lệ.');
    if (q.type === 'rating' && (!Number.isInteger(q.min ?? 0) || !Number.isInteger(q.max ?? 10) || (q.min ?? 0) >= (q.max ?? 10) || (q.min ?? 0) < 0 || (q.max ?? 10) > 100)) fail('Thang điểm không hợp lệ.');
  }
  return list;
}
function answers(qs, values) {
  if (!Array.isArray(values) || values.length !== qs.length) fail('Câu trả lời không khớp danh sách câu hỏi.');
  return values.map((v, i) => {
    const q = qs[i], type = typeof q === 'string' ? 'text' : q.type;
    if (q.required === false && (v === null || v === '' || Array.isArray(v) && !v.length)) return null;
    let valid = false;
    if (type === 'text') valid = typeof v === 'string' && !!v.trim() && [...v].length <= 1500;
    if (type === 'rating') valid = Number.isInteger(v) && v >= (q.min ?? 0) && v <= (q.max ?? 10);
    const choice = n => Number.isInteger(n) && n >= 0 && n < q.options.length;
    if (type === 'single') valid = choice(v);
    if (type === 'multi') valid = Array.isArray(v) && v.length > 0 && v.every(choice) && new Set(v).size === v.length;
    if (!valid) fail(`Câu trả lời ${i + 1} không hợp lệ.`);
    return typeof v === 'string' ? v.trim() : v;
  });
}

function metrics(list) {
  const scored = list.filter(r => Number.isInteger(r.enps) && r.enps >= 0 && r.enps <= 10);
  const promoters = scored.filter(r => r.enps >= 9).length, passives = scored.filter(r => r.enps >= 7 && r.enps <= 8).length;
  const detractors = scored.length - promoters - passives;
  return { total_responses: list.length, enps_responses: scored.length, promoters, passives, detractors, enps_score: scored.length ? Math.round((promoters - detractors) * 100 / scored.length) : null };
}
function report(survey, list) {
  const qs = questions(survey.cau_hoi), anon = anonymous(survey);
  const question_stats = qs.map((q, i) => {
    const values = list.map(r => parse(r.tra_loi)?.[i]).filter(v => v !== null && v !== undefined), type = typeof q === 'string' ? 'text' : q.type;
    const stat = { index: i, cau_hoi: q, count: values.length };
    if (type === 'single' || type === 'multi') stat.options = q.options.map((label, index) => ({ label, count: values.filter(v => Array.isArray(v) ? v.includes(index) : v === index).length }));
    else if (type === 'rating') stat.average = values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
    else stat.answers = values;
    return stat;
  });
  const groups = new Map();
  for (const r of list) { const key = r.pb || 'Chưa có phòng ban'; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r); }
  const by_pb = [], small = [];
  for (const [pb, records] of groups) {
    if (anon && records.length < 3) small.push(...records);
    else by_pb.push({ pb, count: records.length, ...metrics(records) });
  }
  // A pooled group still smaller than three exposes only its count, never scores.
  if (small.length) by_pb.push({ pb: 'Khác (< 3 phản hồi)', count: small.length, ...(small.length >= 3 ? metrics(small) : {}) });
  const feedbacks = list.filter(r => r.gop_y).map(r => anon ? { gop_y: r.gop_y } : { ma: r.ma, pb: r.pb, cty: r.cty, gop_y: r.gop_y });
  return { ...metrics(list), question_stats, by_pb, feedbacks };
}

const routes = { '/api/hub/surveys': ['GET'], '/api/hub/surveys/submit': ['POST'], '/api/qt/hub/surveys': ['GET', 'POST'], '/api/qt/hub/surveys/report': ['GET'] };

export async function handleSurveyApi(ctx) {
  if (!routes[ctx.p]) return null;
  try { return await handle(ctx); }
  catch (error) {
    if (error.surveyStatus) return ctx.json({ ok: false, loi: error.message }, error.surveyStatus);
    throw error;
  }
}

async function handle(ctx) {
  const { p, req, db, json } = ctx, body = ctx.body || {}, now = ctx.now ?? Date.now(), admin = p.startsWith('/api/qt/');
  const user = admin ? await ctx.qtUser(db, req) : await ctx.sess('nv') || await ctx.qtUser(db, req);
  if (!user) fail('Chưa đăng nhập.', 401);
  if (!routes[p].includes(req.method)) return json({ ok: false, loi: 'Phương thức không được hỗ trợ.' }, 405, { Allow: routes[p].join(', ') });
  const me = user.nv || user, ma = (ctx.upMa || (v => String(v || '').trim().toUpperCase()))(me.ma);
  if (admin) {
    if (p.endsWith('/report')) {
      const s = await stmt(db, 'SELECT * FROM survey WHERE id = ?', ctx.url.searchParams.get('id') || '').first();
      if (!s) fail('Không tìm thấy khảo sát.', 404);
      const columns = anonymous(s) ? 'pb, cty, enps, tra_loi, gop_y' : 'ma, pb, cty, enps, tra_loi, gop_y';
      return json({ ok: true, id: s.id, ...report(s, await rows(db, `SELECT ${columns} FROM survey_resp WHERE survey_id = ?`, s.id)) });
    }
    if (req.method === 'GET') return json({ ok: true, list: (await rows(db, 'SELECT s.*, (SELECT COUNT(*) FROM survey_done d WHERE d.survey_id = s.id) AS done_count FROM survey s ORDER BY s.at DESC, s.id')).map(s => ({ ...s, den: parse(s.den), cau_hoi: parse(s.cau_hoi) })) });
    if (body.id !== undefined) {
      if (typeof body.id !== 'string' || !['mo', 'dong'].includes(body.trang_thai)) fail('Mã hoặc trạng thái khảo sát không hợp lệ.');
      const result = await stmt(db, 'UPDATE survey SET trang_thai = ? WHERE id = ?', body.trang_thai, body.id).run();
      if (!result.meta.changes) fail('Không tìm thấy khảo sát.', 404);
      return json({ ok: true, id: body.id });
    }
    const title = typeof body.tieu_de === 'string' ? body.tieu_de.trim() : '', den = audience(body.den ?? { all: 1 }), qs = questions(body.cau_hoi);
    if (!title || title.length > 200 || !den || (body.mo_ta !== undefined && (typeof body.mo_ta !== 'string' || body.mo_ta.length > 6000)) || (body.cty !== undefined && (typeof body.cty !== 'string' || body.cty.length > 160))) fail('Thông tin khảo sát không hợp lệ.');
    const tu = body.tu ?? null, end = body.den_ngay ?? null, state = body.trang_thai ?? 'mo', anon = body.an_danh ?? 1;
    if (![0, 1, false, true].includes(anon) || !['mo', 'dong'].includes(state) || [tu, end].some(t => t !== null && (!Number.isSafeInteger(t) || t < 0)) || (tu !== null && end !== null && tu > end)) fail('Thời hạn hoặc chế độ khảo sát không hợp lệ.');
    const id = 'sv_' + crypto.randomUUID();
    await stmt(db, 'INSERT INTO survey (id, cty, tieu_de, mo_ta, an_danh, den, cau_hoi, trang_thai, tu, den_ngay, nguoi, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, body.cty || '', title, body.mo_ta || '', Number(anon), JSON.stringify(den), JSON.stringify(qs), state, tu, end, me.ten || '', now).run();
    return json({ ok: true, id });
  }
  const stored = ma ? await stmt(db, 'SELECT n.pb, n.cty, h.du_lieu FROM nv n LEFT JOIN ho_so h ON h.ma = n.ma WHERE n.ma = ? AND n.active = 1', ma).first() : null;
  const hs = parse(stored?.du_lieu) || {}, member = { pb: hs.pb || stored?.pb || me.pb || '', cty: hs.cty || stored?.cty || me.cty || '' };
  if (req.method === 'GET') {
    const list = await rows(db, "SELECT s.*, EXISTS(SELECT 1 FROM survey_done d WHERE d.survey_id = s.id AND d.ma = ?) AS da_lam FROM survey s WHERE s.trang_thai = 'mo' AND (s.tu IS NULL OR s.tu = 0 OR s.tu <= ?) AND (s.den_ngay IS NULL OR s.den_ngay = 0 OR s.den_ngay >= ?) ORDER BY s.at DESC, s.id", ma, now, now);
    return json({ ok: true, list: list.filter(s => belongs(s, member)).map(s => ({ ...s, da_lam: !!s.da_lam, den: parse(s.den), cau_hoi: parse(s.cau_hoi) })) });
  }
  if (!ma) fail('Cần tài khoản có mã nhân sự để trả lời khảo sát.', 403);
  if (typeof body.survey_id !== 'string') fail('Mã khảo sát không hợp lệ.');
  const s = await stmt(db, 'SELECT * FROM survey WHERE id = ?', body.survey_id).first();
  if (!s) fail('Không tìm thấy khảo sát.', 404);
  if (!opened(s, now)) fail('Khảo sát đã đóng hoặc ngoài thời hạn.', 403);
  if (!belongs(s, member)) fail('Bạn không thuộc đối tượng khảo sát.', 403);
  const enps = body.enps ?? null;
  if (enps !== null && (!Number.isInteger(enps) || enps < 0 || enps > 10)) fail('Điểm eNPS phải là số nguyên từ 0 đến 10.');
  if (body.gop_y !== undefined && (typeof body.gop_y !== 'string' || [...body.gop_y].length > 1500)) fail('Góp ý tối đa 1500 ký tự.');
  const values = answers(questions(s.cau_hoi), body.tra_loi);
  try {
    // D1 batch is transactional: a duplicate receipt or response failure rolls back both writes.
    await db.batch([
      stmt(db, 'INSERT INTO survey_done (survey_id, ma, at) VALUES (?, ?, ?)', s.id, ma, now),
      stmt(db, 'INSERT INTO survey_resp (survey_id, ma, pb, cty, enps, tra_loi, gop_y, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', s.id, anonymous(s) ? null : ma, member.pb, member.cty, enps, JSON.stringify(values), (body.gop_y || '').trim(), now)
    ]);
  } catch (error) {
    if (/UNIQUE constraint failed:\s*survey_done\.survey_id,\s*survey_done\.ma/i.test(String(error.message) + ' ' + String(error.cause?.message))) fail('Bạn đã hoàn thành khảo sát này rồi.', 409);
    throw error;
  }
  return json({ ok: true });
}
