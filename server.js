// Painel local do "Fotos de Neto".
//
// Roda só no seu computador (127.0.0.1). Serve:
//   /        -> prévia do site, exatamente a pasta que será publicada
//   /admin   -> painel para enviar e organizar as fotos
//   /api/... -> usado pelo painel
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import * as store from './lib/store.js';
import { PATHS, ROOT, HttpError } from './lib/store.js';
import { importPhoto, removePhotoFiles } from './lib/photos.js';
import { deploy, PROJECT_ID } from './lib/deploy.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1';
const MAX_FILE_MB = 80;

await store.init();

const app = express();
const noCache = { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') };
app.use('/admin', express.static(path.join(ROOT, 'admin'), noCache));
app.use(express.static(PATHS.site, noCache));

const api = express.Router();
app.use('/api', api);

// Proteção do painel: só aceita chamadas feitas pelo próprio painel em localhost.
// O cabeçalho extra impede que outro site aberto no navegador dispare ações aqui.
api.use((req, res, next) => {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)) {
    throw new HttpError(403, 'O painel só aceita acesso por localhost.');
  }
  if (req.method !== 'GET' && req.get('x-fotos-admin') !== '1') {
    throw new HttpError(403, 'Requisição recusada.');
  }
  next();
});
api.use(express.json({ limit: '200kb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_MB * 1024 * 1024, files: 1 },
});

const findPhoto = (db, id) => {
  const photo = db.photos.find((p) => p.id === id);
  if (!photo) throw new HttpError(404, 'Foto não encontrada.');
  return photo;
};
const findAlbum = (db, id) => {
  const album = db.albums.find((a) => a.id === id);
  if (!album) throw new HttpError(404, 'Álbum não encontrado.');
  return album;
};
const text = (value, max) => String(value ?? '').slice(0, max);
const albumName = (value) => {
  const name = text(value, 60).trim();
  if (!name) throw new HttpError(400, 'Dê um nome ao álbum.');
  return name;
};
const sameIds = (ids, items) =>
  Array.isArray(ids) &&
  ids.length === items.length &&
  new Set(ids).size === ids.length &&
  items.every((item) => ids.includes(item.id));

api.get('/db', (req, res) => {
  res.json(store.getDb());
});

// ---------- fotos ----------

api.post('/photos', upload.single('photo'), async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Nenhum arquivo recebido.');
  const name = text(req.body.name || req.file.originalname, 200);
  const photo = await importPhoto(req.file.buffer, name);
  const saved = await store.mutate((db) => {
    const album = req.body.album || null;
    photo.album = album && db.albums.some((a) => a.id === album) ? album : null;
    db.photos.unshift(photo);
    return photo;
  });
  res.status(201).json(saved);
});

api.patch('/photos/:id', async (req, res) => {
  const body = req.body ?? {};
  const photo = await store.mutate((db) => {
    const p = findPhoto(db, req.params.id);
    if ('album' in body && body.album) findAlbum(db, body.album);
    if ('title' in body) p.title = text(body.title, 200);
    if ('description' in body) p.description = text(body.description, 4000);
    if ('album' in body) p.album = body.album || null;
    if ('hidden' in body) p.hidden = Boolean(body.hidden);
    if ('showLocation' in body) p.showLocation = Boolean(body.showLocation);
    return p;
  });
  res.json(photo);
});

api.delete('/photos/:id', async (req, res) => {
  const photo = await store.mutate((db) => {
    const p = findPhoto(db, req.params.id);
    db.photos.splice(db.photos.indexOf(p), 1);
    return p;
  });
  await removePhotoFiles(photo);
  res.status(204).end();
});

api.put('/order', async (req, res) => {
  const { ids } = req.body ?? {};
  await store.mutate((db) => {
    if (!sameIds(ids, db.photos)) throw new HttpError(409, 'A lista de fotos mudou. Recarregue a página.');
    const byId = new Map(db.photos.map((p) => [p.id, p]));
    db.photos = ids.map((id) => byId.get(id));
  });
  res.status(204).end();
});

// ---------- álbuns ----------

api.post('/albums', async (req, res) => {
  const name = albumName(req.body?.name);
  const album = await store.mutate((db) => {
    const base = store.slugify(name);
    let id = base;
    for (let n = 2; db.albums.some((a) => a.id === id); n++) id = `${base}-${n}`;
    const created = { id, name };
    db.albums.push(created);
    return created;
  });
  res.status(201).json(album);
});

api.patch('/albums/:id', async (req, res) => {
  const name = albumName(req.body?.name);
  const album = await store.mutate((db) => {
    const a = findAlbum(db, req.params.id);
    a.name = name; // o id (usado nos links) continua o mesmo
    return a;
  });
  res.json(album);
});

