// Verkleinert Bilder auf max. MAX px Kantenlänge (nie hochskaliert) und komprimiert sie als JPEG.
// Nach scripts/fetch-images.mjs ausführen:
//   node scripts/optimize-images.mjs                  img/plants/ an Ort und Stelle
//   node scripts/optimize-images.mjs SRC_DIR          SRC_DIR (z. B. Download aus fetch-images.mjs --upgrade) → überschreibt img/plants/
// Nutzt Chromium/Playwright, falls installiert, sonst ImageMagick (convert).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'img', 'plants');
const srcDir = process.argv[2] ? path.resolve(process.argv[2]) : outDir;
const MAX = Number(process.env.MAX) || 1200, QUALITY = 0.8; // Kantenlänge px, JPEG-Qualität

let page = null, browser = null;
try { browser = await (createRequire(import.meta.url)('playwright').chromium).launch(); page = await browser.newPage(); } catch { /* ImageMagick */ }

async function encode(file) {
  const bytes = fs.readFileSync(file);
  if (page) {
    const mime = bytes[0] === 0x89 ? 'png' : bytes[8] === 0x57 ? 'webp' : 'jpeg';
    const out = await page.evaluate(async ({ dataUrl, MAX, QUALITY }) => {
      const img = new Image(); img.src = dataUrl; await img.decode();
      let { width: w, height: h } = img;
      const s = Math.min(1, MAX / Math.max(w, h)); w = Math.round(w * s); h = Math.round(h * s);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      return c.toDataURL('image/jpeg', QUALITY);
    }, { dataUrl: `data:image/${mime};base64,${bytes.toString('base64')}`, MAX, QUALITY });
    return Buffer.from(out.split(',')[1], 'base64');
  }
  // '>' = nur verkleinern; -auto-orient + sRGB, Metadaten raus
  return execFileSync('convert', [file + '[0]', '-auto-orient', '-colorspace', 'sRGB', '-background', 'white', '-alpha', 'remove', '-resize', `${MAX}x${MAX}>`, '-strip', '-sampling-factor', '4:2:0', '-interlace', 'Plane', '-quality', String(Math.round(QUALITY * 100)), 'jpg:-'], { maxBuffer: 100 * 1024 * 1024 });
}

let before = 0, after = 0, n = 0;
for (const f of fs.readdirSync(srcDir).filter(f => /\.(jpe?g|png|webp)$/i.test(f))) {
  const file = path.join(srcDir, f);
  const size = fs.statSync(file).size;
  const buf = await encode(file);
  const target = path.join(outDir, f.replace(/\.(png|webp)$/i, '.jpg'));
  const old = fs.existsSync(target) ? fs.statSync(target).size : size;
  before += old; after += buf.length; n++;
  fs.writeFileSync(target, buf);
  if (srcDir === outDir && target !== file) fs.unlinkSync(file);
}
if (browser) await browser.close();
// Dateinamen in der Cache-Datei angleichen (png/webp → jpg)
const cacheFile = path.join(root, 'scripts', 'plant-images.json');
if (fs.existsSync(cacheFile)) {
  const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  for (const v of Object.values(cache)) if (v && !fs.existsSync(path.join(outDir, v.f))) { const jpg = v.f.replace(/\.(png|webp)$/i, '.jpg'); if (fs.existsSync(path.join(outDir, jpg))) v.f = jpg; }
  fs.writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
}
console.log(`${n} Bilder optimiert (max. ${MAX} px): ${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB`);
