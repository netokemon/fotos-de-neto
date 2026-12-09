import { metadataRows } from './exif.js';

// Rotas (tudo no #, então funciona em qualquer hospedagem estática):
//   #/                     todas as fotos
//   #/album/<id>           um álbum
//   #/foto/<id>            foto aberta (sobre "todas")
//   #/album/<a>/foto/<id>  foto aberta dentro de um álbum
//   #/sobre                página sobre

const $ = (id) => document.getElementById(id);

const ICONS = {
  instagram: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.3" cy="6.7" r=".6"/></svg>',
  email: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6 8.5-6"/></svg>',
  website: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.4 2.6 3.6 5.6 3.6 9s-1.2 6.4-3.6 9c-2.4-2.6-3.6-5.6-3.6-9S9.6 5.6 12 3z"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0L8 8m4-4 4 4"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
};

const state = {
  data: null,
  title: 'Fotos de Neto',
  list: [], // fotos da grade atual
  albumId: null,
  gridKey: null,
  columns: 0,
  tiles: new Map(),
  index: -1, // foto aberta no lightbox
  fromGrid: false, // aberta por clique na grade (fechar = voltar no histórico)
};

init();

async function init() {
  try {
    const res = await fetch('data.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(String(res.status));
    state.data = await res.json();
  } catch {
    $('empty').textContent = 'Não foi possível carregar as fotos. Tente recarregar a página.';
    $('empty').hidden = false;
    return;
  }
  renderChrome();
  bindLightbox();
  window.addEventListener('hashchange', route);
  window.addEventListener('resize', debounce(() => layout(false), 120));
  route();
}

// ---------- utilidades ----------

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'html') node.innerHTML = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

const enc = encodeURIComponent;
const baseHash = (albumId) => (albumId ? `#/album/${enc(albumId)}` : '#/');
const photoHash = (albumId, photoId) => `${albumId ? `#/album/${enc(albumId)}` : '#'}/foto/${enc(photoId)}`;
const albumName = (id) => state.data.albums.find((a) => a.id === id)?.name ?? '';
const instagramUrl = (value) => {
  const handle = value?.trim();
  if (!handle) return '';
  return /^https?:\/\//.test(handle) ? handle : `https://instagram.com/${handle.replace(/^@/, '')}`;
};

let toastTimer;
function toast(message) {
  const node = $('toast');
  node.textContent = message;
  node.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('is-visible'), 2200);
}

async function share(url, title) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title, url });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copiado');
  } catch {
    prompt('Copie o link:', url);
  }
}

// ---------- cabeçalho, menu e rodapé ----------

function renderChrome() {
  const { site, albums } = state.data;
  state.title = site.title || 'Fotos de Neto';
  $('site-title').textContent = state.title;
  $('tagline').textContent = site.tagline ?? '';
  $('tagline').hidden = !site.tagline;

  const items = [
    { key: 'inicio', label: 'Início', href: '#/' },
    ...albums.map((a) => ({ key: `album:${a.id}`, label: a.name, href: baseHash(a.id) })),
    site.about && { key: 'sobre', label: 'Sobre', href: '#/sobre' },
    site.email && { key: 'contato', label: 'Contato', href: `mailto:${site.email}` },
  ].filter(Boolean);
  $('nav').replaceChildren(...items.map((it) => h('li', {}, h('a', { href: it.href, 'data-key': it.key }, it.label))));

  $('social').replaceChildren(
    ...[
      site.instagram && h('a', { href: instagramUrl(site.instagram), target: '_blank', rel: 'noopener', 'aria-label': 'Instagram', html: ICONS.instagram }),
      site.email && h('a', { href: `mailto:${site.email}`, 'aria-label': 'E-mail', html: ICONS.email }),
      site.website && h('a', { href: site.website, target: '_blank', rel: 'noopener', 'aria-label': 'Site', html: ICONS.website }),
    ].filter(Boolean),
    h('button', { type: 'button', id: 'share-site', html: `${ICONS.share}<span>Compartilhar</span>` }),
  );
  $('share-site').addEventListener('click', () => share(location.href.split('#')[0], state.title));

  $('footer').textContent = `© ${new Date().getFullYear()} ${state.title}`;
  renderMusic(site.spotify);
}

