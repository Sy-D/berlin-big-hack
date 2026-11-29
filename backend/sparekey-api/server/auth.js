import { Router } from 'express';
import { createHash, randomBytes, randomUUID, timingSafeEqual, scryptSync } from 'node:crypto';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const codes = new Map();
const USERNAME = /^[a-z0-9_]{3,24}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const attempts = new Map();
function throttle(req) {
  const key = req.ip || 'unknown', now = Date.now();
  const entry = attempts.get(key);
  const next = !entry || entry.until < now ? { count: 1, until: now + 15 * 60000 } : { ...entry, count: entry.count + 1 };
  attempts.set(key, next);
  return next.count <= 20;
}
function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
function passwordMatches(password, saved) {
  if (!saved || typeof saved !== 'string') return false;
  const [salt, encoded] = saved.split(':');
  if (!/^[a-f0-9]{32}$/.test(salt || '') || !/^[a-f0-9]{128}$/.test(encoded || '')) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(encoded, 'hex'));
}

// Loopback only: 127.0.0.0/8 and ::1. A container that binds 0.0.0.0 does not count, even when its port is published
// on 127.0.0.1, because the code would then reach anything that can route to the container.
const LOOPBACK = /^(127(\.\d{1,3}){3}|::1)$/;

// Email delivery is not connected, so the only email sign-in is a laptop mode that returns the code in the response.
// It needs an explicit opt-in, development mode and a loopback bind; any other combination with the opt-in refuses
// to start instead of quietly serving codes.
export function insecureDevAuth(env) {
  if (env.ALLOW_INSECURE_DEV_AUTH !== '1') return false;
  if (env.NODE_ENV === 'production') throw new Error('ALLOW_INSECURE_DEV_AUTH is not allowed in production.');
  if (!LOOPBACK.test(String(env.HOST || '127.0.0.1'))) throw new Error('ALLOW_INSECURE_DEV_AUTH needs HOST on a loopback address.');
  return true;
}

