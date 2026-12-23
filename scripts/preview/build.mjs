/*
 * Aperçu autonome de l'éditeur, sans serveur : node scripts/preview/build.mjs <dossier de sortie>
 * Une page et ses fichiers, en chemins relatifs, à ouvrir depuis n'importe quel hébergement statique.
 */
import { copyFileSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';

const out = resolve(process.argv[2] ?? 'dist-apercu');
process.env.VITE_APERCU = '1';
await build({ configFile: false, base: './', logLevel: 'warn', build: { outDir: out, emptyOutDir: true, chunkSizeWarningLimit: 1500, rollupOptions: { input: resolve('index.html') } } });

for (const f of readdirSync(join(out, 'assets')).filter((f) => f.endsWith('.js'))) {
  const p = join(out, 'assets', f);
  writeFileSync(p, readFileSync(p, 'utf8').replace(/(["'`(]|src=")\/(models|people|start)\//g, '$1./$2/'));
}
for (const dir of ['models', 'people'])
  for (const f of readdirSync(join(out, dir)).filter((f) => /\.(glb|bin)$/.test(f))) {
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
console.log(`Aperçu prêt : ${out}`);
