import { metadataRows } from '/exif.js';

const $ = (id) => document.getElementById(id);

const state = {
  db: null,
  view: '*', // '*' = todas, '' = sem álbum, ou o id de um álbum
  selectedId: null,
};

// ---------- utilidades ----------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null) continue;
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else if (value !== false) node.setAttribute(key, value === true ? '' : String(value));
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

async function api(method, url, body) {
  const options = { method, headers: { 'x-fotos-admin': '1' } };
  if (body !== undefined) {
    options.headers['content-type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await fetch(`/api${url}`, options);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Erro ${res.status}`);
  return data;
}

let toastTimer;
function toast(message, isError = false) {
  const node = $('toast');
  node.textContent = message;
  node.classList.toggle('is-error', isError);
  node.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('is-visible'), isError ? 5000 : 2400);
}
const fail = (err) => toast(err.message, true);
const safe = (fn) => (...args) => Promise.resolve(fn(...args)).catch(fail);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const thumbUrl = (p) => `/photos/thumb/${p.id}.webp`;
const formatBytes = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const albumById = (id) => state.db.albums.find((a) => a.id === id);
const photoById = (id) => state.db.photos.find((p) => p.id === id);

function viewPhotos() {
  if (state.view === '*') return state.db.photos;
  return state.db.photos.filter((p) => (p.album ?? '') === state.view);
}
function viewName() {
  if (state.view === '*') return 'Todas as fotos';
  if (state.view === '') return 'Sem álbum';
  return albumById(state.view)?.name ?? '';
}

async function reload() {
  state.db = await api('GET', '/db');
  render();
}

// ---------- renderização ----------

function render() {
  if (state.view !== '*' && state.view !== '' && !albumById(state.view)) state.view = '*';
  if (state.selectedId && !photoById(state.selectedId)) state.selectedId = null;
  $('brand-title').textContent = state.db.site.title;
  renderAlbums();
  renderGrid();
  renderEditor();
}

function setView(key) {
  flushSave();
  state.view = key;
  state.selectedId = null;
  render();
}

function renderAlbums() {
  const counts = {};
  for (const p of state.db.photos) counts[p.album ?? ''] = (counts[p.album ?? ''] ?? 0) + 1;
  const { albums } = state.db;
  $('albums').replaceChildren(
    albumItem({ key: '*', name: 'Todas as fotos', count: state.db.photos.length }),
    albumItem({ key: '', name: 'Sem álbum', count: counts[''] ?? 0 }),
    albums.length ? el('li', { class: 'album-sep', role: 'presentation' }) : null,
    ...albums.map((a, i) => albumItem({ key: a.id, name: a.name, count: counts[a.id] ?? 0 }, i)),
  );
  $('drop-target').textContent = state.view === '*' ? 'Sem álbum' : viewName();
}

function albumItem(item, index) {
  const li = el(
    'li',
    { class: `album${item.key === state.view ? ' is-active' : ''}` },
    el(
      'button',
      { class: 'album-name', type: 'button', onclick: () => setView(item.key) },
      el('span', {}, item.name),
      el('span', { class: 'count' }, String(item.count)),
    ),
  );

  if (index !== undefined) {
    const last = state.db.albums.length - 1;
    const action = (label, text, onclick, disabled = false) =>
      el('button', { class: 'icon-btn', type: 'button', title: label, 'aria-label': `${label}: ${item.name}`, disabled, onclick: safe(onclick) }, text);
    li.append(
      el(
        'div',
        { class: 'album-actions' },
        action('Subir', '↑', () => moveAlbum(index, -1), index === 0),
        action('Descer', '↓', () => moveAlbum(index, 1), index === last),
        action('Renomear', '✎', () => renameAlbum(item.key)),
        action('Excluir álbum', '✕', () => deleteAlbum(item.key)),
      ),
    );
  }

  // Soltar uma foto aqui move ela para este álbum.
  if (item.key !== '*') {
    li.addEventListener('dragover', (e) => {
      if (!dragging) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      li.classList.add('is-drop');
    });
    li.addEventListener('dragleave', (e) => {
      if (!li.contains(e.relatedTarget)) li.classList.remove('is-drop');
    });
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      li.classList.remove('is-drop');
      if (!dragging) return;
      dragging.toAlbum = true;
      savePhoto(dragging.id, { album: item.key || null })
        .then(() => toast(`Movida para “${item.name}”.`))
        .catch(fail);
    });
  }
  return li;
}

