/**
 * SiteMark server
 *  - REST API used by the Flutter app (login, sites, check-in/out with selfie)
 *  - Admin API + web dashboard (served from /public) to view attendance,
 *    edit site locations, manage employees.
 *
 * Data is stored in data/db.json (no database install needed).
 * Selfies are stored in data/uploads/.
 *
 * Run:  npm install && npm start     ->  http://localhost:3000
 */
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS || 'admin123';

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ---------------------------------------------------------------- database
const seed = () => ({
  settings: { lateAfter: '09:30', shiftStart: '09:00', enforceGeofence: false },
  sites: [
    { id: 'PUN', name: 'Pune Site', address: 'Kharadi, Pune', lat: 18.5515, lng: 73.9348, radiusM: 300 },
    { id: 'MUM', name: 'Mumbai Site', address: 'Bandra, Mumbai', lat: 19.0596, lng: 72.8295, radiusM: 300 },
    { id: 'NSK', name: 'Nashik Site', address: 'Nashik', lat: 19.9975, lng: 73.7898, radiusM: 300 },
  ],
  employees: [
    { id: 'EMP001', name: 'Rahul Sharma', designation: 'Site Supervisor', department: 'Civil Works', phone: '+91 98220 11001', email: 'rahul.sharma@sitemark.app', password: '1234', siteIds: ['PUN', 'MUM', 'NSK'], active: true },
    { id: 'EMP002', name: 'Amit Patil', designation: 'Foreman', department: 'Structural', phone: '+91 98220 11002', email: 'amit.patil@sitemark.app', password: '1234', siteIds: ['MUM'], active: true },
    { id: 'EMP003', name: 'Sagar Deshmukh', designation: 'Site Engineer', department: 'Planning', phone: '+91 98220 11003', email: 'sagar.d@sitemark.app', password: '1234', siteIds: ['NSK', 'PUN'], active: true },
  ],
  attendance: [],
});

let db;
function loadDb() {
  try {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    db = seed();
    saveDb();
  }
}
function saveDb() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE); // atomic write
}
loadDb();

// SEED_DEMO=1 fills the last 7 days with sample attendance so the dashboard
// looks alive in a demo (only runs when there are no records yet).
function seedDemo() {
  if (db.attendance.length) return;
  const pad = (n) => String(n).padStart(2, '0');
  const jitter = (a, b) => a + Math.floor(Math.random() * (b - a));
  for (let back = 0; back < 7; back++) {
    const d = new Date(Date.now() - back * 864e5);
    if (d.getDay() === 0) continue;
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    db.employees.forEach((e, i) => {
      if (back === 0 && i === 2) return; // one person "not yet marked" today
      const s = db.sites.find((x) => x.id === e.siteIds[0]);
      if (!s) return;
      const inM = jitter(50, 110), inT = `${pad(8 + Math.floor(inM / 60))}:${pad(inM % 60)}`;
      const rec = { id: `${e.id}_${date}`, employeeId: e.id, date, siteId: s.id, siteName: s.name,
        checkIn: `${date}T${inT}:00`, checkInPhoto: null, checkInLat: s.lat + 0.0003, checkInLng: s.lng + 0.0002,
        checkInDistanceM: jitter(10, 80), isLate: isLate(`${date}T${inT}:00`),
        checkOut: null, checkOutPhoto: null, checkOutLat: null, checkOutLng: null };
      if (back > 0 || i === 1) { rec.checkOut = `${date}T${pad(jitter(17, 19))}:${pad(jitter(0, 59))}:00`; rec.checkOutLat = rec.checkInLat; rec.checkOutLng = rec.checkInLng; }
      db.attendance.push(rec);
    });
  }
  saveDb();
}
if (process.env.SEED_DEMO === '1') seedDemo();

// ---------------------------------------------------------------- helpers
const sessions = new Map(); // token -> { kind: 'admin'|'employee', id }
const newToken = () => crypto.randomBytes(24).toString('hex');

const publicEmployee = (e) => {
  const { password, ...rest } = e;
  return rest;
};
const dateKey = (iso) => iso.slice(0, 10); // client sends local ISO "YYYY-MM-DDTHH:mm:ss"

function isLate(iso) {
  const [h, m] = db.settings.lateAfter.split(':').map(Number);
  const t = iso.slice(11, 16).split(':').map(Number);
  return t[0] > h || (t[0] === h && t[1] > m);
}

