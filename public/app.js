const $ = id => document.getElementById(id);
let me = null, view = 0;

// Builds elements with text nodes only, so user input is never treated as HTML.
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.flat().filter(Boolean));
  return node;
}
const src = key => '/api/file/' + key;
const image = (cls, key, alt) => key ? el('img', { className: cls, src: src(key), alt }) : el('div', { className: cls });
const field = (label, props) => el('label', {}, label, el('input', props));

function say(text) {
  $('msg').textContent = text;
  clearTimeout(say.timer);
  say.timer = setTimeout(() => $('msg').textContent = '', 4000);
}
async function api(path, body, method) {
  const isForm = body instanceof FormData;
  const res = await fetch('/api/' + path, {
    method: method || (body ? 'POST' : 'GET'),
    body: isForm ? body : body && JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
function onSubmit(form, action) {
  form.onsubmit = async e => {
    e.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try { await action(new FormData(form)); } catch (err) { say(err.message); }
    button.disabled = false;
  };
  return form;
}

const loaded = new Set();
function applyFont(key) {
  if (!key) return document.body.style.removeProperty('font-family');
  const family = 'f' + key.split('.')[0];
  if (!loaded.has(key)) {
    loaded.add(key);
    const face = new FontFace(family, `url(${src(key)})`);
    document.fonts.add(face);
    face.load().catch(() => say('That font file could not be loaded.'));
  }
  document.body.style.fontFamily = `${family}, system-ui, sans-serif`;
}

function applyTheme(theme = {}, fontKey) {
  applyFont(theme.font === 'custom' && fontKey);
  for (const k of ['bg', 'card', 'text', 'accent']) {
    theme[k] ? document.body.style.setProperty('--' + k, theme[k]) : document.body.style.removeProperty('--' + k);
  }
  document.body.className = theme.font || '';
}

function drawNav() {
  $('nav').replaceChildren(...[
    el('a', { href: '#' }, 'Artists'),
    me?.role === 'artist' && el('a', { href: '#artist/' + me.username }, 'My page'),
    me?.role === 'artist' && el('a', { href: '#studio' }, 'Studio'),
    me && el('span', {}, me.display),
    me ? el('button', { className: 'plain', onclick: async () => {
      await api('logout', {}); me = null; location.hash = ''; drawNav(); route();
    } }, 'Log out') : el('a', { href: '#join' }, 'Log in or sign up')
  ].filter(Boolean));
}

function authPage() {
  const role = el('select', { name: 'role' },
    el('option', { value: 'user' }, 'Listener account'), el('option', { value: 'artist' }, 'Artist account'));
  const display = field('Display name', { name: 'display', maxLength: 40 });
  display.hidden = true;
  role.onchange = () => display.hidden = role.value !== 'artist';
  const creds = () => [
    field('Username', { name: 'username', required: true, pattern: '[A-Za-z0-9_]{3,20}', autocomplete: 'username' }),
    field('Password (8 or more characters)', { name: 'password', type: 'password', required: true, minLength: 8 })
  ];
  const make = (path, ...kids) => onSubmit(el('form', {}, ...kids), async data => {
    me = await api(path, Object.fromEntries(data));
    drawNav();
    location.hash = me.role === 'artist' ? 'studio' : '';
  });
  return [
    el('h1', {}, 'Join Sleeve'),
    make('signup', el('label', {}, 'Account type', role), display, creds(), el('button', {}, 'Sign up')),
    el('h2', {}, 'Already have an account?'),
    make('login', creds(), el('button', {}, 'Log in'))
  ];
}

async function homePage() {
  const artists = await api('artists');
  return [
    el('h1', {}, 'Hear who’s here'),
    artists.length
      ? el('div', { className: 'grid' }, artists.map(a =>
          el('a', { href: '#artist/' + a.username }, image('art', a.avatar, ''), a.display)))
      : el('p', {}, 'No artists yet. Sign up as one and upload the first track.')
  ];
}

function play(release, index, artist) {
  const track = release.tracks[index];
  $('player').hidden = false;
  $('now').replaceChildren(...[release.cover && el('img', { src: src(release.cover), alt: '' }),
    `${track.title} by ${artist}`].filter(Boolean));
  $('audio').src = src(track.file);
  $('audio').onended = () => { if (release.tracks[index + 1]) play(release, index + 1, artist); };
  $('audio').play().catch(() => {});
}
const trackRow = (t, ...buttons) => el('div', { className: 'track' }, el('b', {}, t.title), buttons);
const releaseBox = (r, ...kids) => el('div', { className: 'panel release' },
  image('art', r.cover, r.title + ' cover'),
  el('div', {}, el('h3', {}, r.title), el('small', {}, r.type === 'album' ? 'Album' : 'Single'), kids));

async function artistPage(a) {
  const section = (type, heading) => {
    const list = a.releases.filter(r => r.type === type && r.tracks.length);
    return list.length ? [el('h2', {}, heading), list.map(r => releaseBox(r,
      r.tracks.map((t, i) => trackRow(t, el('button', { onclick: () => play(r, i, a.display) }, 'Play')))))] : [];
  };
  const music = [section('album', 'Albums'), section('single', 'Singles')].flat(2);
  return [
    image('banner', a.banner, ''),
    image('avatar', a.avatar, a.display),
    el('h1', {}, a.display),
    el('p', {}, '@' + a.username),
    music.length ? music : el('p', {}, 'No music yet.')
  ];
}

async function studioPage() {
  const a = await api('artists/' + me.username);
  const theme = { bg: '#241b35', card: '#322649', text: '#f6f0ff', accent: '#ffb224', font: 'modern', ...a.theme };
  applyTheme(theme, a.font);
  const reload = async text => { me = await api('me'); drawNav(); await route(); say(text); };

  const colors = [['bg', 'Background'], ['card', 'Panels'], ['text', 'Text'], ['accent', 'Accent']]
    .map(([name, label]) => field(label, { type: 'color', name, value: theme[name] }));
  const font = el('select', { name: 'font' },
    [['modern', 'Modern'], ['serif', 'Serif'], ['mono', 'Typewriter'], ['round', 'Rounded'], a.font && ['custom', 'My uploaded font']].filter(Boolean)
      .map(([value, label]) => el('option', { value }, label)));
  font.value = theme.font;
  const look = onSubmit(el('form', {},
    el('h2', {}, 'Your look'),
    field('Display name', { name: 'display', value: a.display, required: true, maxLength: 40 }),
    el('div', { className: 'row' }, colors),
    el('label', {}, 'Font', font),
    el('button', {}, 'Save look')
  ), async data => { await api('profile', Object.fromEntries(data)); await reload('Look saved'); });
  // Live preview while picking colors and fonts
  look.oninput = () => applyTheme(Object.fromEntries(new FormData(look)), a.font);

  const imageForm = (kind, label) => onSubmit(el('form', {},
    field(label + ' (PNG, JPG, WEBP or GIF, up to 5 MB)', { type: 'file', name: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', required: true }),
    el('button', {}, 'Upload ' + label.toLowerCase())
  ), async data => { await api('image/' + kind, data); await reload(label + ' uploaded'); });

  const fontForm = onSubmit(el('form', {},
    field('Your own font (WOFF2, WOFF, TTF or OTF, up to 2 MB)', { type: 'file', name: 'file', accept: '.woff2,.woff,.ttf,.otf', required: true }),
    el('button', {}, 'Upload font')
  ), async data => { await api('font', data); await reload('Font uploaded'); });

  const type = el('select', { name: 'type' },
    el('option', { value: 'single' }, 'Single'), el('option', { value: 'album' }, 'Album'));
  const files = el('input', { type: 'file', accept: '.mp3,.wav,.ogg,.m4a,.flac', required: true });
  const hint = el('small', {}, 'One audio file, up to 25 MB.');
  type.onchange = () => {
    files.multiple = type.value === 'album';
    files.value = '';
    hint.textContent = files.multiple
      ? 'Select all the songs, up to 25 MB each. They upload in file name order and take their titles from the file names.'
      : 'One audio file, up to 25 MB.';
  };
  const upload = onSubmit(el('form', {},
    el('h2', {}, 'Release music'),
    el('label', {}, 'Release type', type),
    field('Title', { name: 'title', required: true, maxLength: 80 }),
    field('Cover art (square works best, up to 5 MB)', { type: 'file', name: 'cover', accept: 'image/png,image/jpeg,image/webp,image/gif', required: true }),
    el('label', {}, 'Audio', files, hint),
    el('button', {}, 'Publish')
  ), async data => {
    const songs = [...files.files].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
    if (songs.some(f => f.size > 25 * 1048576)) throw new Error('Each song must be under 25 MB.');
    const { id } = await api('releases', data);
    try {
      for (const [i, file] of songs.entries()) {
        say(`Uploading song ${i + 1} of ${songs.length}`);
        const body = new FormData();
        body.append('release_id', id);
        body.append('title', type.value === 'album' ? file.name.replace(/\.[^.]+$/, '') : data.get('title'));
        body.append('file', file);
        await api('tracks', body);
      }
    } catch (e) {
      await api('releases/' + id, null, 'DELETE').catch(() => {});
      throw e;
    }
    await reload('Published');
  });

  const deleteButton = (label, path) => {
    const button = el('button', { className: 'plain' }, label);
    button.onclick = async () => {
      if (button.textContent === label) { button.textContent = 'Click again to delete'; return; }
      try { await api(path, null, 'DELETE'); await reload('Deleted'); } catch (e) { say(e.message); }
    };
    return button;
  };

  return [
    el('h1', {}, 'Studio'), upload,
    a.releases.length ? a.releases.map(r => releaseBox(r,
      r.tracks.map(t => trackRow(t, r.type === 'album' && deleteButton('Remove song', 'tracks/' + t.id))),
      deleteButton('Delete ' + r.type, 'releases/' + r.id)))
      : el('p', {}, 'Your releases will show here.'),
    look, fontForm, imageForm('avatar', 'Profile picture'), imageForm('banner', 'Banner')
  ];
}

async function route() {
  const current = ++view;
  const [page, name] = location.hash.slice(1).split('/');
  applyTheme();
  try {
    let content;
    if (page === 'artist') {
      const artist = await api('artists/' + encodeURIComponent(name));
      if (current !== view) return;
      applyTheme(artist.theme, artist.font);
      content = await artistPage(artist);
    } else if (page === 'studio' && me?.role === 'artist') content = await studioPage();
    else if (page === 'join' && !me) content = authPage();
    else content = await homePage();
    if (current === view) $('main').replaceChildren(...content.flat().filter(Boolean));
  } catch (e) { say(e.message); }
}

addEventListener('hashchange', route);
api('me').then(user => me = user).catch(() => {}).finally(() => { drawNav(); route(); });