function renderGrid() {
  const photos = viewPhotos();
  $('view-title').textContent = viewName();
  $('view-hint').textContent = photos.length
    ? `${plural(photos.length, 'foto', 'fotos')} · arraste para mudar a ordem · clique para editar`
    : '';
  $('empty').hidden = photos.length > 0;
  $('sort-date').hidden = photos.length < 2;
  $('grid').replaceChildren(...photos.map(card));
}

function card(p) {
  const badges = [];
  if (state.view === '*' && p.album) badges.push(el('span', { class: 'badge' }, albumById(p.album)?.name ?? ''));
  if (p.hidden) badges.push(el('span', { class: 'badge warn' }, 'oculta'));
  if (p.showLocation && p.gps) badges.push(el('span', { class: 'badge warn' }, 'local visível'));

  const img = el('img', { src: thumbUrl(p), alt: '', loading: 'lazy', draggable: false });
  img.style.backgroundColor = p.color;
  const classes = ['card', p.id === state.selectedId && 'is-selected', p.hidden && 'is-hidden'].filter(Boolean);
  return el(
    'li',
    {
      class: classes.join(' '),
      draggable: true,
      tabIndex: 0,
      dataset: { id: p.id },
      onclick: () => select(p.id),
      onkeydown: (e) => e.key === 'Enter' && select(p.id),
    },
    img,
    el(
      'div',
      { class: 'card-meta' },
      el('span', { class: `card-title${p.title ? '' : ' is-empty'}` }, p.title || 'Sem título'),
      el('div', { class: 'badges' }, badges),
    ),
  );
}

function updateCard(id) {
  const p = photoById(id);
  const node = $('grid').querySelector(`[data-id="${id}"]`);
  if (p && node) node.replaceWith(card(p));
}

// ---------- editor ----------

let pending = null; // { id, patch } esperando para salvar
let saveTimer;

function select(id) {
  flushSave();
  state.selectedId = id;
  for (const node of $('grid').children) node.classList.toggle('is-selected', node.dataset.id === id);
  renderEditor();
}

function renderEditor() {
  const panel = $('editor');
  const p = state.selectedId ? photoById(state.selectedId) : null;
  if (!p) {
    panel.hidden = true;
    panel.dataset.id = '';
    return;
  }
  panel.hidden = false;
  if (panel.dataset.id === p.id) {
    // Mesmo item: atualiza só o que pode ter mudado por fora, sem mexer no que está sendo digitado.
    fillAlbumSelect(panel.querySelector('select[name="album"]'), p.album);
    panel.querySelector('input[name="hidden"]').checked = p.hidden;
    panel.querySelector('input[name="showLocation"]').checked = p.showLocation;
    $('editor-meta').replaceChildren(...metaList(p));
    return;
  }
  panel.dataset.id = p.id;
  panel.replaceChildren(...buildEditor(p));
  panel.scrollTop = 0;
}

function fillAlbumSelect(select, value) {
  select.replaceChildren(
    el('option', { value: '' }, 'Sem álbum'),
    ...state.db.albums.map((a) => el('option', { value: a.id }, a.name)),
  );
  select.value = value ?? '';
}

