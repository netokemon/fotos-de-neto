// Banco de dados em arquivo JSON.
//
// content/db.json  -> privado: tudo, inclusive GPS e nome original dos arquivos.
// site/data.json   -> público: gerado a cada alteração, só com o que o site mostra.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const PATHS = {
  site: path.join(ROOT, 'site'),
  thumbs: path.join(ROOT, 'site', 'photos', 'thumb'),
  large: path.join(ROOT, 'site', 'photos', 'large'),
  publicData: path.join(ROOT, 'site', 'data.json'),
  originals: path.join(ROOT, 'content', 'originals'),
  db: path.join(ROOT, 'content', 'db.json'),
};

const DEFAULTS = {
  site: { title: 'Fotos de Neto', tagline: '', about: '', email: '', instagram: '', website: '', spotify: '' },
  settings: { firebaseProject: '' },
  albums: [],
  photos: [],
};

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let db;
let queue = Promise.resolve();

export async function init() {
  for (const dir of [PATHS.thumbs, PATHS.large, PATHS.originals]) {
    await fs.mkdir(dir, { recursive: true });
  }
  let saved = {};
  try {
    saved = JSON.parse(await fs.readFile(PATHS.db, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`Não consegui ler ${PATHS.db}: ${err.message}`);
  }
  db = {
    site: { ...DEFAULTS.site, ...saved.site },
    settings: { ...DEFAULTS.settings, ...saved.settings },
    albums: saved.albums ?? [],
    photos: saved.photos ?? [],
  };
  await persist();
}

export const getDb = () => db;

// Executa uma alteração por vez e grava os dois arquivos no fim.
// Valide tudo antes de mexer em `db`: se a função lançar erro no meio, nada é gravado.
export function mutate(fn) {
  const run = queue.then(async () => {
    const result = await fn(db);
    await persist();
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

async function persist() {
  await writeJson(PATHS.db, db);
  await writeJson(PATHS.publicData, publicData(db));
}

async function writeJson(file, data) {
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`);
  // No Windows o antivírus às vezes segura o arquivo por alguns milissegundos.
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(tmp, file);
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((resolve) => setTimeout(resolve, 60 * (attempt + 1)));
    }
  }
}

export function publicData(source) {
  const photos = source.photos.filter((p) => !p.hidden);
  const used = new Set(photos.map((p) => p.album));
  return {
    site: source.site,
    albums: source.albums.filter((a) => used.has(a.id)).map(({ id, name }) => ({ id, name })),
    photos: photos.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      album: p.album,
      width: p.width,
      height: p.height,
      color: p.color,
      exif: p.exif,
      original: { width: p.original.width, height: p.original.height },
      ...(p.showLocation && p.gps ? { gps: p.gps } : {}),
    })),
  };
}

export function slugify(name) {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'album';
}
