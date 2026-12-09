// npm run deploy              -> usa o ID salvo em Configurações no painel
// npm run deploy -- meu-id    -> usa o ID informado
import fs from 'node:fs/promises';
import { PATHS } from '../lib/store.js';
import { deploy } from '../lib/deploy.js';

let db = {};
try {
  db = JSON.parse(await fs.readFile(PATHS.db, 'utf8'));
} catch {
  // ainda não existe: tudo bem se o ID vier pela linha de comando
}

const project = process.argv[2] || db.settings?.firebaseProject;
if (!project) {
  console.error('Informe o ID do projeto Firebase: salve em Configurações no painel ou rode "npm run deploy -- seu-projeto-id".');
  process.exit(1);
}

try {
  const hidden = (db.photos ?? []).filter((p) => p.hidden).map((p) => p.id);
  const code = await deploy(project, hidden, (text) => process.stdout.write(text));
  if (code === 0) console.log(`\n✔ Site publicado em https://${project}.web.app`);
  process.exit(code);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
