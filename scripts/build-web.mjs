// Arma la carpeta www/ que Capacitor empaqueta dentro del APK:
// copia la app web tal cual y agrega native.js (el puente con Android).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const OUT = 'www';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);

for (const f of ['app.js', 'calc.js', 'cloud.js', 'cloud-config.js', 'styles.css', 'manifest.webmanifest']) cpSync(f, `${OUT}/${f}`);
cpSync('icons', `${OUT}/icons`, { recursive: true });

await build({
  entryPoints: ['native/entry.js'],
  bundle: true,
  format: 'iife',
  target: 'es2020',
  minify: true,
  outfile: `${OUT}/native.js`,
});

// En el APK no hace falta el service worker: los archivos ya vienen dentro de la app.
const html = readFileSync('index.html', 'utf8').replace(
  '<script type="module" src="app.js"></script>',
  '<script src="native.js"></script>\n  <script type="module" src="app.js"></script>',
);
if (!html.includes('native.js')) throw new Error('No se encontró la etiqueta de app.js en index.html');
writeFileSync(`${OUT}/index.html`, html);
console.log('www/ listo');
