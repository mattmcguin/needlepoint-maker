// Probe the Railway edge directly, keeping the production Host and TLS server name.
// Never fall back to public apex DNS, follow redirects or disable TLS verification.
import assert from 'node:assert/strict';
import { resolve4, resolve6 } from 'node:dns/promises';
import { readFile, readdir } from 'node:fs/promises';
import { get } from 'node:https';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const domain = 'needlepointmaker.com';
const target = 'bed865nz.up.railway.app';
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter(f => f.isFile() && !f.name.startsWith('_'))
  .map(f => relative(dist, f.parentPath + '/' + f.name));
assert.ok(files.includes('index.html') && files.includes('analytics.html'), 'Build the production site first');
assert.match(await readFile(dist + 'privacy/index.html', 'utf8'), /Railway hosts this website/);

async function check(address, file) {
  const path = '/' + file.replace(/index\.html$/, '').replace(/^analytics\.html$/, 'analytics')
    .replace(/^404\.html$/, 'missing-cutover-page');
  const response = await new Promise((resolve, reject) => {
    get({
      hostname: address, servername: domain, headers: { Host: domain }, path,
      rejectUnauthorized: true, signal: AbortSignal.timeout(15000)
    }, resolve).on('error', reject);
  });
  assert.equal(response.statusCode, file === '404.html' ? 404 : 200, path);
  if (path === '/analytics') assert.match(response.headers['cache-control'] || '', /no-store/);
  if (path === '/') assert.doesNotMatch(response.headers['x-robots-tag'] || '', /noindex/);
  const chunks = [];
  for await (const chunk of response) chunks.push(chunk);
  assert.ok(Buffer.concat(chunks).equals(await readFile(dist + file)), 'Build mismatch at ' + path);
}

try {
  const addresses = [...await resolve4(target), ...await resolve6(target).catch(error => {
    if (error.code === 'ENODATA') return [];
    throw error;
  })];
  assert.ok(addresses.length);
  for (const address of addresses) {
    await check(address, 'index.html');
    for (const file of files) if (file !== 'index.html') await check(address, file);
    console.log(address, domain, 'TLS verified and', files.length, 'files match the release');
  }
} catch (error) {
  console.error('Hold cutover.', error.code || '', error.message);
  process.exitCode = 1;
}
