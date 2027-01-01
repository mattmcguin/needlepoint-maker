// Operator-only import of completed UTC days. No dashboard or Vercel token on the server.
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const day=86400000;
const midnight=Math.floor(Date.now()/day)*day;
const path='/v1/query/web-analytics/visits/aggregate?projectId=prj_MQludKE1BHjyXsgzo1YOa8ntruCj&teamId=team_YR2zJgIjQUXcTJjIRZgDzaPK'+
  '&by=day&limit=31&since='+(midnight-30*day)+'&until='+(midnight-day);
const {data}=JSON.parse(execFileSync('vercel',['api',path,'--method','GET','--no-color','--non-interactive'],
  {encoding:'utf8',timeout:30000,stdio:['ignore','pipe','inherit']}));
const rows=data.filter(row=>Date.parse(row.timestamp)<midnight).map(({timestamp,pageviews,visitors})=>{
  const date=Date.parse(timestamp);
  assert.ok(date>=midnight-30*day && date%day===0);
  for (const value of [pageviews,visitors]) assert.ok(Number.isSafeInteger(value)&&value>=0);
  return "('"+new Date(date).toISOString().slice(0,10)+"',"+pageviews+","+visitors+")";
});
assert.ok(rows.length && rows.length<=30);
const sql="\\set ON_ERROR_STOP on\nBEGIN; SET LOCAL lock_timeout='3s';\n"+
  "INSERT INTO needlepoint_reporting.vercel_days(day,views,visitors) VALUES "+rows.join(',')+
  " ON CONFLICT (day) DO NOTHING; SELECT count(*) AS days,max(day) AS latest FROM needlepoint_reporting.vercel_days; COMMIT;\n";
execFileSync('railway',['connect','Postgres','-p','4a692c27-6032-403d-bad5-2b148d7ccdbb','-e','production','--ssh'],
  {input:sql,stdio:['pipe','inherit','inherit'],timeout:45000});
