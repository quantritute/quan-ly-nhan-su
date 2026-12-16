const text = value => typeof value === 'string' ? value : '';
const fold = value => text(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
const compare = (a, b) => a.localeCompare(b, 'vi');

function profile(raw) {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function contact(hs, pattern, fallback) {
  const pair = Array.isArray(hs.info)
    ? hs.info.find(x => Array.isArray(x) && pattern.test(text(x[0])) && text(x[1])) : null;
  return pair ? text(pair[1]) : text(fallback);
}

async function directory(ctx) {
  const { db, cfg, now, isoVN, upMa, url, json } = ctx;
  const today = isoVN(now), show_sdt = cfg.dir_show_sdt === '1';
  const start = Date.parse(today + 'T00:00:00+07:00');
  const [staff, profiles, photos, attendance, leave] = await Promise.all([
    db.prepare('SELECT ma, ten, cty, pb FROM nv WHERE active = 1').all(),
    db.prepare('SELECT h.ma, h.du_lieu FROM ho_so h JOIN nv n ON n.ma = h.ma WHERE n.active = 1').all(),
    db.prepare('SELECT ma FROM anh').all(),
    db.prepare('SELECT DISTINCT ma FROM cham WHERE t >= ? AND t < ? AND (huy IS NULL OR huy != 1)').bind(start, start + 86400000).all(),
    db.prepare("SELECT ma, buoi FROM don WHERE trang_thai = 'Đã duyệt' AND tu <= ? AND den >= ? ORDER BY tu, so").bind(today, today).all()
  ]);
  const hsByMa = new Map(profiles.results.map(row => [upMa(row.ma), profile(row.du_lieu)]));
  const hasPhoto = new Set(photos.results.map(row => upMa(row.ma)));
  const working = new Set(attendance.results.map(row => upMa(row.ma)));
  const leaves = new Map();
  for (const row of leave.results) {
    const ma = upMa(row.ma);
    if (!leaves.has(ma)) leaves.set(ma, new Set());
    leaves.get(ma).add(row.buoi || '');
  }
  // Explicit whitelist: never spread the stored profile into a response.
  const all = staff.results.map(nv => {
    const ma = upMa(nv.ma), hs = hsByMa.get(ma) || {}, days = leaves.get(ma);
    let status = 'khac', status_label = 'Chưa chấm công';
    if (days) {
      status = 'nghi';
      status_label = days.size === 1 && days.has('S') ? 'Nghỉ sáng'
        : days.size === 1 && days.has('C') ? 'Nghỉ chiều' : 'Nghỉ phép';
      if (days.size === 1 && (days.has('S') || days.has('C')) && working.has(ma)) status_label += ' · Có chấm công';
    } else if (working.has(ma)) {
      status = 'lam'; status_label = 'Đang làm việc';
    }
    return {
      ma, ten: text(hs.ten) || text(nv.ten), cty: text(hs.cty) || text(nv.cty),
      pb: text(hs.pb) || text(nv.pb), cd: text(hs.cd) || text(hs.cv), khoi: text(hs.khoi),
      ql: upMa(text(hs.ql)), ql_ten: '', email: contact(hs, /email/i, hs.email),
      sdt: show_sdt ? contact(hs, /điện thoại|sđt|phone/i, hs.sdt) : '',
      has_anh: hasPhoto.has(ma), status, status_label
    };
  });
  const names = new Map(all.map(row => [row.ma, row.ten]));
  for (const row of all) row.ql_ten = names.get(row.ql) || '';
  // Both filters and counts describe ALL active employees, before any query filters.
  const filters = {};
  for (const key of ['pb', 'cty', 'khoi']) filters[key] = [...new Set(all.map(row => row[key]).filter(Boolean))].sort(compare);
  const counts = { total: all.length, lam: 0, nghi: 0, khac: 0 };
  for (const row of all) counts[row.status]++;
  const query = url.searchParams, q = fold(query.get('q') || '').trim();
  const list = all.filter(row => {
    for (const key of ['pb', 'cty', 'khoi']) if (query.get(key) && row[key] !== query.get(key)) return false;
    if (query.get('tt') && row.status !== query.get('tt')) return false;
    return !q || [row.ma, row.ten, row.cd, row.pb].some(value => fold(value).includes(q));
  }).sort((a, b) => compare(a.pb, b.pb) || compare(a.ten, b.ten) || compare(a.ma, b.ma));
  return json({ ok: true, today, show_sdt, filters, counts, list });
}

async function avatar({ db, url, upMa, json }) {
  const ma = upMa(url.searchParams.get('ma'));
  const row = ma ? await db.prepare('SELECT data FROM anh WHERE ma = ?').bind(ma).first() : null;
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(row && row.data || '');
  if (match) {
    try {
      const bytes = Uint8Array.from(atob(match[2].replace(/\s/g, '')), c => c.charCodeAt(0));
      return new Response(bytes, { headers: {
        'content-type': match[1], 'cache-control': 'private, max-age=3600',
        'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox"
      } });
    } catch { /* Invalid stored image is treated as missing. */ }
  }
  return json({ ok: false, loi: 'Không có ảnh đại diện.' }, 404);
}

export async function handleDirectoryApi(ctx) {
  const { p, req, db, sess, qtUser, cfg, body, setCfg, json } = ctx;
  const config = p === '/api/qt/hub/directory/config';
  if (!config && p !== '/api/hub/directory' && p !== '/api/hub/directory/avatar') return null;
  const user = config ? await qtUser(db, req) : (await sess('nv') || await qtUser(db, req));
  if (!user) return json({ ok: false, loi: 'Chưa đăng nhập.' }, 401);
  if (req.method !== 'GET' && !(config && req.method === 'POST')) {
    return json({ ok: false, loi: 'Phương thức không được hỗ trợ.' }, 405, { Allow: config ? 'GET, POST' : 'GET' });
  }
  if (config) {
    if (req.method === 'GET') return json({ ok: true, show_sdt: cfg.dir_show_sdt === '1' });
    const show_sdt = !!(body && body.show_sdt);
    await setCfg(db, { dir_show_sdt: show_sdt ? '1' : '0' });
    return json({ ok: true, show_sdt });
  }
  return p.endsWith('/avatar') ? avatar(ctx) : directory(ctx);
}
