// Publica a pasta site/ no Firebase Hosting usando a CLI oficial (firebase-tools via npx).
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, HttpError } from './store.js';

// Regra de IDs de projeto do Google Cloud: 6 a 30 caracteres, minúsculas, números e hífens.
export const PROJECT_ID = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

const BASE_IGNORE = ['firebase.json', '**/.*', '**/*.tmp', '**/node_modules/**'];

/**
 * @param {string} projectId  ID do projeto Firebase
 * @param {string[]} hiddenIds fotos ocultas: os arquivos delas não sobem
 * @param {(text: string) => void} onOutput
 * @returns {Promise<number>} código de saída da CLI
 */
export async function deploy(projectId, hiddenIds, onOutput) {
  if (!PROJECT_ID.test(projectId)) {
    throw new HttpError(400, `"${projectId}" não parece um ID de projeto Firebase válido.`);
  }

  const configPath = path.join(ROOT, 'firebase.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  config.hosting.ignore = [...BASE_IGNORE, ...hiddenIds.map((id) => `photos/*/${id}.webp`)];
  await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);

  // O ID foi validado acima, então a linha de comando não tem nada vindo do usuário sem checagem.
  const command = `npx --yes firebase-tools deploy --only hosting --project ${projectId} --non-interactive`;
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd: ROOT,
      shell: true,
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    child.stdout.on('data', (chunk) => onOutput(chunk.toString()));
    child.stderr.on('data', (chunk) => onOutput(chunk.toString()));
    child.on('error', (err) => {
      onOutput(`\nNão consegui rodar o npx: ${err.message}\n`);
      resolve(-1);
    });
    child.on('close', (code) => resolve(code ?? -1));
  });
}