function distanceM(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const photoUrl = (f) => (f ? `/uploads/${f}` : null);
function viewRecord(r) {
  return {
    ...r,
    checkInPhoto: photoUrl(r.checkInPhoto),
    checkOutPhoto: photoUrl(r.checkOutPhoto),
  };
}
function withEmployee(r) {
  const e = db.employees.find((x) => x.id === r.employeeId);
  return { ...viewRecord(r), employeeName: e ? e.name : r.employeeId, department: e ? e.department : '' };
}

const auth = (kind) => (req, res, next) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '') || req.query.token;
  const s = sessions.get(token);
  if (!s || (kind && s.kind !== kind)) return res.status(401).json({ error: 'Not authorised' });
  req.session = s;
  next();
};

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, `${Date.now()}_${crypto.randomBytes(5).toString('hex')}.jpg`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// ---------------------------------------------------------------- app
const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// ======================= MOBILE APP API =======================
app.post('/api/login', (req, res) => {
  const { id = '', password = '' } = req.body || {};
  const e = db.employees.find((x) => x.id.toLowerCase() === String(id).trim().toLowerCase());
  if (!e || e.password !== password) return res.status(401).json({ error: 'Invalid ID or password' });
  if (!e.active) return res.status(403).json({ error: 'This account is disabled. Contact your administrator.' });
  const token = newToken();
  sessions.set(token, { kind: 'employee', id: e.id });
  res.json({ token, employee: publicEmployee(e), sites: db.sites, settings: db.settings });
});

// Latest profile/sites/settings (so location edits from the dashboard reach the app)
app.get('/api/me', auth('employee'), (req, res) => {
  const e = db.employees.find((x) => x.id === req.session.id);
  if (!e || !e.active) return res.status(403).json({ error: 'Account disabled' });
  res.json({ employee: publicEmployee(e), sites: db.sites, settings: db.settings });
});

app.get('/api/attendance/mine', auth('employee'), (req, res) => {
  const list = db.attendance
    .filter((r) => r.employeeId === req.session.id)
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn))
    .map(viewRecord);
  res.json(list);
});

// type=checkIn|checkOut, siteId, lat, lng, time (local ISO), photo (file)
app.post('/api/attendance', auth('employee'), upload.single('photo'), (req, res) => {
  const fail = (code, msg) => {
    if (req.file) fs.unlink(req.file.path, () => {});
    return res.status(code).json({ error: msg });
  };
  const empId = req.session.id;
  const { type, siteId, time } = req.body;
  const lat = parseFloat(req.body.lat), lng = parseFloat(req.body.lng);
  if (!['checkIn', 'checkOut'].includes(type)) return fail(400, 'Invalid type');
  if (!req.file) return fail(400, 'Selfie photo is required');
  if (!time || isNaN(lat) || isNaN(lng)) return fail(400, 'Missing time or location');

  const site = db.sites.find((s) => s.id === siteId);
  if (!site) return fail(400, 'Unknown site');
  const dist = distanceM(lat, lng, site.lat, site.lng);
  if (db.settings.enforceGeofence && dist > site.radiusM) {
    return fail(403, `You are ${Math.round(dist)} m from ${site.name}. Move within ${site.radiusM} m to mark attendance.`);
  }

  if (type === 'checkIn') {
    const id = `${empId}_${dateKey(time)}`;
    const existing = db.attendance.find((r) => r.id === id);
    if (existing) {
      // idempotent: a retry of the same upload returns the existing record
      fs.unlink(req.file.path, () => {});
      return res.json(viewRecord(existing));
    }
    const rec = {
      id, employeeId: empId, date: dateKey(time), siteId: site.id, siteName: site.name,
      checkIn: time, checkInPhoto: req.file.filename, checkInLat: lat, checkInLng: lng,
      checkInDistanceM: Math.round(dist), isLate: isLate(time),
      checkOut: null, checkOutPhoto: null, checkOutLat: null, checkOutLng: null,
    };
    db.attendance.push(rec);
    saveDb();
    return res.json(viewRecord(rec));
  }

  // check-out: close the latest open record
  const open = db.attendance
    .filter((r) => r.employeeId === empId && !r.checkOut)
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn))[0];
  if (!open) return fail(400, 'No check-in found to check out from');
  open.checkOut = time;
  open.checkOutPhoto = req.file.filename;
  open.checkOutLat = lat;
  open.checkOutLng = lng;
  open.checkOutDistanceM = Math.round(dist);
  saveDb();
  res.json(viewRecord(open));
});

// ======================= ADMIN API =======================
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};
  if (username !== ADMIN_USER || password !== ADMIN_PASS) return res.status(401).json({ error: 'Wrong username or password' });
  const token = newToken();
  sessions.set(token, { kind: 'admin', id: username });
  res.json({ token });
});

