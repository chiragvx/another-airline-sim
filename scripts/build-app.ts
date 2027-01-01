/** Packs the whole game into one page, airline-game.html, that opens with a double-click. The same page goes to public/index.html for web hosts such as Vercel. Needs `npm install` once. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (p: string) => fileURLToPath(new URL('../' + p, import.meta.url)), read = (p: string) => readFileSync(at(p), 'utf8');
const pack = async (file: string, define: Record<string, string> = {}) => (await build({ entryPoints: [at(file)], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8', define })).outputFiles[0].text;
const worker = await pack('app/worker.ts'), main = await pack('app/main.ts', { WORKER_CODE: JSON.stringify(worker) });
// A closing tag inside the packed text would end the script early.
const safe = (s: string) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--'), data = (p: string) => read(p).replace(/</g, '\\u003c');
const page = read('app/index.html').replace('/*WORLD*/', () => data('data/world.json')).replace('/*SHAPES*/', () => data('data/map.json')).replace('/*MAIN*/', () => safe(main));
writeFileSync(at('airline-game.html'), page);
mkdirSync(at('public'), { recursive: true }); writeFileSync(at('public/index.html'), page);
console.log(`airline-game.html, ${(page.length / 1e6).toFixed(2)} MB`);
