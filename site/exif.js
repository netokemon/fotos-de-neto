// Transforma os metadados guardados de uma foto em linhas legíveis em português.
// Usado pelo site e pelo painel.

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const PROGRAMS = {
  1: 'Manual',
  2: 'Automático (programa)',
  3: 'Prioridade de abertura',
  4: 'Prioridade de obturador',
  5: 'Criativo',
  6: 'Ação',
  7: 'Retrato',
  8: 'Paisagem',
};
const METERING = { 1: 'Média', 2: 'Ponderada ao centro', 3: 'Pontual', 4: 'Multipontual', 5: 'Matricial', 6: 'Parcial' };
const WHITE_BALANCE = { 0: 'Automático', 1: 'Manual' };

const short = (n) => String(Number(n.toFixed(1)));

function brand(make) {
  const clean = make.replace(/\s+(corporation|corp\.?|co\.?,?\s*ltd\.?|imaging.*|optical.*)$/i, '').trim();
  return clean.length > 3 && clean === clean.toUpperCase() ? clean[0] + clean.slice(1).toLowerCase() : clean;
}

export function cameraName({ make, model } = {}) {
  if (!model) return make ? brand(make) : '';
  if (!make) return model;
  const first = make.split(/\s+/)[0].toLowerCase();
  return model.toLowerCase().startsWith(first) ? model : `${brand(make)} ${model}`;
}

export function shutter(seconds) {
  if (!seconds) return '';
  if (seconds >= 1) return `${short(seconds)} s`;
  const inverse = 1 / seconds;
  return `1/${inverse < 10 ? short(inverse) : Math.round(inverse)} s`;
}

export function takenAt(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value ?? '');
  if (!m) return '';
  const [, y, mo, d, h, mi] = m;
  return `${Number(d)} ${MONTHS[Number(mo) - 1]} ${y}${h ? ` · ${h}:${mi}` : ''}`;
}

/** @returns {{label: string, value: string, href?: string}[]} */
export function metadataRows(photo) {
  const e = photo.exif ?? {};
  const rows = [];
  const add = (label, value, href) => value && rows.push({ label, value, href });

  add('Câmera', cameraName(e));
  add('Lente', e.lens);
  if (e.focal) {
    const equiv = e.focal35 && Math.round(e.focal35) !== Math.round(e.focal) ? ` (equiv. ${Math.round(e.focal35)} mm)` : '';
    add('Distância focal', `${short(e.focal)} mm${equiv}`);
  }
  if (e.fnumber) add('Abertura', `ƒ/${short(e.fnumber)}`);
  add('Exposição', shutter(e.exposure));
  if (e.iso) add('ISO', String(e.iso));
  if (e.ev) add('Compensação', `${e.ev > 0 ? '+' : '−'}${short(Math.abs(e.ev))} EV`);
  add('Modo', PROGRAMS[e.program]);
  add('Medição', METERING[e.metering]);
  add('Balanço de branco', WHITE_BALANCE[e.wb]);
  if (Number.isInteger(e.flash)) add('Flash', e.flash & 1 ? 'Disparado' : 'Não disparado');
  add('Data', takenAt(e.takenAt));
  const o = photo.original;
  if (o?.width) add('Original', `${o.width} × ${o.height} px · ${short((o.width * o.height) / 1e6)} MP`);
  add('Software', e.software);
  if (photo.gps) {
    const { lat, lng } = photo.gps;
    add('Local', `${lat.toFixed(4)}, ${lng.toFixed(4)}`, `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=14/${lat}/${lng}`);
  }
  return rows;
}