const admin = express.Router();
admin.use(auth('admin'));

admin.get('/summary', (req, res) => {
  const date = req.query.date || new Date().toLocaleDateString('en-CA');
  const active = db.employees.filter((e) => e.active);
  const today = db.attendance.filter((r) => r.date === date);
  const presentIds = new Set(today.map((r) => r.employeeId));
  const trend = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(date + 'T00:00:00');
    dt.setDate(dt.getDate() - i);
    const k = dt.toLocaleDateString('en-CA');
    const day = db.attendance.filter((r) => r.date === k);
    trend.push({ date: k, present: day.length, late: day.filter((r) => r.isLate).length });
  }
  res.json({
    date,
    trend,
    totalEmployees: active.length,
    present: today.length,
    late: today.filter((r) => r.isLate).length,
    checkedOut: today.filter((r) => r.checkOut).length,
    stillOnSite: today.filter((r) => !r.checkOut).length,
    absent: active.filter((e) => !presentIds.has(e.id)).map(publicEmployee),
    bySite: db.sites.map((s) => ({ id: s.id, name: s.name, count: today.filter((r) => r.siteId === s.id).length })),
    records: today.map(withEmployee).sort((a, b) => b.checkIn.localeCompare(a.checkIn)),
  });
});

function filterAttendance(q) {
  return db.attendance
    .filter((r) => (!q.from || r.date >= q.from) && (!q.to || r.date <= q.to))
    .filter((r) => !q.employeeId || r.employeeId === q.employeeId)
    .filter((r) => !q.siteId || r.siteId === q.siteId)
    .filter((r) => {
      if (!q.status) return true;
      if (q.status === 'late') return r.isLate;
      if (q.status === 'ontime') return !r.isLate;
      if (q.status === 'open') return !r.checkOut;
      if (q.status === 'complete') return !!r.checkOut;
      return true;
    })
    .sort((a, b) => b.checkIn.localeCompare(a.checkIn));
}

admin.get('/attendance', (req, res) => res.json(filterAttendance(req.query).map(withEmployee)));