function buildEditor(p) {
  const title = el('input', { name: 'title', value: p.title, maxlength: 200, placeholder: 'Sem título' });
  title.addEventListener('input', () => queueSave(p.id, { title: title.value }));

  const description = el('textarea', { name: 'description', rows: 4, maxlength: 4000, placeholder: 'Onde foi, o que estava acontecendo…' });
  description.value = p.description;
  description.addEventListener('input', () => queueSave(p.id, { description: description.value }));

  const album = el('select', { name: 'album' });
  fillAlbumSelect(album, p.album);
  album.addEventListener('change', () => savePhoto(p.id, { album: album.value || null }).catch(fail));

  const hidden = el('input', { type: 'checkbox', name: 'hidden', checked: p.hidden });
  hidden.addEventListener('change', () => savePhoto(p.id, { hidden: hidden.checked }).catch(fail));

  const location = el('input', { type: 'checkbox', name: 'showLocation', checked: p.showLocation, disabled: !p.gps });
  location.addEventListener('change', () => savePhoto(p.id, { showLocation: location.checked }).catch(fail));

  return [
    el(
      'div',
      { class: 'editor-head' },
      el('h2', { class: 'label' }, 'Editar foto'),
      el('span', { class: 'save-status', id: 'save-status' }),
      el('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Fechar editor', onclick: () => select(null) }, '✕'),
    ),
    el('img', { class: 'editor-preview', src: thumbUrl(p), alt: '' }),
    el('label', { class: 'field' }, el('span', {}, 'Título'), title),
    el('label', { class: 'field' }, el('span', {}, 'Descrição'), description),
    el('label', { class: 'field' }, el('span', {}, 'Álbum'), album),
    el('label', { class: 'check' }, hidden, el('span', {}, 'Ocultar do site (fica só aqui no painel)')),
    el(
      'label',
      { class: `check${p.gps ? '' : ' is-disabled'}` },
      location,
      el('span', {}, p.gps ? 'Mostrar a localização (GPS) no site' : 'Esta foto não tem localização (GPS)'),
    ),
    el('div', { class: 'section' }, el('h3', { class: 'label' }, 'Metadados'), el('div', { id: 'editor-meta' }, metaList(p))),
    el('p', { class: 'file-info' }, `${p.original.name} · ${formatBytes(p.original.bytes)}`),
    el('button', { class: 'btn danger', type: 'button', onclick: safe(() => deletePhoto(p.id)) }, 'Excluir foto'),
  ];
}

function metaList(p) {
  const rows = metadataRows(p); // no painel `gps` sempre existe, então "Local" aparece mesmo se for privado
  if (!rows.length) return [el('p', { class: 'hint' }, 'Nenhum metadado EXIF neste arquivo.')];
  return [
    el(
      'dl',
      { class: 'meta' },
      rows.flatMap((r) => [
        el('dt', {}, r.label === 'Local' && !p.showLocation ? 'Local (privado)' : r.label),
        el('dd', {}, r.href ? el('a', { href: r.href, target: '_blank', rel: 'noopener' }, r.value) : r.value),
      ]),
    ),
  ];
}

function setSaveStatus(id, text) {
  if ($('editor').dataset.id === id) $('save-status').textContent = text;
}

