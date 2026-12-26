/*
 * Aperçu autonome de l'éditeur, sans serveur : node scripts/preview/build.mjs <dossier de sortie>
 * Une page et ses fichiers, en chemins relatifs, à ouvrir depuis n'importe quel hébergement statique.
 * Avec --seul : tout tient dans index.html, à ouvrir sans hébergement. Avec --max : démarre en My Park Max.
 */
import { copyFileSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { reserveOf } from '../reserve-of.mjs';

const seul = process.argv.includes('--seul');
const out = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist-apercu');
process.env.VITE_APERCU = process.argv.includes('--max') ? 'max' : '1';
await build({ configFile: false, base: './', logLevel: 'warn', plugins: [reserveOf()], build: { outDir: out, emptyOutDir: true, chunkSizeWarningLimit: 1500, rollupOptions: { input: resolve('index.html'), output: { inlineDynamicImports: seul } } } });

for (const f of readdirSync(join(out, 'assets')).filter((f) => f.endsWith('.js'))) {
  const p = join(out, 'assets', f);
  writeFileSync(p, readFileSync(p, 'utf8').replace(/(["'`(]|src=")\/(people|sounds|start|publics|modules)\//g, '$1./$2/'));
}
for (const dir of ['people', 'sounds'])
  for (const f of readdirSync(join(out, dir)).filter((f) => /\.(bin|mp3)$/.test(f))) {
    const p = join(out, dir, f);
    writeFileSync(`${p}.json`, JSON.stringify({ data: readFileSync(p).toString('base64') }));
    unlinkSync(p);
  }
copyFileSync(new URL('./apercu.js', import.meta.url), join(out, 'apercu.js'));
const page = join(out, 'index.html');
writeFileSync(
  page,
  readFileSync(page, 'utf8')
    .replace('</title>', '</title>\n    <meta name="claude:search" content="Éditeur 3D de parcs aquatiques gonflables : on choisit un plan d’eau, on génère un parc ou on pose des modules, on vérifie les règles, puis on lance une visite filmée avec le public. Aperçu sans serveur, avec visite guidée et conseils.">')
    .replaceAll(' crossorigin', '')
    .replace('<script type="module"', '<script src="./apercu.js"></script>\n    <script type="module"'),
);
if (seul) {
  const read = (f, enc = 'utf8') => readFileSync(join(out, f), enc);
  const files = {};
  for (const dir of ['people', 'sounds']) for (const f of readdirSync(join(out, dir))) files[`${dir}/${f}`] = JSON.parse(read(`${dir}/${f}`));
  // adresse fictive : apercu.js y répond avec les fichiers embarqués ci-dessous
  const js = (t) => t.replace(/<\/(script)/gi, '<\\/$1');
  let html = read('index.html');
  html = html.replace(/<link rel="stylesheet" href="\.\/(assets\/[^"]+)">/g, (_, f) => `<style>${read(f).replace(/url\(["']?(?:\.\/)?([\w-]+\.svg)["']?\)/g, (_, i) => `url(data:image/svg+xml;base64,${read(`assets/${i}`, 'base64')})`)}</style>`);
  html = html.replace('<script src="./apercu.js"></script>', () => `<script>window.__fichiers=${js(JSON.stringify(files))};${js(read('apercu.js'))}</script>`);
  html = html.replace(/<script type="module" src="\.\/(assets\/[^"]+)"><\/script>/, (_, f) => {
    const code = read(f)
      .replace(/(["'`])\.\/(people|sounds)\//g, '$1https://apercu.invalid/$2/')
      .replace(/\.\/((?:start|publics|modules)\/\w+\.(jpg|webp))/g, (_, i, e) => `data:image/${e === 'jpg' ? 'jpeg' : e};base64,${read(i, 'base64')}`);
    return `<script type="module">${js(code)}</script>`;
  });
  html = html.replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '');
  html = html.replace(/\.\/(assets\/logo-[^"]+\.svg)/g, (_, f) => `data:image/svg+xml;base64,${read(f, 'base64')}`);
  for (const f of readdirSync(out)) if (f !== 'index.html') rmSync(join(out, f), { recursive: true });
  writeFileSync(page, html);
}
console.log(`Aperçu prêt : ${out}`);