admin.get('/attendance.csv', (req, res) => {
  const rows = filterAttendance(req.query).map(withEmployee);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Date', 'Employee ID', 'Name', 'Site', 'Check in', 'Check out', 'Hours', 'Late', 'In lat', 'In lng', 'Out lat', 'Out lng'];
  const lines = [head.map(esc).join(',')];
  for (const r of rows) {
    const hrs = r.checkOut ? ((new Date(r.checkOut) - new Date(r.checkIn)) / 36e5).toFixed(2) : '';
    lines.push([r.date, r.employeeId, r.employeeName, r.siteName, r.checkIn.slice(11, 16), r.checkOut ? r.checkOut.slice(11, 16) : '', hrs, r.isLate ? 'Yes' : 'No', r.checkInLat, r.checkInLng, r.checkOutLat, r.checkOutLng].map(esc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="attendance.csv"');
  res.send(lines.join('\n'));
});

// Fix a record (e.g. forgot to check out): edit times / site / late flag
admin.put('/attendance/:id', (req, res) => {
  const r = db.attendance.find((x) => x.id === req.params.id);
  if (!r) return res.status(404).json({ error: 'Not found' });
  const { checkIn, checkOut, siteId } = req.body || {};
  if (checkIn) { r.checkIn = checkIn; r.date = dateKey(checkIn); r.isLate = isLate(checkIn); }
  if (checkOut === '') r.checkOut = null;
  else if (checkOut) r.checkOut = checkOut;
  if (siteId) {
    const s = db.sites.find((x) => x.id === siteId);
    if (s) { r.siteId = s.id; r.siteName = s.name; }
  }
  saveDb();
  res.json(withEmployee(r));
});

admin.delete('/attendance/:id', (req, res) => {
  const i = db.attendance.findIndex((x) => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Not found' });
  db.attendance.splice(i, 1);
  saveDb();
  res.json({ ok: true });
});

// ---- sites (edit location) ----
const cleanSite = (b, base = {}) => {
  const s = { ...base };
  if (b.name !== undefined) s.name = String(b.name).trim();
  if (b.address !== undefined) s.address = String(b.address).trim();
  if (b.lat !== undefined) s.lat = parseFloat(b.lat);
  if (b.lng !== undefined) s.lng = parseFloat(b.lng);
  if (b.radiusM !== undefined) s.radiusM = Math.max(20, parseInt(b.radiusM, 10) || 300);
  return s;
};
const validSite = (s) =>
  s.name && Number.isFinite(s.lat) && Number.isFinite(s.lng) && Math.abs(s.lat) <= 90 && Math.abs(s.lng) <= 180;

admin.get('/sites', (req, res) => res.json(db.sites));
admin.post('/sites', (req, res) => {
  const s = cleanSite(req.body, { radiusM: 300, address: '' });
  s.id = (req.body.id || s.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'SITE').toUpperCase();
  if (db.sites.some((x) => x.id === s.id)) s.id += Math.floor(Math.random() * 90 + 10);
  if (!validSite(s)) return res.status(400).json({ error: 'Name and a valid latitude/longitude are required' });
  db.sites.push(s);
  saveDb();
  res.json(s);
});
admin.put('/sites/:id', (req, res) => {
  const i = db.sites.findIndex((x) => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Not found' });
  const s = cleanSite(req.body, db.sites[i]);
  if (!validSite(s)) return res.status(400).json({ error: 'Name and a valid latitude/longitude are required' });
  db.sites[i] = s;
  // keep historic records readable if the site is renamed
  db.attendance.filter((r) => r.siteId === s.id).forEach((r) => (r.siteName = s.name));
  saveDb();
  res.json(s);
});
admin.delete('/sites/:id', (req, res) => {
  if (db.attendance.some((r) => r.siteId === req.params.id)) {
    return res.status(400).json({ error: 'This site has attendance records, so it cannot be deleted.' });
  }
  db.sites = db.sites.filter((s) => s.id !== req.params.id);
  db.employees.forEach((e) => (e.siteIds = e.siteIds.filter((i) => i !== req.params.id)));
  saveDb();
  res.json({ ok: true });
});

// ---- employees ----
const cleanEmp = (b, base = {}) => {
  const e = { ...base };
  for (const k of ['name', 'designation', 'department', 'phone', 'email']) if (b[k] !== undefined) e[k] = String(b[k]).trim();
  if (b.password) e.password = String(b.password);
  if (Array.isArray(b.siteIds)) e.siteIds = b.siteIds.filter((id) => db.sites.some((s) => s.id === id));
  if (b.active !== undefined) e.active = !!b.active;
  return e;
};
admin.get('/employees', (req, res) => res.json(db.employees.map(publicEmployee)));
admin.post('/employees', (req, res) => {
  const id = String(req.body.id || '').trim().toUpperCase();
  if (!id || !req.body.name) return res.status(400).json({ error: 'Employee ID and name are required' });
  if (db.employees.some((e) => e.id === id)) return res.status(400).json({ error: 'That employee ID already exists' });
  const e = cleanEmp(req.body, { id, password: '1234', siteIds: [], active: true, designation: '', department: '', phone: '', email: '' });
  db.employees.push(e);
  saveDb();
  res.json(publicEmployee(e));
});
admin.put('/employees/:id', (req, res) => {
  const i = db.employees.findIndex((x) => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Not found' });
  db.employees[i] = cleanEmp(req.body, db.employees[i]);
  saveDb();
  res.json(publicEmployee(db.employees[i]));
});
admin.delete('/employees/:id', (req, res) => {
  if (db.attendance.some((r) => r.employeeId === req.params.id)) {
    return res.status(400).json({ error: 'This employee has attendance records. Disable the account instead of deleting.' });
  }
  db.employees = db.employees.filter((e) => e.id !== req.params.id);
  saveDb();
  res.json({ ok: true });
});

// ---- settings ----
admin.get('/settings', (req, res) => res.json(db.settings));
admin.put('/settings', (req, res) => {
  const { lateAfter, shiftStart, enforceGeofence } = req.body || {};
  const okTime = (t) => /^\d{2}:\d{2}$/.test(t || '');
  if (okTime(lateAfter)) db.settings.lateAfter = lateAfter;
  if (okTime(shiftStart)) db.settings.shiftStart = shiftStart;
  if (enforceGeofence !== undefined) db.settings.enforceGeofence = !!enforceGeofence;
  saveDb();
  res.json(db.settings);
});

app.use('/api/admin', admin);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

app.listen(PORT, '0.0.0.0', () => {
  const nets = require('os').networkInterfaces();
  const ips = Object.values(nets).flat().filter((n) => n.family === 'IPv4' && !n.internal).map((n) => n.address);
  console.log(`\nSiteMark server running`);
  console.log(`  Dashboard : http://localhost:${PORT}   (login: ${ADMIN_USER} / ${ADMIN_PASS})`);
  ips.forEach((ip) => console.log(`  For phone : http://${ip}:${PORT}   <- enter this in the app`));
  console.log('');
});
