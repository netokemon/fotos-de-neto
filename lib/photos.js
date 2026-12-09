// Recebe uma foto enviada, lê os metadados EXIF e gera as versões para a web.
//
// As versões publicadas são WebP re-codificadas pelo sharp, que descarta todo o
// EXIF do arquivo. Os metadados que o site mostra vêm só do que guardamos aqui.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import exifr from 'exifr';
import { PATHS, HttpError } from './store.js';

const THUMB_WIDTH = 800; // grade: coluna de ~380px em tela 2x
const LARGE_EDGE = 2048; // visualização ampliada

const files = (photo) => [
  path.join(PATHS.thumbs, `${photo.id}.webp`),
  path.join(PATHS.large, `${photo.id}.webp`),
  ...(photo.original?.file ? [path.join(PATHS.originals, photo.original.file)] : []),
];

export async function importPhoto(buffer, originalName) {
  let meta;
  try {
    meta = await sharp(buffer).metadata();
  } catch {
    throw new HttpError(415, `Não consegui ler "${originalName}". Envie JPEG, PNG, WebP, TIFF ou AVIF.`);
  }
  if (meta.format === 'heif' && meta.compression !== 'av1') {
    throw new HttpError(415, `"${originalName}" está em HEIC (iPhone), formato que não consigo converter. Exporte como JPEG e envie de novo.`);
  }

  const id = crypto.randomBytes(5).toString('hex');
  const [thumbPath, largePath] = files({ id });
  const pipeline = () => sharp(buffer, { failOn: 'none' }).rotate(); // .rotate() aplica a orientação do EXIF

  try {
    const [, large] = await Promise.all([
      pipeline().resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 78 }).toFile(thumbPath),
      pipeline()
        .resize({ width: LARGE_EDGE, height: LARGE_EDGE, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 84 })
        .toFile(largePath),
    ]);

    const { dominant } = await sharp(thumbPath).stats();
    const ext = path.extname(originalName).toLowerCase().replace(/[^.a-z0-9]/g, '') || `.${meta.format}`;
    const originalFile = `${id}${ext}`;
    await fs.writeFile(path.join(PATHS.originals, originalFile), buffer);

    const rotated = (meta.orientation ?? 1) >= 5;
    return {
      id,
      title: '',
      description: '',
      album: null,
      hidden: false,
      showLocation: false,
      width: large.width,
      height: large.height,
      color: `#${[dominant.r, dominant.g, dominant.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`,
      exif: await readExif(buffer),
      gps: await readGps(buffer),
      original: {
        name: originalName,
        file: originalFile,
        bytes: buffer.length,
        format: meta.format,
        width: rotated ? meta.height : meta.width,
        height: rotated ? meta.width : meta.height,
      },
      addedAt: new Date().toISOString(),
    };
  } catch (err) {
    await removePhotoFiles({ id });
    throw err;
  }
}

export async function removePhotoFiles(photo) {
  await Promise.all(files(photo).map((file) => fs.rm(file, { force: true })));
}

async function readExif(buffer) {
  let raw;
  try {
    raw = await exifr.parse(buffer, {
      tiff: true,
      ifd0: true,
      exif: true,
      gps: false,
      xmp: false,
      icc: false,
      iptc: false,
      translateValues: false, // números crus; o site traduz para português
      reviveValues: false, // datas como texto, sem conversão de fuso
    });
  } catch {
    raw = null;
  }
  raw ??= {};

  const text = (v) => (typeof v === 'string' ? v.replace(/\0/g, '').trim() || undefined : undefined);
  const num = (v) => {
    const n = Array.isArray(v) ? v[0] : v;
    return typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 1e6) / 1e6 : undefined;
  };
  const int = (v) => (Number.isInteger(v) ? v : undefined);

  const exif = {
    make: text(raw.Make),
    model: text(raw.Model),
    lens: text(raw.LensModel) ?? text(raw.Lens),
    focal: num(raw.FocalLength),
    focal35: num(raw.FocalLengthIn35mmFormat),
    fnumber: num(raw.FNumber) ?? apexToFNumber(num(raw.ApertureValue)),
    exposure: num(raw.ExposureTime),
    iso: num(raw.ISO) ?? num(raw.ISOSpeedRatings),
    ev: num(raw.ExposureCompensation) ?? num(raw.ExposureBiasValue),
    program: int(raw.ExposureProgram),
    metering: int(raw.MeteringMode),
    wb: int(raw.WhiteBalance),
    flash: int(raw.Flash),
    takenAt: exifDate(raw.DateTimeOriginal ?? raw.CreateDate ?? raw.DateTime),
    software: text(raw.Software),
  };
  return Object.fromEntries(Object.entries(exif).filter(([, v]) => v !== undefined));
}

function apexToFNumber(apex) {
  return apex === undefined ? undefined : Math.round(Math.SQRT2 ** apex * 10) / 10;
}

// "2024:03:12 18:42:10" -> "2024-03-12T18:42:10" (hora local da câmera, sem fuso)
function exifDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 19);
  const m = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(value ?? ''));
  if (!m || m[1] === '0000') return undefined;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}`;
}

async function readGps(buffer) {
  try {
    const gps = await exifr.gps(buffer);
    const { latitude: lat, longitude: lng } = gps ?? {};
    if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
      return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
    }
  } catch {
    // sem GPS
  }
  return null;
}
