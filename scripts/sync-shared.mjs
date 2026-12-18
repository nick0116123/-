import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const sharedDir = join(rootDir, 'shared');
const extLibDir = join(rootDir, 'extension', 'lib');

mkdirSync(extLibDir, { recursive: true });

for (const file of readdirSync(sharedDir)) {
  if (file.endsWith('.js')) {
    copyFileSync(join(sharedDir, file), join(extLibDir, file));
  }
}

console.log('Synced shared/*.js -> extension/lib/');
