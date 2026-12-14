import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));
const target = join(root, 'public', 'tesseract');
const coreTarget = join(target, 'core');

const tesseractDist = dirname(require.resolve('tesseract.js/dist/worker.min.js'));
const coreDir = dirname(require.resolve('tesseract.js-core/package.json'));
const langDir = dirname(require.resolve('@tesseract.js-data/eng/package.json'));

await mkdir(coreTarget, { recursive: true });
await copyFile(join(tesseractDist, 'worker.min.js'), join(target, 'worker.min.js'));
for (const name of await readdir(coreDir)) {
  if (/^tesseract-core.*\.(js|wasm)$/.test(name)) await copyFile(join(coreDir, name), join(coreTarget, name));
}
await copyFile(join(langDir, '4.0.0_best_int', 'eng.traineddata.gz'), join(target, 'eng.traineddata.gz'));
console.log(`OCR assets copied to ${target}`);

const wasmDir = join(dirname(require.resolve('pdfjs-dist/package.json')), 'wasm');
const wasmTarget = join(root, 'public', 'pdfjs', 'wasm');
await mkdir(wasmTarget, { recursive: true });
for (const name of await readdir(wasmDir)) {
  if (/^(jbig2|openjpeg|qcms)/.test(name) || /^LICENSE_.*(JBIG2|OPENJPEG|QCMS)$/.test(name)) await copyFile(join(wasmDir, name), join(wasmTarget, name));
}
console.log(`PDF image decoders copied to ${wasmTarget}`);
