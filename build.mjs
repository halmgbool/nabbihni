// يجهز نسخة النشر في مجلد dist، ويكتب config.js من متغيرات البيئة.
// على Vercel: المتغيرات تجي من لوحة Vercel (Environment Variables).
// على جهازك: تجي من ملف .env.
// التشغيل:  node scripts/build.mjs
import { readFileSync, writeFileSync, existsSync, rmSync, mkdirSync, cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');

// ١. المتغيرات: من البيئة أول، وإذا ما لقاها يقرا .env
const env = { ...process.env };
const envFile = join(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.error('ناقص: SUPABASE_URL و SUPABASE_PUBLISHABLE_KEY. أضفهم في Vercel > Settings > Environment Variables');
  process.exit(1);
}
if (key.startsWith('sb_secret_')) {
  console.error('هذا المفتاح السري! حط المفتاح العام اللي يبدأ بـ sb_publishable_');
  process.exit(1);
}

// ٢. ننسخ ملفات الموقع بس (بدون scripts و supabase و .env)
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
const files = ['index.html', 'login.html', 'documents.html', 'add.html', 'settings.html', 'style.css', 'sw.js', 'manifest.json'];
for (const f of files) cpSync(join(root, f), join(out, f));
for (const d of ['js', 'fonts', 'icons']) cpSync(join(root, d), join(out, d), { recursive: true });

// ٣. config.js
writeFileSync(join(out, 'config.js'),
  `window.NABBIHNI_CONFIG = ${JSON.stringify({ supabaseUrl: url, supabaseKey: key })};\n`);

console.log(`جاهز: dist (${url})`);
