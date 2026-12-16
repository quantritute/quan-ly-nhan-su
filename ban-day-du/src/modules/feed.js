import { hasR2, putMedia, getMediaResponse } from './r2-media.js';

export const FEED_MIGRATE_V14 = [
  'ALTER TABLE tb ADD COLUMN r2_key TEXT',
  'CREATE TABLE IF NOT EXISTS tb_react (tb_id TEXT NOT NULL, ma TEXT NOT NULL, loai TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (tb_id, ma))',
  'CREATE TABLE IF NOT EXISTS tb_cmt (id INTEGER PRIMARY KEY AUTOINCREMENT, tb_id TEXT NOT NULL, ma TEXT NOT NULL, ten TEXT NOT NULL, nd TEXT NOT NULL, an INTEGER DEFAULT 0, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS tb_cmt_tb ON tb_cmt(tb_id, at)',
  'CREATE TABLE IF NOT EXISTS tb_poll (id TEXT PRIMARY KEY, tb_id TEXT NOT NULL, cau_hoi TEXT NOT NULL, options TEXT NOT NULL, multi INTEGER DEFAULT 0, han INTEGER, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS tb_poll_tb ON tb_poll(tb_id)',
  'CREATE TABLE IF NOT EXISTS tb_vote (poll_id TEXT NOT NULL, ma TEXT NOT NULL, chon TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (poll_id, ma))'
];

const kinds = ['like', 'clap', 'fire', 'bulb'];
const fold = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
const array = v => { try { const a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch { return []; } };
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { feedStatus: status }); };
const rows = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
const first = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
const statement = (db, sql, ...args) => db.prepare(sql).bind(...args);
const countComments = async (db, id) => (await first(db, 'SELECT COUNT(*) AS n FROM tb_cmt WHERE tb_id = ? AND an = 0', id)).n;

function pollInput(body) {
  const cau_hoi = String(body.cau_hoi || '').trim();
  const options = Array.isArray(body.options) ? body.options.map(x => typeof x === 'string' ? x.trim() : '') : [];
  const han = body.han == null || body.han === '' ? null : Number(body.han);
  if (!cau_hoi || cau_hoi.length > 500 || options.length < 2 || options.length > 6 || options.some(x => !x || x.length > 200) || new Set(options).size !== options.length || (han !== null && (!Number.isSafeInteger(han) || han <= 0))) fail('Câu hỏi, lựa chọn hoặc hạn bình chọn không hợp lệ.');
  return { cau_hoi, options: JSON.stringify(options), multi: body.multi ? 1 : 0, han };
}

async function pollView(db, p, ma, now) {
  const options = array(p.options).map((label, i) => ({ i, label, count: 0, pct: 0 }));
  const votes = await rows(db, 'SELECT chon, COUNT(*) AS n, MAX(ma = ?) AS mine FROM tb_vote WHERE poll_id = ? GROUP BY chon', ma, p.id);
  let total_votes = 0, my_vote = [];
  for (const vote of votes) {
    const chon = array(vote.chon);
    total_votes += vote.n;
    if (vote.mine) my_vote = chon;
    for (const i of new Set(chon)) if (Number.isInteger(i) && options[i]) options[i].count += vote.n;
  }
  for (const option of options) option.pct = total_votes ? Math.round(option.count * 100 / total_votes) : 0;
  return { id: p.id, tb_id: p.tb_id, cau_hoi: p.cau_hoi, multi: !!p.multi, han: p.han || null, closed: Boolean(p.han && now > p.han), total_votes, my_vote, options };
}

async function reactions(db, id, ma) {
  const result = { reactions: { like: 0, clap: 0, fire: 0, bulb: 0 }, my_react: '' };
  for (const r of await rows(db, 'SELECT loai, COUNT(*) AS n, MAX(ma = ?) AS mine FROM tb_react WHERE tb_id = ? GROUP BY loai', ma, id)) {
    if (kinds.includes(r.loai)) { result.reactions[r.loai] = r.n; if (r.mine) result.my_react = r.loai; }
  }
  return result;
}