// Player do Spotify. O painel guarda só o link limpo; aqui ele é conferido de novo
// e o endereço do player é montado do zero.
const SPOTIFY = /^https:\/\/open\.spotify\.com\/(album|playlist|track|artist|show|episode)\/([A-Za-z0-9]{22})$/;
function renderMusic(link) {
  const match = SPOTIFY.exec(link ?? '');
  const box = $('music');
  box.hidden = !match;
  if (!match) {
    box.replaceChildren();
    return;
  }
  const [, type, id] = match;
  box.replaceChildren(
    h('iframe', {
      src: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator`,
      title: 'Player do Spotify',
      height: type === 'track' || type === 'episode' ? 152 : 352, // mesmas alturas do gerador do Spotify
      allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
      loading: 'lazy',
    }),
  );
}

function setNav(key) {
  for (const a of $('nav').querySelectorAll('a')) {
    if (a.dataset.key === key) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

// ---------- rotas ----------

function parseRoute() {
  const parts = location.hash
    .replace(/^#\/?/, '')
    .split('/')
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
  if (parts[0] === 'sobre') return { page: 'about' };
  let album = null;
  if (parts[0] === 'album' && parts[1]) {
    album = parts[1];
    parts.splice(0, 2);
  }
  return { page: 'grid', album, photo: parts[0] === 'foto' ? parts[1] ?? null : null };
}

function route() {
  const r = parseRoute();
  const { photos, albums, site } = state.data;

  if (r.page === 'about' && site.about) {
    hideLightbox();
    state.gridKey = 'about';
    renderAbout();
    setNav('sobre');
    document.title = `Sobre · ${state.title}`;
    return;
  }

  const album = r.album ? albums.find((a) => a.id === r.album) : null;
  const albumId = album?.id ?? null;
  const key = `grid:${albumId ?? ''}`;
  if (key !== state.gridKey) {
    state.gridKey = key;
    state.albumId = albumId;
    state.list = albumId ? photos.filter((p) => p.album === albumId) : photos;
    $('about').hidden = true;
    $('grid').hidden = false;
    layout(true);
  }
  setNav(albumId ? `album:${albumId}` : 'inicio');
  document.title = album ? `${album.name} · ${state.title}` : state.title;

  if (r.photo) {
    const index = state.list.findIndex((p) => p.id === r.photo);
    if (index >= 0) showPhoto(index);
    else location.replace(baseHash(albumId));
  } else {
    hideLightbox();
  }
}

// ---------- grade em colunas (masonry) ----------

function layout(force) {
  const grid = $('grid');
  if (grid.hidden) return;
  const width = grid.clientWidth;
  const columns = width >= 720 ? 3 : width >= 340 ? 2 : 1;
  if (!force && columns === state.columns) return;
  state.columns = columns;

  // Cada foto vai para a coluna mais baixa. A altura vem da proporção salva,
  // então não precisa esperar as imagens carregarem.
  const gapRatio = 5 / Math.max(1, width / columns);
  const heights = new Array(columns).fill(0);
  const cols = heights.map(() => h('div', { class: 'col' }));
  for (const photo of state.list) {
    let target = 0;
    for (let i = 1; i < columns; i++) if (heights[i] < heights[target] - 1e-6) target = i;
    cols[target].append(tileFor(photo));
    heights[target] += photo.height / photo.width + gapRatio;
  }
  grid.replaceChildren(...cols);
  $('empty').hidden = state.list.length > 0;
}

function tileFor(photo) {
  let tile = state.tiles.get(photo.id);
  if (!tile) {
    const img = new Image();
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = photo.title || 'Foto sem título';
    img.width = photo.width;
    img.height = photo.height;
    img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
    img.src = `photos/thumb/${photo.id}.webp`;

    tile = h('a', { class: 'tile' }, img, photo.title && h('span', { class: 'tile-caption' }, photo.title));
    tile.style.aspectRatio = `${photo.width} / ${photo.height}`;
    tile.style.backgroundColor = photo.color || '#eee';
    tile.addEventListener('click', (e) => {
      if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) state.fromGrid = true;
    });
    state.tiles.set(photo.id, tile);
  }
  tile.href = photoHash(state.albumId, photo.id);
  return tile;
}

// ---------- sobre ----------

function renderAbout() {
  const { site } = state.data;
  const paragraphs = site.about.split(/\n\s*\n/).map((text) => h('p', {}, text.trim()));
  const contact = [
    site.email && h('div', {}, 'E-mail: ', h('a', { href: `mailto:${site.email}` }, site.email)),
    site.instagram && h('div', {}, 'Instagram: ', h('a', { href: instagramUrl(site.instagram), target: '_blank', rel: 'noopener' }, site.instagram)),
    site.website && h('div', {}, h('a', { href: site.website, target: '_blank', rel: 'noopener' }, site.website.replace(/^https?:\/\//, ''))),
  ].filter(Boolean);
  $('about').replaceChildren(...paragraphs, contact.length ? h('div', { class: 'about-contact' }, contact) : null);
  $('grid').hidden = true;
  $('empty').hidden = true;
  $('about').hidden = false;
}

// ---------- lightbox ----------

function bindLightbox() {
  $('lb-close').addEventListener('click', closeLightbox);
  $('lb-prev').addEventListener('click', () => step(-1));
  $('lb-next').addEventListener('click', () => step(1));
  $('lb-share').addEventListener('click', () => {
    const photo = state.list[state.index];
    share(location.href, photo?.title || state.title);
  });

  document.addEventListener('keydown', (e) => {
    if ($('lightbox').hidden) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
  });

  // Deslizar para os lados no celular.
  const stage = $('lb-stage');
  let start = null;
  stage.addEventListener('touchstart', (e) => {
    start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    start = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
  }, { passive: true });
}

function showPhoto(index) {
  const photo = state.list[index];
  const lightbox = $('lightbox');
  const wasOpen = !lightbox.hidden;
  state.index = index;

  // Mostra a miniatura (já em cache) na hora e troca pela versão grande quando chegar.
  const img = $('lb-img');
  img.classList.toggle('is-switching', wasOpen);
  img.src = `photos/thumb/${photo.id}.webp`;
  img.alt = photo.title || 'Foto sem título';
  img.style.aspectRatio = `${photo.width} / ${photo.height}`; // reserva o espaço no celular
  requestAnimationFrame(() => img.classList.remove('is-switching'));
  const large = new Image();
  large.src = `photos/large/${photo.id}.webp`;
  large
    .decode()
    .then(() => {
      if (state.list[state.index] === photo) img.src = large.src;
    })
    .catch(() => {});
  for (const offset of [1, -1]) {
    const neighbor = state.list[(index + offset + state.list.length) % state.list.length];
    if (neighbor && neighbor !== photo) new Image().src = `photos/large/${neighbor.id}.webp`;
  }

  $('lb-album').textContent = photo.album ? albumName(photo.album) : '';
  $('lb-title').textContent = photo.title || 'Sem título';
  $('lb-title').classList.toggle('is-untitled', !photo.title);
  $('lb-desc').textContent = photo.description ?? '';
  $('lb-desc').hidden = !photo.description?.trim();

  const rows = metadataRows(photo);
  $('lb-meta').replaceChildren(
    ...(rows.length
      ? rows.flatMap((r) => [
          h('dt', {}, r.label),
          h('dd', {}, r.href ? h('a', { href: r.href, target: '_blank', rel: 'noopener' }, r.value, ' ↗') : r.value),
        ])
      : [h('dd', { class: 'lb-meta-empty' }, 'Sem metadados de câmera.')]),
  );
  $('lb-count').textContent = `${index + 1} / ${state.list.length}`;
  const single = state.list.length < 2;
  $('lb-prev').hidden = single;
  $('lb-next').hidden = single;

  document.title = `${photo.title || 'Foto'} · ${state.title}`;
  if (!wasOpen) {
    lightbox.hidden = false;
    document.documentElement.classList.add('lb-open');
    $('page').inert = true;
    $('lb-close').focus({ preventScroll: true });
  }
}

function step(delta) {
  const count = state.list.length;
  if (count < 2 || state.index < 0) return;
  const index = (state.index + delta + count) % count;
  // replaceState: navegar entre fotos não enche o histórico do botão "voltar".
  history.replaceState(history.state, '', photoHash(state.albumId, state.list[index].id));
  showPhoto(index);
}

function closeLightbox() {
  if (state.fromGrid) {
    state.fromGrid = false;
    history.back();
  } else {
    location.replace(baseHash(state.albumId));
  }
}

function hideLightbox() {
  const lightbox = $('lightbox');
  if (lightbox.hidden) return;
  const photo = state.list[state.index];
  lightbox.hidden = true;
  state.index = -1;
  state.fromGrid = false;
  document.documentElement.classList.remove('lb-open');
  $('page').inert = false;
  $('lb-img').removeAttribute('src');
  const album = state.albumId && albumName(state.albumId);
  document.title = album ? `${album} · ${state.title}` : state.title;
  // Devolve o foco para a foto que estava aberta (e rola até ela).
  const tile = photo && state.tiles.get(photo.id);
  if (tile?.isConnected) tile.focus({ preventScroll: false });
}
