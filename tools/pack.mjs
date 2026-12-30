// Packs the game into one HTML file that opens by double-click, no server needed.
// usage: node tools/pack.mjs        ->  ARC.html, with the suits that may be redistributed
//        node tools/pack.mjs --all  ->  ARC-full.html, with every model in assets/suits (for personal use)
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
const all = process.argv.includes('--all'), out = all ? 'ARC-full.html' : 'ARC.html', FREE = ['crimson7', 'gilded42'];
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), order = [], seen = new Map(), IMP = /(\bfrom\s*|\bimport\s*)(['"])(\.{1,2}\/[^'"]+|three)\2/g;
const three = resolve(root, 'vendor/three.module.min.js');
const visit = f => {
  if (seen.has(f)) { if (seen.get(f) === 'open') throw new Error('circular import at ' + f); return; }
  seen.set(f, 'open'); const src = readFileSync(f, 'utf8'), at = s => (s === 'three' ? three : resolve(dirname(f), s));
  if (f !== three) for (const m of src.matchAll(IMP)) visit(at(m[3]));
  const id = p => relative(root, p).replaceAll('\\', '/');
  order.push([id(f), f === three ? src : src.replace(IMP, (_, a, q, s) => `${a}${q}@@${id(at(s))}@@${q}`)]); seen.set(f, 'done');
};
visit(resolve(root, 'src/main.js'));
const esc = s => s.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
const font = readFileSync(resolve(root, 'fonts/saira.woff2')).toString('base64');
const css = readFileSync(resolve(root, 'css/style.css'), 'utf8').replace(/url\([^)]*saira\.woff2[^)]*\)/, `url(data:font/woff2;base64,${font})`);
const list = (d, ok) => { const p = resolve(root, d); return existsSync(p) ? readdirSync(p).filter(f => /\.(bin|jpg)$/.test(f) && ok(f)).map(f => [f, resolve(p, f)]) : []; };
const files = [...list('assets/suits', f => all || FREE.includes(f.replace(/(_[cnmx])?\.\w+$/, ''))), ...list('assets/env', () => true), ...(all ? list('assets/cast', () => true).map(([f, p]) => ['cast/' + f, p]) : [])];
const assets = files.map(([f, p]) => `<script type="text/plain" data-asset="${f}">${readFileSync(p).toString('base64')}</script>`).join('\n');
let html = readFileSync(resolve(root, 'index.html'), 'utf8');
html = html.replace(/<link[^>]*style\.css[^>]*>/, () => `<style>\n${css}\n</style>`).replace(/<link[^>]*(preload|modulepreload)[^>]*>\s*/g, '').replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '')
  .replace(/<script type="module"[^>]*src="[^"]*main\.js"[^>]*><\/script>/, () => order.map(([id, s]) => `<script type="text/plain" data-mod="${id}">${esc(s)}</script>`).join('\n') + '\n' + assets + `
<script type="module">
const url = {}, A = globalThis.ARC_ASSETS = {};
for (const el of document.querySelectorAll('script[data-asset]')) {
  const f = el.dataset.asset, b = atob(el.textContent), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  A[f] = URL.createObjectURL(new Blob([u], { type: f.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream' })); el.remove();
}
for (const el of document.querySelectorAll('script[data-mod]')) {
  const src = el.textContent.replaceAll('<\\\\/script', '</' + 'script').replaceAll('<\\\\!--', '<' + '!--').replace(/@@([^@]+)@@/g, (_, id) => url[id]);
  url[el.dataset.mod] = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); el.remove();
}
await import(url['src/main.js']);
</script>`);
writeFileSync(resolve(root, out), html); console.log(`${out}  ${(html.length / 1e6).toFixed(2)} MB, ${order.length} modules, ${files.length} asset files`);