function queueSave(id, patch) {
  if (pending && pending.id !== id) flushSave();
  pending = { id, patch: { ...pending?.patch, ...patch } };
  setSaveStatus(id, 'salvando…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 600);
}

async function flushSave() {
  clearTimeout(saveTimer);
  if (!pending) return;
  const { id, patch } = pending;
  pending = null;
  try {
    const updated = await api('PATCH', `/photos/${id}`, patch);
    const p = photoById(id);
    if (p) Object.assign(p, updated);
    updateCard(id);
    setSaveStatus(id, pending ? 'salvando…' : 'salvo ✓');
  } catch (err) {
    setSaveStatus(id, 'não salvou');
    fail(err);
  }
}

async function savePhoto(id, patch) {
  const updated = await api('PATCH', `/photos/${id}`, patch);
  Object.assign(photoById(id), updated);
  render();
  setSaveStatus(id, 'salvo ✓');
}

async function deletePhoto(id) {
  const p = photoById(id);
  const ok = confirm(`Excluir “${p.title || p.original.name}”?\n\nA foto e o original guardado no painel serão apagados. Não dá para desfazer.`);
  if (!ok) return;
  if (pending?.id === id) {
    clearTimeout(saveTimer);
    pending = null;
  }
  await api('DELETE', `/photos/${id}`);
  state.db.photos = state.db.photos.filter((x) => x.id !== id);
  state.selectedId = null;
  render();
  toast('Foto excluída.');
}

// ---------- ordem ----------

async function setOrder(ids) {
  const byId = new Map(state.db.photos.map((p) => [p.id, p]));
  state.db.photos = ids.map((id) => byId.get(id));
  render();
  try {
    await api('PUT', '/order', { ids });
  } catch (err) {
    fail(err);
    await reload();
  }
}

// Reordena só as fotos da lista atual, mantendo as outras onde estão.
function applySubsetOrder(subsetIds) {
  const inSubset = new Set(subsetIds);
  const queue = [...subsetIds];
  return setOrder(state.db.photos.map((p) => (inSubset.has(p.id) ? queue.shift() : p.id)));
}

let dragging = null;
const grid = $('grid');

grid.addEventListener('dragstart', (e) => {
  const item = e.target.closest('.card');
  if (!item) return;
  flushSave();
  dragging = { id: item.dataset.id, node: item, moved: false, toAlbum: false };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', item.dataset.id);
  requestAnimationFrame(() => item.classList.add('is-dragging'));
});

grid.addEventListener('dragover', (e) => {
  if (!dragging) return;
  e.preventDefault();
  const over = e.target.closest('.card');
  if (!over || over === dragging.node) return;
  const rect = over.getBoundingClientRect();
  const after = e.clientX > rect.left + rect.width / 2;
  if ((after ? over.nextElementSibling : over.previousElementSibling) === dragging.node) return;
  over[after ? 'after' : 'before'](dragging.node);
  dragging.moved = true;
});

grid.addEventListener('drop', (e) => {
  if (dragging) e.preventDefault();
});

grid.addEventListener('dragend', () => {
  if (!dragging) return;
  const { node, moved, toAlbum } = dragging;
  dragging = null;
  node.classList.remove('is-dragging');
  if (toAlbum) return; // savePhoto redesenha a grade
  if (moved) applySubsetOrder([...grid.children].map((n) => n.dataset.id)).catch(fail);
});

$('sort-date').addEventListener(
  'click',
  safe(async () => {
    const ok = confirm('Ordenar as fotos desta lista da mais recente para a mais antiga, pela data em que foram tiradas?');
    if (!ok) return;
    const date = (p) => p.exif?.takenAt ?? '';
    const sorted = [...viewPhotos()].sort((a, b) => date(b).localeCompare(date(a)));
    await applySubsetOrder(sorted.map((p) => p.id));
    toast('Ordem atualizada.');
  }),
);

// ---------- álbuns ----------

async function createAlbum(name) {
  const album = await api('POST', '/albums', { name });
  state.db.albums.push(album);
  setView(album.id); // as próximas fotos enviadas já vão para ele
  toast(`Álbum “${album.name}” criado.`);
}

async function renameAlbum(id) {
  const album = albumById(id);
  const name = prompt('Novo nome do álbum:', album.name);
  if (!name || name.trim() === album.name) return;
  Object.assign(album, await api('PATCH', `/albums/${id}`, { name }));
  render();
}

async function deleteAlbum(id) {
  const album = albumById(id);
  const count = state.db.photos.filter((p) => p.album === id).length;
  const extra = count ? `\n\n${plural(count, 'foto continua', 'fotos continuam')} no painel, em “Sem álbum”.` : '';
  if (!confirm(`Excluir o álbum “${album.name}”?${extra}`)) return;
  await api('DELETE', `/albums/${id}`);
  state.db.albums = state.db.albums.filter((a) => a.id !== id);
  for (const p of state.db.photos) if (p.album === id) p.album = null;
  render();
}

async function moveAlbum(index, delta) {
  const albums = [...state.db.albums];
  const [album] = albums.splice(index, 1);
  albums.splice(index + delta, 0, album);
  state.db.albums = albums;
  render();
  try {
    await api('PUT', '/albums/order', { ids: albums.map((a) => a.id) });
  } catch (err) {
    fail(err);
    await reload();
  }
}

$('album-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = e.target.querySelector('input');
  createAlbum(input.value)
    .then(() => {
      input.value = '';
    })
    .catch(fail);
});

