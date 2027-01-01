// Run with the production API's environment. Read-only apart from a short-lived dashboard session.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const site='https://needlepointmaker.com';
const railwayHost='https://needlepoint-web-production.up.railway.app';
const api='https://api.needlepointmaker.com';
const request=(url,opts={})=>fetch(url,{...opts,redirect:'manual',signal:AbortSignal.timeout(15000)});
const sitemap=await readFile(new URL('../sitemap.xml',import.meta.url),'utf8');
const paths=Array.from(sitemap.matchAll(/<loc>(.*?)<\/loc>/g), m=>new URL(m[1]).pathname);
for (const base of [site,railwayHost]) {
  const railway = base === railwayHost || process.argv.includes('--cutover');
  for (const path of paths) {
    const response=await request(base+path);
    assert.equal(response.status,200,base+path);
    const html=await response.text();
    assert.ok(html.includes(site+path));
    assert.doesNotMatch(response.headers.get('x-robots-tag')||'',/noindex/i);
    assert.doesNotMatch(html,/<meta name="robots"[^>]*noindex/i);
    if (railway) assert.ok(!html.includes('/_vercel/'));
    if (path==='/privacy/') assert.ok(html.includes(railway ? 'Railway hosts this website' : 'Vercel hosts the website'));
  }
  assert.match(await (await request(base+'/robots.txt')).text(),/^Allow: \/$/m);
  const login=await request(base+'/analytics');
  assert.equal(login.status,200,base+'/analytics');
  assert.match(login.headers.get('cache-control')||'',/no-store/);
  const html=await login.text();
  assert.ok(html.includes('dashboard-login.js') && html.includes('noindex') && !html.includes('/_vercel/'));
  assert.ok(!html.includes('id="report"'));
  const source=await (await request(base+'/analytics.js')).text();
  assert.ok(!source.includes('needlepoint-insights-production'));
  assert.ok(source.includes(api));
  const privateFile=await request(base+'/backend/dashboard/index.html');
  assert.equal(privateFile.status,404,base+' private template');
  console.log(base,paths.length,'public pages and login checked.');
}
assert.equal((await request(api+'/health')).status,200);
assert.equal((await request(api+'/v1/reports/summary')).status,401);
const call=(path,opts={})=>request(api+'/analytics/'+path,{...opts,headers:{origin:site,...opts.headers}});
for(const path of ['history','samples','chart.js','dashboard.js']) {
  const res=await call(path);
  assert.equal(res.status,401);
  assert.match(res.headers.get('cache-control')||'',/no-store/);
}
assert.equal((await call('view')).status,204);
assert.equal((await call('history',{headers:{origin:railwayHost}})).status,403);
const preflight=await request(api+'/v1/events/batch',{method:'OPTIONS',headers:{origin:site,'access-control-request-method':'POST'}});
assert.equal(preflight.headers.get('access-control-allow-origin'),site);
assert.equal(preflight.headers.get('access-control-allow-credentials'),null);
console.log('API health, production event access and private route protection passed.');
if(!process.env.DASHBOARD_PASSWORD) process.exit(0);
const auth=await call('login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:process.env.DASHBOARD_PASSWORD})});
assert.equal(auth.status,204);
const headers={cookie:auth.headers.get('set-cookie').split(';')[0]};
try{
  const end=Date.now();
  const history=await call('history?start='+(end-86400000)+'&end='+end+'&all=1',{headers});
  assert.equal(history.status,200);
  const report=await history.json();
  const {samples}=await (await call('samples',{headers})).json();
  assert.ok(report.current.views && report.earliest && report.vercel.length && samples.length);
  console.log('Historical views', report.current.views,'since',new Date(report.earliest).toISOString(),
    'Vercel days',report.vercel.length,'archived samples',samples.length);
} finally {await call('logout',{method:'POST',headers});}
assert.equal((await call('history',{headers})).status,401);
