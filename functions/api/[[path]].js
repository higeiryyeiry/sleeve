const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers });
const fail = (msg, status = 400) => json({ error: msg }, status);
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(24)));
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256));
}

const publicUser = u => ({ username: u.username, display: u.display, role: u.role,
  avatar: u.avatar, banner: u.banner, font: u.font, theme: JSON.parse(u.theme) });
const token = req => (req.headers.get('Cookie') || '').match(/(?:^|; )s=([a-f0-9]+)/)?.[1];
const cookie = (value, age) => ({ 'Set-Cookie': `s=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}` });

async function startSession(env, user) {
  const t = random();
  await env.DB.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(await sha(t), user.id, Date.now() + 2592e6).run();
  return json(publicUser(user), 200, cookie(t, 2592000));
}

const IMAGES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const AUDIO = { 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg',
  'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/flac': 'flac', 'audio/x-flac': 'flac' };

async function store(env, file, types, maxMB) {
  if (!file || typeof file === 'string') throw 'Choose a file first.';
  if (!types[file.type]) throw 'That file type is not supported.';
  if (file.size > maxMB * 1048576) throw `File must be under ${maxMB} MB.`;
  const key = `${random()}.${types[file.type]}`;
  await env.BUCKET.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
  return key;
}

// Browsers report font types inconsistently, so check the file's first bytes instead.
async function storeFont(env, file) {
  if (!file || typeof file === 'string') throw 'Choose a file first.';
  if (file.size > 2 * 1048576) throw 'Font must be under 2 MB.';
  const head = [...new Uint8Array(await file.slice(0, 4).arrayBuffer())];
  const sig = String.fromCharCode(...head);
  const ext = sig === 'wOF2' ? 'woff2' : sig === 'wOFF' ? 'woff' : sig === 'OTTO' ? 'otf'
    : head.join() === '0,1,0,0' ? 'ttf' : null;
  if (!ext) throw 'Upload a WOFF2, WOFF, TTF or OTF font.';
  const key = `${random()}.${ext}`;
  await env.BUCKET.put(key, file.stream(), { httpMetadata: { contentType: 'font/' + ext } });
  return key;
}

async function serveFile(env, request, key) {
  const head = await env.BUCKET.head(key);
  if (!head) return fail('Not found', 404);
  const headers = new Headers({ 'Content-Type': head.httpMetadata.contentType,
    'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=86400' });
  const m = (request.headers.get('Range') || '').match(/^bytes=(\d*)-(\d*)$/);
  let range, status = 200, length = head.size;
  if (m && (m[1] || m[2])) {
    const start = m[1] ? +m[1] : Math.max(0, head.size - +m[2]);
    const end = m[1] && m[2] ? Math.min(+m[2], head.size - 1) : head.size - 1;
    if (start > end) return new Response(null, { status: 416 });
    length = end - start + 1;
    range = { offset: start, length };
    status = 206;
    headers.set('Content-Range', `bytes ${start}-${end}/${head.size}`);
  }
  headers.set('Content-Length', length);
  const obj = await env.BUCKET.get(key, range ? { range } : {});
  return new Response(obj.body, { status, headers });
}

