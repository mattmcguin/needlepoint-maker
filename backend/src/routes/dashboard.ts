import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { DashboardSessions } from '../db/client.js';
import { historyReader } from '../db/history.js';

interface Options { password: string; historyUrl: string; sessions: DashboardSessions }
export const dashboardOrigin = 'https://needlepointmaker.com';
const range = z.object({
  start: z.coerce.number().int().positive(),
  end: z.coerce.number().int().positive(),
  field: z.string().regex(/^[A-Za-z]{1,32}$/).optional(),
  value: z.string().min(1).max(300).optional(),
  all: z.literal('1').optional()
}).strict();
const lifetimeSeconds = 30 * 24 * 60 * 60;
const cookie = '__Host-needlepoint=';
const attributes = '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=';

export const dashboardRoutes: FastifyPluginAsync<Options> = async (app, options) => {
  const history = historyReader(options.historyUrl);
  const { sessions } = options;
  const expected = Buffer.from(options.password);
  // Store only a keyed digest. Changing the dashboard password invalidates old cookies.
  const sessionHash = (token: string) => createHmac('sha256', expected).update(token).digest('hex');
  const files = new URL('../../dashboard/', import.meta.url);
  const chart = new URL('../../node_modules/chart.js/dist/chart.umd.min.js', import.meta.url);
  app.addHook('onClose', () => history.close());
  app.addHook('onRequest', async (request, reply) => {
    reply.headers({
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      'cross-origin-resource-policy': 'same-site'
    });
    if (request.headers.origin !== dashboardOrigin) return reply.code(403).send({error:'forbidden'});
    const route = request.routeOptions.url;
    if (route === '/analytics/login') return;
    const token = request.headers.cookie?.split(/;\s*/).find(v => v.startsWith(cookie))?.slice(cookie.length);
    const hash = token && /^[a-f0-9]{64}$/.test(token) ? sessionHash(token) : undefined;
    if (route === '/analytics/logout') {
      if (hash) await sessions.revoke(hash);
      return;
    }
    if (!hash || !(await sessions.isActive(hash))) {
      if (route === '/analytics/view') return reply.code(204).send();
      return reply.code(401).send({error:'unauthorized'});
    }
  });
  app.post('/analytics/login', {config:{rateLimit:{max:8,timeWindow:'1 minute'}}}, async (request,reply) => {
    const body = z.object({password:z.string().max(512)}).strict().safeParse(request.body);
    const given = Buffer.from(body.success ? body.data.password : '');
    if (given.length !== expected.length || !timingSafeEqual(given,expected)) {
      return reply.code(401).send({error:'unauthorized'});
    }
    const token = randomBytes(32).toString('hex');
    await sessions.create(sessionHash(token), lifetimeSeconds);
    return reply.header('set-cookie',cookie + token + attributes + lifetimeSeconds).code(204).send();
  });
  app.post('/analytics/logout', async (_, reply) => reply.header('set-cookie',cookie + attributes + '0').code(204).send());
  app.get('/analytics/view', async (_,reply) => reply.type('text/html').send(await readFile(new URL('index.html',files))));
  app.get('/analytics/dashboard.js', async (_,reply) => reply.type('text/javascript').send(await readFile(new URL('dashboard.js',files))));
  app.get('/analytics/chart.js', async (_,reply) => reply.type('text/javascript').send(await readFile(chart)));
  app.get('/analytics/samples', async () => ({samples:await history.samples()}));
  app.get('/analytics/history', {config:{rateLimit:{max:20,timeWindow:'1 minute'}}}, async (request,reply) => {
    const q = range.safeParse(request.query);
    if (!q.success || q.data.end > Date.now()+60000 || q.data.end <= q.data.start ||
        q.data.end-q.data.start > 366*86400000 || Boolean(q.data.field)!==Boolean(q.data.value)) {
      return reply.code(400).send({error:'invalid_range'});
    }
    const report = await history.report(q.data, !!q.data.all);
    return {...report, vercel:q.data.field ? [] : await history.vercelDays()};
  });
};
