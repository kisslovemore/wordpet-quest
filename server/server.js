/**
 * WordPet Quest · 局域网云存档服务（词宠大冒险）
 * 纯 Node 内置模块实现，无第三方依赖。
 * 数据文件：/app/data/<sha1(用户名)>.json
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || '/app/data';
const PORT = Number(process.env.PORT || 3000);
const MAX_BODY = 2 * 1024 * 1024;

fs.mkdirSync(DATA_DIR, { recursive: true });

const fileOf = (name) =>
  path.join(DATA_DIR, crypto.createHash('sha1').update(String(name).toLowerCase()).digest('hex') + '.json');

const hashPin = (salt, pin) => crypto.createHash('sha256').update(salt + '::' + String(pin)).digest('hex');

function readUser(name) {
  try {
    return JSON.parse(fs.readFileSync(fileOf(name), 'utf8'));
  } catch (e) {
    return null;
  }
}

function writeUser(u) {
  const p = fileOf(u.name);
  const tmp = p + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(u));
  fs.renameSync(tmp, p);
}

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        req.destroy();
        resolve(null);
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

const norm = (s) => String(s == null ? '' : s).trim().slice(0, 24);

function lvOf(xp) {
  let lv = 1, rest = Number(xp) || 0;
  while (rest >= 100 + (lv - 1) * 50) { rest -= 100 + (lv - 1) * 50; lv++; }
  return lv;
}

function allUsers() {
  let files = [];
  try { files = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json')); } catch (e) { return []; }
  const out = [];
  files.forEach((f) => {
    try {
      const u = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), 'utf8'));
      const save = u.save || {};
      const players = Array.isArray(save.players) ? save.players : [];
      let p = players.find((x) => x && x.name === u.name);
      if (!p && players.length) p = players.slice().sort((a, b) => (Number(b.xp) || 0) - (Number(a.xp) || 0))[0];
      const xp = p ? Number(p.xp) || 0 : 0;
      const stars = p && p.stars ? p.stars : {};
      const starSum = Object.keys(stars).reduce((s, k) => s + (Number(stars[k]) || 0), 0);
      out.push({
        name: u.name,
        emoji: (p && p.emoji) || '🦖',
        xp,
        lv: lvOf(xp),
        stars: starSum,
        pets: p && p.pets ? Object.keys(p.pets).length : 0,
        updatedAt: u.updatedAt || 0,
      });
    } catch (e) {}
  });
  return out.sort((a, b) => b.xp - a.xp || a.name.localeCompare(b.name));
}

const server = http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (req.method === 'OPTIONS') return send(res, 204, {});

  if (req.method === 'GET' && (url === '/rank' || url === '/api/rank')) {
    const list = allUsers();
    return send(res, 200, { ok: true, list: list.slice(0, 50), total: list.length, now: Date.now() });
  }

  if (req.method === 'GET' && (url === '/health' || url === '/api/health')) {
    let n = 0;
    try { n = fs.readdirSync(DATA_DIR).filter((f) => f.endsWith('.json')).length; } catch (e) {}
    return send(res, 200, { ok: true, service: 'wordpet-cloud', accounts: n, now: Date.now() });
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    if (!body) return send(res, 400, { ok: false, code: 'bad_body' });

    const name = norm(body.name);
    const pin = norm(body.pin);

    if (url === '/register') {
      if (!name || !/^\d{4}$/.test(pin)) return send(res, 400, { ok: false, code: 'bad_input', msg: '姓名或密码格式不对' });
      if (readUser(name)) return send(res, 200, { ok: false, code: 'exists', msg: '这个姓名已经被注册' });
      const salt = crypto.randomBytes(12).toString('hex');
      const u = {
        name,
        salt,
        pinHash: hashPin(salt, pin),
        save: body.save && typeof body.save === 'object' ? body.save : null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        devices: {},
      };
      writeUser(u);
      return send(res, 200, { ok: true, name: u.name, save: u.save, updatedAt: u.updatedAt });
    }

    if (url === '/login') {
      const u = readUser(name);
      if (!u) return send(res, 200, { ok: false, code: 'no_user', msg: '还没有这个账号' });
      if (u.pinHash !== hashPin(u.salt, pin)) return send(res, 200, { ok: false, code: 'bad_pin', msg: '密码不对' });
      return send(res, 200, { ok: true, name: u.name, save: u.save, updatedAt: u.updatedAt });
    }

    if (url === '/save') {
      const u = readUser(name);
      if (!u) return send(res, 200, { ok: false, code: 'no_user', msg: '还没有这个账号' });
      if (u.pinHash !== hashPin(u.salt, pin)) return send(res, 200, { ok: false, code: 'bad_pin', msg: '密码不对' });
      if (!body.save || typeof body.save !== 'object') return send(res, 400, { ok: false, code: 'bad_save' });
      u.save = body.save;
      u.updatedAt = Date.now();
      if (body.device) {
        u.devices = u.devices || {};
        u.devices[String(body.device).slice(0, 40)] = Date.now();
      }
      writeUser(u);
      return send(res, 200, { ok: true, updatedAt: u.updatedAt });
    }

    return send(res, 404, { ok: false, code: 'not_found' });
  }

  send(res, 404, { ok: false, code: 'not_found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('[wordpet-cloud] listening on ' + PORT + ', data dir ' + DATA_DIR);
});