// Return metadata only; image bytes and recipient lists stay on the server.
const columns = 't.id, t.cty, t.tieu_de, t.noi_dung, t.popup, t.loai, t.nguoi, t.n, t.at, t.den, t.r2_key, t.anh IS NOT NULL AS co_anh';
async function decorate(ctx, list, me, stats = false) {
  const { db, now } = ctx;
  const output = [];
  // Bounded batches remain below D1's bound-parameter limit.
  for (let offset = 0; offset < list.length; offset += 80) {
    const batch = list.slice(offset, offset + 80), ids = batch.map(r => r.id), marks = ids.map(() => '?').join(',');
    const [react, comments, polls, docs] = await Promise.all([
      rows(db, `SELECT tb_id, loai, COUNT(*) AS n, MAX(ma = ?) AS mine FROM tb_react WHERE tb_id IN (${marks}) GROUP BY tb_id, loai`, me.ma, ...ids),
      rows(db, `SELECT tb_id, SUM(an = 0) AS visible, SUM(an = 1) AS hidden FROM tb_cmt WHERE tb_id IN (${marks}) GROUP BY tb_id`, ...ids),
      rows(db, `SELECT * FROM tb_poll WHERE tb_id IN (${marks}) ORDER BY at DESC, id DESC`, ...ids),
      rows(db, `SELECT id, MAX(CASE WHEN ma = ? THEN doc_at END) AS doc_at, COUNT(doc_at) AS n FROM tb_doc WHERE id IN (${marks}) GROUP BY id`, me.ma, ...ids)
    ]);
    for (const row of batch) {
      const { den, r2_key, ...item } = row;
      item.co_anh = Boolean(r2_key || row.co_anh);
      item.anh_url = item.co_anh ? '/api/hub/feed/image?id=' + encodeURIComponent(row.id) : '';
      const doc = docs.find(x => x.id === row.id), cmt = comments.find(x => x.tb_id === row.id);
      item.doc_at = doc?.doc_at || null;
      item.reactions = { like: 0, clap: 0, fire: 0, bulb: 0 }; item.my_react = '';
      for (const r of react.filter(x => x.tb_id === row.id)) if (kinds.includes(r.loai)) { item.reactions[r.loai] = r.n; if (r.mine) item.my_react = r.loai; }
      item.cmt_count = cmt?.visible || 0;
      const p = polls.find(x => x.tb_id === row.id);
      item.poll = p ? await pollView(db, p, me.ma, now) : null;
      if (stats) Object.assign(item, { doc_count: doc?.n || 0, react_count: Object.values(item.reactions).reduce((a, b) => a + b, 0), cmt_hidden: cmt?.hidden || 0 });
      output.push(item);
    }
  }
  return output;
}

const routes = {
  '/api/hub/feed': ['GET'],
  '/api/hub/feed/image': ['GET'],
  '/api/hub/feed/react': ['POST'],
  '/api/hub/feed/comments': ['GET', 'POST', 'DELETE'],
  '/api/hub/feed/comments/delete': ['POST'],
  '/api/hub/feed/vote': ['POST'],
  '/api/qt/hub/feed/post': ['POST'],
  '/api/qt/hub/feed/poll': ['POST'],
  '/api/qt/hub/feed/comment-hide': ['POST'],
  '/api/qt/hub/feed/stats': ['GET']
};

export async function handleFeedApi(ctx) {
  if (!routes[ctx.p]) return null;
  try { return await feed(ctx); }
  catch (error) {
    if (error.feedStatus) return ctx.json({ ok: false, loi: error.message }, error.feedStatus);
    throw error;
  }
}