// ---------- envio de fotos ----------

let uploading = 0;
const isImage = (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|tiff?|avif|heic|heif)$/i.test(f.name);
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');

$('file-input').addEventListener('change', (e) => {
  uploadFiles([...e.target.files]).catch(fail);
  e.target.value = '';
});

window.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  document.body.classList.add('is-dropping');
});
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('is-dropping');
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  document.body.classList.remove('is-dropping');
  uploadFiles([...e.dataTransfer.files]).catch(fail);
});

async function uploadFiles(files) {
  const images = files.filter(isImage);
  if (!images.length) {
    toast('Nenhuma imagem entre os arquivos.', true);
    return;
  }
  const album = state.view === '*' ? '' : state.view;
  const rows = images.map((f) => uploadRow(f.name));
  $('uploads').append(...rows.map((r) => r.node));

  const added = [];
  let next = 0;
  const worker = async () => {
    while (next < images.length) {
      const i = next++;
      try {
        const photo = await sendFile(images[i], album, rows[i]);
        rows[i].done();
        added.push({ i, photo });
        state.db.photos.unshift(photo); // o servidor também coloca no início
        renderAlbums();
        renderGrid();
      } catch (err) {
        rows[i].fail(err.message);
      }
    }
  };

  uploading++;
  try {
    await Promise.all([worker(), worker()]);
  } finally {
    uploading--;
  }
  if (!added.length) return;

  // Deixa o lote no topo, na mesma ordem em que os arquivos foram escolhidos.
  added.sort((a, b) => a.i - b.i);
  const newIds = added.map((a) => a.photo.id);
  const isNew = new Set(newIds);
  await setOrder([...newIds, ...state.db.photos.filter((p) => !isNew.has(p.id)).map((p) => p.id)]);
  toast(`${plural(added.length, 'foto adicionada', 'fotos adicionadas')}.`);
  setTimeout(() => rows.filter((r) => r.ok).forEach((r) => r.node.remove()), 2500);
}

function uploadRow(name) {
  const bar = el('span');
  const status = el('span', { class: 'upload-status' }, 'na fila');
  const node = el('li', { class: 'upload' }, el('span', { class: 'upload-name', title: name }, name), status, el('div', { class: 'upload-bar' }, bar));
  return {
    node,
    ok: false,
    progress(fraction) {
      const pct = Math.round(fraction * 100);
      bar.style.width = `${pct}%`;
      status.textContent = `enviando ${pct}%`;
    },
    processing() {
      node.classList.add('is-processing');
      status.textContent = 'processando…';
    },
    done() {
      this.ok = true;
      node.classList.remove('is-processing');
      node.classList.add('is-done');
      bar.style.width = '100%';
      status.textContent = 'pronto ✓';
    },
    fail(message) {
      node.classList.remove('is-processing');
      node.classList.add('is-error');
      status.textContent = `${name}: ${message} (clique para dispensar)`;
      node.addEventListener('click', () => node.remove(), { once: true });
    },
  };
}

function sendFile(file, album, row) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('name', file.name);
    form.append('album', album);
    form.append('photo', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/photos');
    xhr.setRequestHeader('x-fotos-admin', '1');
    xhr.responseType = 'json';
    xhr.upload.addEventListener('progress', (e) => e.lengthComputable && row.progress(e.loaded / e.total));
    xhr.upload.addEventListener('load', () => row.processing());
    xhr.addEventListener('load', () =>
      xhr.status < 300 ? resolve(xhr.response) : reject(new Error(xhr.response?.error ?? `Erro ${xhr.status}`)),
    );
    xhr.addEventListener('error', () => reject(new Error('Sem conexão com o painel. O servidor está rodando?')));
    xhr.send(form);
  });
}

