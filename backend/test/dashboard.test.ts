import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/client.js';
import { historyReader } from '../src/db/history.js';
import { summarize } from '../src/db/insights.js';

const origin = 'https://needlepointmaker.com';
const password = randomUUID();
const config = loadConfig({NODE_ENV:'test',DATABASE_URL:'postgresql://unused',APP_ORIGINS:origin,
  EXPANDED_ANALYTICS:'true',DASHBOARD_PASSWORD:password,HISTORY_DATABASE_URL:'postgresql://needlepoint_dashboard@localhost/db'});

describe('Integrated dashboard', () => {
  it('requires the restricted reader', () => {
    expect(()=>historyReader('postgresql://postgres@localhost/db')).toThrow('dedicated reporting role');
  });
  it('only grants credentialed access to the main site and the dashboard path', async () => {
    const database = createDatabase(config.databaseUrl);
    const app = buildApp({config,database,logger:false});
    try {
      const preflight = (url:string, site:string) => app.inject({method:'OPTIONS',url,headers:{
        origin:site,'access-control-request-method':'POST','access-control-request-headers':'content-type'}});
      const good = await preflight('/analytics/login',origin);
      expect(good.headers['access-control-allow-credentials']).toBe('true');
      expect(good.headers['access-control-allow-origin']).toBe(origin);
      expect((await preflight('/analytics/login','https://other.example')).headers['access-control-allow-origin']).toBeUndefined();
      expect((await preflight('/v1/events/batch',origin)).headers['access-control-allow-credentials']).toBeUndefined();
      expect((await app.inject({url:'/analytics/login',method:'POST',headers:{origin:'https://other.example'},payload:{password}})).statusCode).toBe(403);
      expect((await app.inject({url:'/analytics/login',method:'POST',headers:{origin},payload:{password:'wrong'}})).statusCode).toBe(401);
    } finally {await app.close();await database.close();}
  });
  it('gates every private asset and report, rejects invalid ranges and revokes the session',async()=>{
    const database = createDatabase(config.databaseUrl);
    const insert=vi.spyOn(database,'insertAnalyticsEvents');
    const app=buildApp({config,database,logger:false});
    const view='/analytics/view';
    try{
      expect((await app.inject({url:view,headers:{origin}})).statusCode).toBe(204);
      for(const url of ['/analytics/history','/analytics/samples','/analytics/chart.js','/analytics/dashboard.js']){
        const res=await app.inject({url,headers:{origin}});
        expect(res.statusCode).toBe(401);
        expect(res.headers['cache-control']).toContain('no-store');
      }
      const login=await app.inject({method:'POST',url:'/analytics/login',headers:{origin},payload:{password}});
      expect(login.statusCode).toBe(204);
      const header=String(login.headers['set-cookie']);
      expect(header).toContain('Secure; HttpOnly; SameSite=Strict; Path=/');
      const headers={origin,cookie:header.split(';')[0]!};
      const dashboard = (await app.inject({url:view,headers})).body;
      expect(dashboard).toContain('Production history');
      expect(dashboard).toContain('<option value="7" selected>Last 7 days</option>');
      expect(dashboard).toContain('<option value="all">All history</option>');
      expect((await app.inject({url:'/analytics/chart.js',headers})).statusCode).toBe(200);
      expect((await app.inject({url:'/analytics/history?start=5&end=2',headers})).statusCode).toBe(400);
      expect((await app.inject({url:'/analytics/vercel',method:'POST',headers})).statusCode).toBe(404);
      expect((await app.inject({url:'/analytics/logout',method:'POST',headers})).statusCode).toBe(204);
      expect((await app.inject({url:'/analytics/history',headers})).statusCode).toBe(401);
      expect(insert).not.toHaveBeenCalled();
    }finally{await app.close();await database.close();}
  });
  it('filters sessions and separates reported OS groups from unavailable versions',()=>{
    const rows = ['10/11',''].map((osVersion,i)=>({anonymous_id:'a',session_id:String(i),path:'/',event_name:'page_view',
      occurred_at:new Date(15),properties:{os:'Windows',osVersion}}));
    expect(summarize(rows,{start:10,end:20},20).panels.osVersions?.length).toBe(2);
    expect(summarize(rows,{start:10,end:20,field:'osVersions',value:'Windows 10/11'},20).current.views).toBe(1);
  });
});