async function feed(ctx) {
  const { p, req, db, env, url, cfg, now, sess, qtUser, hsLite, tbHop, demo, json } = ctx;
  const body = ctx.body && typeof ctx.body === 'object' ? ctx.body : {};
  const admin = p.startsWith('/api/qt/');
  const nv = admin ? null : await sess('nv');
  const qt = nv ? null : await qtUser(db, req);
  if (!nv && !qt) fail('Chưa đăng nhập.', 401);
  const me = { ma: nv ? nv.nv.ma : qt.ma, ten: nv ? nv.nv.ten : qt.ten, is_qt: !!qt };
  if (!routes[p].includes(req.method)) return json({ ok: false, loi: 'Phương thức không được hỗ trợ.' }, 405, { Allow: routes[p].join(', ') });
  let H;
  if (!me.is_qt) {
    const by = await hsLite(db, demo), fallback = { cty: nv.nv.cty || cfg.ten_cty || '', pb: nv.nv.pb || '' };
    H = { ...(by[me.ma] || fallback) }; if (!H.cty) H.cty = fallback.cty;
  }
  const canSee = row => me.is_qt || tbHop(row, me.ma, H);
  const post = async id => {
    const row = await first(db, 'SELECT * FROM tb WHERE id = ?', String(id || ''));
    if (!row) fail('Không tìm thấy bài viết.', 404);
    if (!canSee(row)) fail('Không có quyền xem bài viết.', 403);
    return row;
  };
  if (p === '/api/hub/feed' || p.endsWith('/stats')) {
    const stats = p.endsWith('/stats'), words = fold(url.searchParams.get('q')).trim().split(/\s+/).filter(Boolean);
    const loai = url.searchParams.get('loai');
    const limit = stats ? 50 : Math.max(1, Math.min(100, parseInt(url.searchParams.get('limit'), 10) || 30));
    // Apply access and query filters before the final limit, without loading image blobs.
    const candidates = [];
    let cursor = null;
    while (candidates.length < limit) {
      const args = cursor ? [cursor.at, cursor.at, cursor.id] : [];
      const page = await rows(db, `SELECT ${columns} FROM tb t WHERE (t.loai IS NULL OR t.loai != 'bc') ${cursor ? 'AND (t.at < ? OR (t.at = ? AND t.id < ?))' : ''} ORDER BY t.at DESC, t.id DESC LIMIT 200`, ...args);
      if (!page.length) break;
      const visible = page.filter(r => canSee(r) && (stats || words.every(w => fold(r.tieu_de + ' ' + r.noi_dung + ' ' + (r.nguoi || '')).includes(w))));
      for (const item of await decorate(ctx, visible, me, stats)) {
        if (!stats && ((loai === 'poll' && !item.poll) || (loai === 'unread' && item.doc_at))) continue;
        candidates.push(item); if (candidates.length === limit) break;
      }
      if (page.length < 200) break;
      cursor = page[page.length - 1];
    }
    return json({ ok: true, me, list: candidates });
  }
  if (p.endsWith('/image')) {
    const row = await post(url.searchParams.get('id'));
    if (row.r2_key && hasR2(env)) { const response = await getMediaResponse(env, row.r2_key); if (response) return response; }
    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-zA-Z0-9+/=\s]+)$/.exec(row.anh || '');
    if (match) {
      try { return new Response(ctx.b64ToBytes(match[2].replace(/\s/g, '')), { headers: { 'content-type': match[1], 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" } }); }
      catch { /* Invalid stored image is treated as missing. */ }
    }
    fail('Không có ảnh.', 404);
  }
  if (p.endsWith('/react')) {
    if (!kinds.includes(body.loai)) fail('Cảm xúc không hợp lệ.');
    const row = await post(body.tb_id);
    // One transaction makes repeated same-reaction requests toggle atomically.
    await db.batch([
      statement(db, "INSERT INTO tb_react (tb_id, ma, loai, at) VALUES (?, ?, ?, ?) ON CONFLICT(tb_id, ma) DO UPDATE SET loai = CASE WHEN tb_react.loai = excluded.loai THEN '' ELSE excluded.loai END, at = excluded.at", row.id, me.ma, body.loai, now),
      statement(db, "DELETE FROM tb_react WHERE tb_id = ? AND ma = ? AND loai = ''", row.id, me.ma)
    ]);
    return json({ ok: true, tb_id: row.id, ...await reactions(db, row.id, me.ma) });
  }
  if (p.endsWith('/comments/delete') || (p.endsWith('/comments') && req.method === 'DELETE')) {
    const id = Number(req.method === 'DELETE' ? url.searchParams.get('id') : body.id);
    if (!Number.isSafeInteger(id) || id <= 0) fail('Mã bình luận không hợp lệ.');
    const comment = await first(db, 'SELECT * FROM tb_cmt WHERE id = ?', id);
    if (!comment) fail('Không tìm thấy bình luận.', 404);
    await post(comment.tb_id);
    if (!me.is_qt && comment.ma !== me.ma) fail('Không có quyền xóa bình luận.', 403);
    await statement(db, 'DELETE FROM tb_cmt WHERE id = ?', id).run();
    return json({ ok: true, id, cmt_count: await countComments(db, comment.tb_id) });
  }
  if (p.endsWith('/comments')) {
    const row = await post(req.method === 'GET' ? url.searchParams.get('tb_id') : body.tb_id);
    if (req.method === 'GET') {
      const list = await rows(db, `SELECT id, tb_id, ma, ten, nd, an, at FROM tb_cmt WHERE tb_id = ? ${me.is_qt ? '' : 'AND an = 0'} ORDER BY at, id`, row.id);
      return json({ ok: true, list: list.map(c => ({ ...c, mine: c.ma === me.ma })) });
    }
    const nd = String(body.nd || '').trim();
    if (!nd || nd.length > 1000) fail('Bình luận phải có từ 1 đến 1000 ký tự.');
    const result = await statement(db, 'INSERT INTO tb_cmt (tb_id, ma, ten, nd, an, at) VALUES (?, ?, ?, ?, 0, ?)', row.id, me.ma, me.ten, nd, now).run();
    return json({ ok: true, comment: { id: result.meta.last_row_id, tb_id: row.id, ma: me.ma, ten: me.ten, nd, an: 0, at: now, mine: true }, cmt_count: await countComments(db, row.id) });
  }
  if (p.endsWith('/vote')) {
    const poll = await first(db, 'SELECT * FROM tb_poll WHERE id = ?', String(body.poll_id || ''));
    if (!poll) fail('Không tìm thấy bình chọn.', 404);
    await post(poll.tb_id);
    if (poll.han && now > poll.han) fail('Bình chọn đã hết hạn.');
    const options = array(poll.options), chon = body.chon;
    if (!Array.isArray(chon) || !chon.length || chon.length > options.length || chon.some(i => !Number.isInteger(i) || i < 0 || i >= options.length) || new Set(chon).size !== chon.length || (!poll.multi && chon.length !== 1)) fail('Lựa chọn không hợp lệ.');
    // Guard against poll edits/deletion between validation and the write.
    const result = await statement(db, 'INSERT INTO tb_vote (poll_id, ma, chon, at) SELECT id, ?, ?, ? FROM tb_poll WHERE id = ? AND options = ? AND multi = ? AND (han IS NULL OR han >= ?) ON CONFLICT(poll_id, ma) DO UPDATE SET chon = excluded.chon, at = excluded.at', me.ma, JSON.stringify([...chon].sort((a, b) => a - b)), now, poll.id, poll.options, poll.multi, now).run();
    if (!result.meta.changes) fail('Bình chọn đã thay đổi. Vui lòng tải lại.', 409);
    const updated = await first(db, 'SELECT * FROM tb_poll WHERE id = ?', poll.id);
    if (!updated) fail('Không tìm thấy bình chọn.', 404);
    return json({ ok: true, poll: await pollView(db, updated, me.ma, now) });
  }
  if (p.endsWith('/comment-hide')) {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id <= 0) fail('Mã bình luận không hợp lệ.');
    const comment = await first(db, 'SELECT tb_id FROM tb_cmt WHERE id = ?', id);
    if (!comment) fail('Không tìm thấy bình luận.', 404);
    await statement(db, 'UPDATE tb_cmt SET an = ? WHERE id = ?', body.an ? 1 : 0, id).run();
    return json({ ok: true, id, an: body.an ? 1 : 0, cmt_count: await countComments(db, comment.tb_id) });
  }
  if (p.endsWith('/poll')) {
    const row = await post(body.tb_id);
    if (body.xoa === true) {
      await db.batch([
        statement(db, 'DELETE FROM tb_vote WHERE poll_id IN (SELECT id FROM tb_poll WHERE tb_id = ?)', row.id),
        statement(db, 'DELETE FROM tb_poll WHERE tb_id = ?', row.id)
      ]);
      return json({ ok: true, tb_id: row.id, poll: null });
    }
    const input = pollInput(body), old = await first(db, 'SELECT * FROM tb_poll WHERE tb_id = ? ORDER BY at DESC, id DESC LIMIT 1', row.id);
    const id = old?.id || 'poll' + ctx.randHex(12);
    if (old) {
      // Choice indices must retain their meaning once anyone has voted.
      const result = await statement(db, 'UPDATE tb_poll SET cau_hoi = ?, options = ?, multi = ?, han = ? WHERE id = ? AND ((options = ? AND multi = ?) OR NOT EXISTS (SELECT 1 FROM tb_vote WHERE poll_id = ?))', input.cau_hoi, input.options, input.multi, input.han, id, input.options, input.multi, id).run();
      if (!result.meta.changes) fail('Không thể đổi lựa chọn hoặc chế độ khi đã có phiếu bầu.', 409);
    } else {
      const result = await statement(db, 'INSERT INTO tb_poll (id, tb_id, cau_hoi, options, multi, han, at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM tb_poll WHERE tb_id = ?)', id, row.id, input.cau_hoi, input.options, input.multi, input.han, now, row.id).run();
      if (!result.meta.changes) fail('Bình chọn đã được tạo. Vui lòng tải lại.', 409);
    }
    return json({ ok: true, poll_id: id, poll: await pollView(db, { id, tb_id: row.id, ...input }, me.ma, now) });
  }
  if (p.endsWith('/post')) {
    const tieu_de = String(body.tieu_de || '').trim(), noi_dung = String(body.noi_dung || '').trim();
    if (!tieu_de || tieu_de.length > 200 || noi_dung.length > 6000) fail('Tiêu đề phải có 1–200 ký tự, nội dung tối đa 6000 ký tự.');
    const input = body.poll ? pollInput(body.poll) : null;
    let anh = body.anh ? String(body.anh) : null, bytes, mime, ext;
    if (anh) {
      const match = /^data:(image\/(jpeg|png|webp));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(anh);
      if (!match || anh.length > 820000) fail('Ảnh không hợp lệ hoặc vượt quá 820 KB.', 413);
      try { bytes = ctx.b64ToBytes(match[3]); } catch { fail('Ảnh không hợp lệ.'); }
      mime = match[1]; ext = match[2];
    }
    const id = 'tb' + now.toString(36) + ctx.randHex(6), poll_id = input ? 'poll' + ctx.randHex(12) : null;
    const d = body.den || {};
    const den = JSON.stringify(d.all ? { all: 1 } : Array.isArray(d.ma) && d.ma.length ? { ma: d.ma.slice(0, 2000).map(String) } : { pb: (Array.isArray(d.pb) ? d.pb : []).slice(0, 200).map(String) });
    const row = { id, cty: String(body.cty || '').slice(0, 160), den };
    const ds = await ctx.tbNguoiNhan(db, demo, row);
    let r2_key = null;
    if (anh) { const saved = await putMedia(env, 'feed/' + id + '.' + ext, bytes, mime); if (saved.storage === 'r2') { r2_key = saved.key; anh = null; } }
    const statements = [statement(db, "INSERT INTO tb (id, cty, tieu_de, noi_dung, anh, popup, den, loai, ref, nguoi, n, at, r2_key) VALUES (?, ?, ?, ?, ?, ?, ?, 'tb', '', ?, ?, ?, ?)", id, row.cty, tieu_de, noi_dung, anh, body.popup ? 1 : 0, den, me.ten, ds.length, now, r2_key)];
    if (input) statements.push(statement(db, 'INSERT INTO tb_poll (id, tb_id, cau_hoi, options, multi, han, at) VALUES (?, ?, ?, ?, ?, ?, ?)', poll_id, id, input.cau_hoi, input.options, input.multi, input.han, now));
    await db.batch(statements);
    if (ds.length) ctx.later(req, ctx.pushTo(db, cfg, url.origin, ds, { t: tieu_de, b: noi_dung.replace(/\s+/g, ' ').slice(0, 140), u: '/?tb=' + id, tag: id }));
    return json({ ok: true, id, n: ds.length, poll_id });
  }
  return null;
}