api.delete('/albums/:id', async (req, res) => {
  await store.mutate((db) => {
    const a = findAlbum(db, req.params.id);
    db.albums.splice(db.albums.indexOf(a), 1);
    for (const p of db.photos) if (p.album === a.id) p.album = null;
  });
  res.status(204).end();
});

api.put('/albums/order', async (req, res) => {
  const { ids } = req.body ?? {};
  await store.mutate((db) => {
    if (!sameIds(ids, db.albums)) throw new HttpError(409, 'A lista de álbuns mudou. Recarregue a página.');
    const byId = new Map(db.albums.map((a) => [a.id, a]));
    db.albums = ids.map((id) => byId.get(id));
  });
  res.status(204).end();
});

// ---------- configurações ----------

// Aceita o link, o URI (spotify:album:...) ou o código <iframe> que o Spotify gera,
// e guarda só o link limpo. O site monta o player a partir dele: nenhum HTML colado vai para a página.
const SPOTIFY = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?|spotify:)(album|playlist|track|artist|show|episode)[/:]([A-Za-z0-9]{22})/;
function spotifyLink(value) {
  const input = text(value, 2000).trim();
  if (!input) return '';
  const match = SPOTIFY.exec(input);
  if (!match) {
    throw new HttpError(400, 'Não reconheci o Spotify. Cole o link (Compartilhar → Copiar link) ou o código de incorporação.');
  }
  return `https://open.spotify.com/${match[1]}/${match[2]}`;
}

api.patch('/site', async (req, res) => {
  const body = req.body ?? {};
  const limits = { title: 80, tagline: 160, about: 6000, email: 120, instagram: 120, website: 300 };
  const spotify = 'spotify' in body ? spotifyLink(body.spotify) : undefined;
  const site = await store.mutate((db) => {
    for (const [key, max] of Object.entries(limits)) {
      if (key in body) db.site[key] = text(body[key], max).trim();
    }
    if (spotify !== undefined) db.site.spotify = spotify;
    if (!db.site.title) db.site.title = 'Fotos de Neto';
    return db.site;
  });
  res.json(site);
});

api.patch('/settings', async (req, res) => {
  const project = text(req.body?.firebaseProject, 40).trim().toLowerCase();
  if (project && !PROJECT_ID.test(project)) {
    throw new HttpError(400, 'ID inválido. Use o "ID do projeto" do Firebase (ex.: fotos-de-neto-a1b2c).');
  }
  const settings = await store.mutate((db) => {
    db.settings.firebaseProject = project;
    return db.settings;
  });
  res.json(settings);
});

// ---------- publicar ----------

let publishing = false;
api.post('/publish', async (req, res) => {
  const db = store.getDb();
  const project = db.settings.firebaseProject;
  if (!project) throw new HttpError(400, 'Defina o ID do projeto Firebase em Configurações antes de publicar.');
  if (publishing) throw new HttpError(409, 'Já existe uma publicação em andamento.');

  publishing = true;
  res.type('text/plain; charset=utf-8').setHeader('Cache-Control', 'no-cache');
  res.write(`Publicando a pasta site/ no projeto "${project}"...\n\n`);
  try {
    const hidden = db.photos.filter((p) => p.hidden).map((p) => p.id);
    const code = await deploy(project, hidden, (chunk) => res.write(chunk));
    res.end(
      code === 0
        ? `\n✔ Pronto! Seu site está em https://${project}.web.app\n`
        : `\n✖ A publicação falhou (código ${code}).\nSe for a primeira vez, rode "npm run login" num terminal e tente de novo.\n`,
    );
  } catch (err) {
    res.end(`\n✖ ${err.message}\n`);
  } finally {
    publishing = false;
  }
});

// ---------- erros ----------

app.use((err, req, res, next) => {
  let status = err.status ?? 500;
  let message = err.message;
  if (err instanceof multer.MulterError) {
    status = 400;
    if (err.code === 'LIMIT_FILE_SIZE') message = `Arquivo maior que ${MAX_FILE_MB} MB.`;
  }
  if (status >= 500) console.error(err);
  if (res.headersSent) return res.end();
  res.status(status).json({ error: status >= 500 ? `Erro interno: ${message}` : message });
});

app.listen(PORT, HOST, () => {
  console.log(`\n  Fotos de Neto\n`);
  console.log(`  Painel:  http://localhost:${PORT}/admin`);
  console.log(`  Site:    http://localhost:${PORT}/\n`);
  console.log('  (Ctrl+C para parar)\n');
});
