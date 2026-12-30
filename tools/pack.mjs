// Packs the game into one HTML file that opens by double-click, no server needed.
// usage: node tools/pack.mjs   ->  writes ARC.html
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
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
let html = readFileSync(resolve(root, 'index.html'), 'utf8');
html = html.replace(/<link[^>]*style\.css[^>]*>/, () => `<style>\n${css}\n</style>`).replace(/<link[^>]*(preload|modulepreload)[^>]*>\s*/g, '').replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '')
  .replace(/<script type="module"[^>]*src="[^"]*main\.js"[^>]*><\/script>/, () => order.map(([id, s]) => `<script type="text/plain" data-mod="${id}">${esc(s)}</script>`).join('\n') + `
<script type="module">
const url = {};
for (const el of document.querySelectorAll('script[data-mod]')) {
  const src = el.textContent.replaceAll('<\\\\/script', '</' + 'script').replaceAll('<\\\\!--', '<' + '!--').replace(/@@([^@]+)@@/g, (_, id) => url[id]);
  url[el.dataset.mod] = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); el.remove();
}
await import(url['src/main.js']);
</script>`);
writeFileSync(resolve(root, 'ARC.html'), html); console.log(`ARC.html  ${(html.length / 1e6).toFixed(2)} MB, ${order.length} modules`);