export async function onRequest({ request, env, params }) {
  const [route, arg] = params.path || [];
  const method = request.method;
  const db = env.DB;
  try {
    const origin = request.headers.get('Origin');
    if (method !== 'GET' && origin && origin !== new URL(request.url).origin) return fail('Bad origin', 403);

    if (method === 'GET' && route === 'file') return serveFile(env, request, arg);

    if (method === 'POST' && (route === 'signup' || route === 'login')) {
      const b = await request.json();
      const username = String(b.username || '').toLowerCase();
      const password = String(b.password || '');
      if (!/^[a-z0-9_]{3,20}$/.test(username)) return fail('Username: 3–20 letters, numbers or _.');
      if (password.length < 8 || password.length > 200) return fail('Password needs 8–200 characters.');
      let user = await db.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
      if (route === 'login') {
        if (!user || await hashPassword(password, user.salt) !== user.hash) return fail('Wrong username or password.', 401);
      } else {
        if (user) return fail('That username is taken.');
        const role = b.role === 'artist' ? 'artist' : 'user';
        const display = (role === 'artist' && String(b.display || '').trim().slice(0, 40)) || username;
        const salt = random();
        user = await db.prepare('INSERT INTO users (username,display,role,hash,salt) VALUES (?,?,?,?,?) RETURNING *')
          .bind(username, display, role, await hashPassword(password, salt), salt).first();
      }
      return startSession(env, user);
    }

    if (method === 'GET' && route === 'artists') {
      if (!arg) {
        const { results } = await db.prepare("SELECT * FROM users WHERE role='artist' ORDER BY id DESC LIMIT 100").all();
        return json(results.map(publicUser));
      }
      const artist = await db.prepare("SELECT * FROM users WHERE username=? AND role='artist'").bind(arg).first();
      if (!artist) return fail('Artist not found.', 404);
      const releases = (await db.prepare('SELECT id,title,type,cover FROM releases WHERE user_id=? ORDER BY created DESC').bind(artist.id).all()).results;
      const tracks = (await db.prepare('SELECT id,title,file,release_id FROM tracks WHERE user_id=? ORDER BY id').bind(artist.id).all()).results;
      for (const r of releases) r.tracks = tracks.filter(t => t.release_id === r.id);
      return json({ ...publicUser(artist), releases });
    }

    const t = token(request);
    const me = t && await db.prepare('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=? AND s.expires>?')
      .bind(await sha(t), Date.now()).first();
    if (method === 'GET' && route === 'me') return json(me ? publicUser(me) : null);
    if (method === 'POST' && route === 'logout') {
      if (t) await db.prepare('DELETE FROM sessions WHERE token=?').bind(await sha(t)).run();
      return json({}, 200, cookie('', 0));
    }

    if (!me || me.role !== 'artist') return fail('Log in with an artist account.', 403);

    if (method === 'POST' && route === 'profile') {
      const b = await request.json();
      const theme = {};
      for (const k of ['bg', 'card', 'text', 'accent']) if (/^#[0-9a-f]{6}$/i.test(b[k])) theme[k] = b[k];
      if (['modern', 'serif', 'mono', 'round', 'custom'].includes(b.font)) theme.font = b.font;
      const display = String(b.display || '').trim().slice(0, 40) || me.username;
      await db.prepare('UPDATE users SET display=?, theme=? WHERE id=?').bind(display, JSON.stringify(theme), me.id).run();
      return json({});
    }
    if (method === 'POST' && route === 'image' && (arg === 'avatar' || arg === 'banner')) {
      const key = await store(env, (await request.formData()).get('file'), IMAGES, 5);
      await db.prepare(`UPDATE users SET ${arg}=? WHERE id=?`).bind(key, me.id).run();
      if (me[arg]) await env.BUCKET.delete(me[arg]);
      return json({ key });
    }
    if (method === 'POST' && route === 'font') {
      const key = await storeFont(env, (await request.formData()).get('file'));
      await db.prepare("UPDATE users SET font=?, theme=json_set(theme,'$.font','custom') WHERE id=?").bind(key, me.id).run();
      if (me.font) await env.BUCKET.delete(me.font);
      return json({});
    }
    if (method === 'POST' && route === 'releases') {
      const form = await request.formData();
      const title = String(form.get('title') || '').trim().slice(0, 80);
      const type = form.get('type') === 'album' ? 'album' : 'single';
      if (!title) return fail('Give your release a title.');
      const cover = await store(env, form.get('cover'), IMAGES, 5);
      const row = await db.prepare('INSERT INTO releases (user_id,title,type,cover,created) VALUES (?,?,?,?,?) RETURNING id')
        .bind(me.id, title, type, cover, Date.now()).first();
      return json(row);
    }
    if (method === 'DELETE' && route === 'releases') {
      const release = await db.prepare('SELECT * FROM releases WHERE id=? AND user_id=?').bind(arg, me.id).first();
      if (!release) return fail('Release not found.', 404);
      const { results } = await db.prepare('SELECT file FROM tracks WHERE release_id=?').bind(release.id).all();
      await db.batch([db.prepare('DELETE FROM tracks WHERE release_id=?').bind(release.id),
        db.prepare('DELETE FROM releases WHERE id=?').bind(release.id)]);
      const keys = [release.cover, ...results.map(t => t.file)].filter(Boolean);
      if (keys.length) await env.BUCKET.delete(keys);
      return json({});
    }
    if (method === 'POST' && route === 'tracks') {
      const form = await request.formData();
      const title = String(form.get('title') || '').trim().slice(0, 80);
      if (!title) return fail('Give your track a title.');
      const release = await db.prepare('SELECT r.*, (SELECT COUNT(*) FROM tracks WHERE release_id=r.id) AS count FROM releases r WHERE id=? AND user_id=?')
        .bind(form.get('release_id'), me.id).first();
      if (!release) return fail('Release not found.', 404);
      if (release.type === 'single' && release.count) return fail('A single can only have one track.');
      const key = await store(env, form.get('file'), AUDIO, 25);
      await db.prepare('INSERT INTO tracks (user_id,title,file,created,release_id) VALUES (?,?,?,?,?)')
        .bind(me.id, title, key, Date.now(), release.id).run();
      return json({});
    }
    if (method === 'DELETE' && route === 'tracks') {
      const row = await db.prepare('DELETE FROM tracks WHERE id=? AND user_id=? RETURNING file').bind(arg, me.id).first();
      if (row) await env.BUCKET.delete(row.file);
      return json({});
    }
    return fail('Not found', 404);
  } catch (e) {
    if (typeof e === 'string') return fail(e);
    console.error(e);
    return fail('Something went wrong on the server.', 500);
  }
}