// ---------- configurações ----------

const SITE_FIELDS = ['title', 'tagline', 'about', 'email', 'instagram', 'website', 'spotify'];

$('open-settings').addEventListener('click', () => {
  const form = $('settings-form');
  for (const key of SITE_FIELDS) form.elements.namedItem(key).value = state.db.site[key] ?? '';
  form.elements.namedItem('firebaseProject').value = state.db.settings.firebaseProject ?? '';
  $('settings-error').hidden = true;
  $('settings').showModal();
});

$('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const value = (key) => form.elements.namedItem(key).value;
  try {
    state.db.site = await api('PATCH', '/site', Object.fromEntries(SITE_FIELDS.map((k) => [k, value(k)])));
    state.db.settings = await api('PATCH', '/settings', { firebaseProject: value('firebaseProject') });
    $('settings').close();
    render();
    toast('Configurações salvas.');
  } catch (err) {
    $('settings-error').textContent = err.message;
    $('settings-error').hidden = false;
  }
});

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

// ---------- publicar ----------

$('open-publish').addEventListener('click', () => {
  const project = state.db.settings.firebaseProject;
  const run = $('publish-run');
  const log = $('publish-log');
  log.hidden = true;
  log.textContent = '';
  if (!project) {
    $('publish-intro').replaceChildren(
      el('p', {}, 'Para publicar de graça no Firebase Hosting (Google Cloud):'),
      el(
        'ol',
        {},
        el('li', {}, 'Crie um projeto em ', el('a', { href: 'https://console.firebase.google.com', target: '_blank', rel: 'noopener' }, 'console.firebase.google.com'), ' (plano Spark, sem cartão).'),
        el('li', {}, 'Num terminal, nesta pasta, rode ', el('code', {}, 'npm run login'), ' uma vez.'),
        el('li', {}, 'Cole o ID do projeto em Configurações.'),
      ),
    );
    run.textContent = 'Abrir configurações';
    run.onclick = () => {
      $('publish').close();
      $('open-settings').click();
    };
  } else {
    const url = `https://${project}.web.app`;
    $('publish-intro').replaceChildren(
      el('p', {}, 'Envia a pasta ', el('code', {}, 'site/'), ' para ', el('a', { href: url, target: '_blank', rel: 'noopener' }, url), '. Fotos ocultas não sobem.'),
      el('p', { class: 'hint' }, 'Na primeira vez, rode ', el('code', {}, 'npm run login'), ' num terminal antes.'),
    );
    run.textContent = 'Publicar agora';
    run.onclick = safe(publish);
  }
  $('publish').showModal();
});

async function publish() {
  await flushSave();
  const run = $('publish-run');
  const log = $('publish-log');
  run.disabled = true;
  log.hidden = false;
  log.textContent = '';
  const append = (text) => {
    log.textContent += text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
    log.scrollTop = log.scrollHeight;
  };
  try {
    const res = await fetch('/api/publish', { method: 'POST', headers: { 'x-fotos-admin': '1' } });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? `Erro ${res.status}`);
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      append(value);
    }
  } catch (err) {
    append(`\n${err.message}\n`);
  } finally {
    run.disabled = false;
  }
}

// ---------- geral ----------

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.selectedId && !document.querySelector('dialog[open]')) select(null);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushSave();
});
window.addEventListener('beforeunload', (e) => {
  if (pending || uploading) e.preventDefault();
});

try {
  await reload();
} catch {
  document.querySelector('.layout').replaceChildren(
    el('p', { class: 'empty' }, 'O painel não conseguiu falar com o servidor. Ele está rodando? (npm start)'),
  );
}