export async function createAuth(db, env) {
  const devAuth = insecureDevAuth(env);
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, handle TEXT NOT NULL UNIQUE, allow_ai INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sparekey_invites (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, used_at INTEGER);
  `);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const columns = await db.prepare('PRAGMA table_info(users)').all();
  if (!columns.some((column) => column.name === 'password_hash')) await run('ALTER TABLE users ADD COLUMN password_hash TEXT');
  const officeEmail = String(env.SPAREKEY_OFFICE_EMAIL || '').trim().toLowerCase();
  if (env.NODE_ENV === 'production') {
    await run("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE password_hash IS NULL AND email NOT LIKE '%@guest.sparekey.invalid')");
    if (officeEmail && await one('SELECT id FROM users WHERE email=? AND password_hash IS NULL', officeEmail)) {
      await run('DELETE FROM sparekey_invites WHERE used_at IS NULL');
    }
  }
  const cookieName = 'sparekey_session';
  const secure = env.NODE_ENV === 'production';
  const router = Router();
  const publicUser = (user) => ({ id: user.id, email: user.email, handle: user.handle, office: Boolean(officeEmail) && user.email === officeEmail });
  async function issueSession(res, user) {
    const token = randomBytes(32).toString('base64url');
    await run('INSERT INTO sessions VALUES (?,?,?)', hash(token), user.id, Date.now() + 30 * 86400000);
    res.cookie(cookieName, token, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: 30 * 86400000 });
    return publicUser(user);
  }
  const sessionToken = req => (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  async function current(req) {
    const raw = sessionToken(req);
    if (!raw || raw.length > 120) return null;
    return one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?', hash(raw), Date.now());
  }
  async function requireUser(req, res, next) {
    try { req.user = await current(req); if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' }); next(); }
    catch (error) { next(error); }
  }
  router.post('/logout', async (req, res, next) => {
    try {
      const token = sessionToken(req);
      if (token && token.length <= 120) await run('DELETE FROM sessions WHERE token_hash=?', hash(token));
      res.clearCookie(cookieName, { httpOnly: true, secure, sameSite: 'lax', path: '/' });
      res.set('Cache-Control', 'no-store').json({ signedOut: true });
    } catch (error) { next(error); }
  });
  router.get('/me', async (req, res, next) => {
    try { const user = await current(req); res.json({ user: user ? publicUser(user) : null }); }
    catch (error) { next(error); }
  });
  router.get('/config', async (_req, res, next) => {
    try {
      const office = await one('SELECT id FROM users WHERE email=? AND password_hash IS NOT NULL', officeEmail);
      res.json({ production: env.NODE_ENV === 'production', officeReady: Boolean(office) });
    } catch (error) { next(error); }
  });
  router.post('/setup', async (req, res, next) => {
    try {
      if (env.NODE_ENV !== 'production' || !throttle(req)) return res.status(429).json({ error: 'Setup is unavailable.' });
      const email = String(req.body?.email || '').trim().toLowerCase();
      const handle = String(req.body?.handle || '').trim().toLowerCase().replace(/^@/, '');
      const password = String(req.body?.password || '');
      const supplied = String(req.body?.setupToken || '');
      const expected = String(env.SPAREKEY_SETUP_TOKEN || '');
      if (email !== officeEmail || !USERNAME.test(handle) || password.length < 12 || password.length > 200 || expected.length < 32 || !timingSafeEqual(createHash('sha256').update(supplied).digest(), createHash('sha256').update(expected).digest())) return res.status(400).json({ error: 'Check the office email, username, password and setup code.' });
      const existing = await one('SELECT id, password_hash FROM users WHERE email=?', email);
      if (existing?.password_hash) return res.status(409).json({ error: 'The office account is already set up.' });
      const user = { id: existing?.id || randomUUID(), email, handle };
      if (existing) {
        await run('UPDATE users SET handle=?, password_hash=? WHERE id=?', handle, passwordHash(password), user.id);
        await run('DELETE FROM sessions WHERE user_id=?', user.id);
      } else {
        await run('INSERT INTO users (id,email,handle,password_hash) VALUES (?,?,?,?)', user.id, email, handle, passwordHash(password));
      }
      res.json({ user: await issueSession(res, user) });
    } catch (error) { next(error); }
  });
  router.post('/password', async (req, res, next) => {
    try {
      if (env.NODE_ENV !== 'production' || !throttle(req)) return res.status(429).json({ error: 'Sign-in is temporarily unavailable.' });
      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!EMAIL.test(email) || password.length > 200) return res.status(401).json({ error: 'Invalid email or password.' });
      const user = await one('SELECT * FROM users WHERE email=?', email);
      if (!user || !passwordMatches(password, user.password_hash)) return res.status(401).json({ error: 'Invalid email or password.' });
      res.json({ user: await issueSession(res, user) });
    } catch (error) { next(error); }
  });
  router.post('/invites', requireUser, async (req, res, next) => {
    try {
      if (req.user.email !== String(env.SPAREKEY_OFFICE_EMAIL || '').trim().toLowerCase()) return res.status(403).json({ error: 'Office access required.' });
      const code = randomBytes(24).toString('base64url');
      await run('INSERT INTO sparekey_invites VALUES (?,?,NULL)', hash(code), Date.now() + 7 * 86400000);
      res.json({ code, expiresAt: Date.now() + 7 * 86400000 });
    } catch (error) { next(error); }
  });
  router.post('/register', async (req, res, next) => {
    try {
      if (env.NODE_ENV !== 'production' || !throttle(req)) return res.status(429).json({ error: 'Registration is unavailable.' });
      const email = String(req.body?.email || '').trim().toLowerCase();
      const handle = String(req.body?.handle || '').trim().toLowerCase().replace(/^@/, '');
      const password = String(req.body?.password || '');
      const inviteCode = String(req.body?.inviteCode || '');
      if (!EMAIL.test(email) || !USERNAME.test(handle) || password.length < 12 || password.length > 200 || inviteCode.length !== 32) return res.status(400).json({ error: 'Enter a valid invitation, email, username and password of at least 12 characters.' });
      const invite = await one('SELECT * FROM sparekey_invites WHERE token_hash=? AND used_at IS NULL AND expires_at>?', hash(inviteCode), Date.now());
      if (!invite) return res.status(403).json({ error: 'This invitation is invalid or expired.' });
      const user = { id: randomUUID(), email, handle };
      await db.transaction(async () => {
        const claimed = await run('UPDATE sparekey_invites SET used_at=? WHERE token_hash=? AND used_at IS NULL', Date.now(), hash(inviteCode));
        if (!claimed.changes) throw Object.assign(new Error('Invitation already used.'), { status: 409 });
        await run('INSERT INTO users (id,email,handle,password_hash) VALUES (?,?,?,?)', user.id, email, handle, passwordHash(password));
      });
      res.json({ user: await issueSession(res, user) });
    } catch (error) { next(error); }
  });
  router.post('/email/start', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL.test(email) || email.length > 254) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!devAuth) return res.status(503).json({ error: 'Email sign-in is not configured.' });
    const code = String(randomBytes(4).readUInt32BE(0) % 1000000).padStart(6, '0');
    codes.set(email, { hash: hash(code), expires: Date.now() + 10 * 60000, attempts: 0 });
    res.json({ sent: true, devCode: code });
  });
  router.post('/email/verify', async (req, res, next) => {
    try {
      if (!devAuth) return res.status(503).json({ error: 'Email sign-in is not configured.' });
      const email = String(req.body?.email || '').trim().toLowerCase();
      const code = String(req.body?.code || '').trim();
      const entry = codes.get(email);
      if (!entry || entry.expires < Date.now() || ++entry.attempts > 5 || !/^\d{6}$/.test(code) || !timingSafeEqual(Buffer.from(entry.hash), Buffer.from(hash(code)))) return res.status(401).json({ error: 'The code is invalid or expired.' });
      let user = await one('SELECT * FROM users WHERE email=?', email);
      if (!user) {
        const handle = String(req.body?.handle || '').trim().toLowerCase().replace(/^@/, '');
        if (!USERNAME.test(handle)) return res.json({ needsHandle: true });
        if (await one('SELECT id FROM users WHERE handle=?', handle)) return res.status(409).json({ error: 'That username is taken.' });
        await run('INSERT INTO users (id,email,handle) VALUES (?,?,?)', randomUUID(), email, handle);
        user = await one('SELECT * FROM users WHERE email=?', email);
      }
      codes.delete(email);
      res.json({ user: await issueSession(res, user) });
    } catch (error) { next(error); }
  });
  return { router, current, requireUser, issueSession, one, run };
}
