// Package just the public website. Analytics authentication and reports stay on the API.
import { mkdir, readFile, writeFile, copyFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const production = process.argv.includes('--production');
const out = 'dist';
await mkdir(out, {recursive:true});
if ((await readdir(out)).length) throw new Error('Build into an empty dist directory.');
const files = [
  'index.html', '404.html', 'styles.css', 'content.css', 'calculator.js', 'app.js', 'analytics.js',
  'analytics.html', 'dashboard-login.js', 'dashboard.css', 'robots.txt', 'sitemap.xml',
  'images/apple-touch-icon.png', 'images/favicon-16.png', 'images/favicon-32.png',
  'images/logo.png', 'images/needlepoint-bear.jpg', 'images/og-image.jpg'
];
const sitemap = await readFile('sitemap.xml', 'utf8');
for (const [,path] of sitemap.matchAll(/<loc>https:\/\/needlepointmaker\.com\/([a-z0-9/-]+\/)<\/loc>/g)) {
  files.push(path+'index.html');
}
if ((await readFile('index.html','utf8')).includes('pdf-export.js')) files.push('pdf-export.js');
for (const file of files) {
  const target = join(out, file);
  await mkdir(join(target,'..'), {recursive:true});
  if (file.endsWith('.html')) {
    let html = (await readFile(file,'utf8'))
      .replace(/\s*<script defer src="\/_vercel\/insights\/script.js"><\/script>/g,'')
      .replace(/analytics\.js\?v=[0-9.]+/g,'analytics.js?v=20270101.1');
    // The Vercel fallback still uses the original source files.
    if (production && file === 'index.html') {
      html = html.replace(' Vercel measures visits separately.', '');
      if (html.includes('Vercel')) throw new Error('Review the analytics settings wording before publishing.');
    }
    if (production && file === 'privacy/index.html') {
      const previous = /<h2>Vercel Web Analytics<\/h2>\s*<p>Vercel hosts the website.*?<\/p>/;
      if (!previous.test(html)) throw new Error('Review the hosting notice before publishing.');
      html = html.replace(previous,
        '<h2>Hosting and past analytics</h2>\n      <p>Railway hosts this website and runs our product analytics. We keep historical daily visitor and page-view totals from Vercel for comparison. This site no longer loads Vercel Web Analytics.</p>')
        .replace('Last updated December 31, 2026.', 'Last updated January 1, 2027.');
    }
    if (!production) html = html.replace(/<meta name="robots"[^>]*>/gi,'')
      .replace('</head>','<meta name="robots" content="noindex,nofollow"></head>');
    // A new local asset must be included in the public file list before publication.
    const page = new URL(file, 'https://needlepointmaker.com/');
    for (const [,src] of html.matchAll(/<(?:script|img|link)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)) {
      const asset = new URL(src, page);
      if (asset.origin !== page.origin || asset.pathname.endsWith('/')) continue;
      if (!files.includes(asset.pathname.slice(1))) {
        throw new Error(`${file} references an unpublished asset: ${src}`);
      }
    }
    await writeFile(target,html);
  } else if (!production && file === 'analytics.js') {
    // The generated preview has no event collector or feedback database.
    await writeFile(target,`window.NeedlepointAnalytics = {
      track() {}, flush:async()=>false, isEnabled:()=>false, setEnabled() {},
      submitIntent:async()=>false, submitFeedback:async()=>false
    };\n`);
  } else if (!production && file === 'robots.txt') {
    await writeFile(target,'User-agent: *\nDisallow: /\n');
  } else await copyFile(file,target);
}
await writeFile(join(out,'_redirects'),'/analytics /analytics.html 200\n');
const headers = ['/analytics','/analytics.html','/dashboard-login.js','/dashboard.css']
  .map(path=>path+'\n  Cache-Control: private, no-store\n  X-Robots-Tag: noindex, nofollow\n  X-Frame-Options: DENY\n').join('');
await writeFile(join(out,'_headers'),headers+(production?'':'/*\n  X-Robots-Tag: noindex, nofollow\n'));
console.log('Built',files.length,'files for',production?'the production domain':'isolated preview');
