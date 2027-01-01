'use strict';
const get = id => document.getElementById(id);
const day = 86400000;
const fmt = n => n.toLocaleString('en-US');
const human = label => label.replaceAll('_',' ').replace(/^./, c => c.toUpperCase());
const date = n => new Date(n).toISOString().slice(0,10);
const regions = new Intl.DisplayNames('en', {type:'region'});
const panels = {
  Overview: ['pages','referrers','countries','devices','browsers','systems'],
  Acquisition: ['entries','exits','pages','routes','hosts','referrers','sources','mediums','campaigns','terms','content','refs'],
  Audience: ['countries','regions','cities','devices','browsers','systems','browserVersions','osVersions','engines','scripts'],
  Product: ['events','formats','outcomes','reasons','errors','feedback','intent']
};
const names = {
  pages:'Pages', routes:'Routes', entries:'Entry pages', exits:'Exit pages', referrers:'Referrers',
  countries:'Countries', regions:'Regions', cities:'Cities', hosts:'Hostnames', devices:'Devices',
  browsers:'Browsers', systems:'Operating systems', sources:'UTM sources', mediums:'UTM mediums',
  campaigns:'UTM campaigns', terms:'UTM terms', content:'UTM content', refs:'Referral codes',
  events:'Product events', formats:'Export formats', outcomes:'Ready to stitch', reasons:'Remaining obstacles',
  errors:'Conversion errors', browserVersions:'Browser versions', osVersions:'OS versions',
  engines:'Browser engines', scripts:'Tracker versions', intent:'Feature requests', feedback:'Feedback',
  converted:'Conversions by entry page', exported:'Exports by entry page'
};
const metrics = {visitors:'Visitors',views:'Page views',sessions:'Sessions',bounce:'Bounce rate',conversions:'Conversions',exports:'Exports'};
let report, chart, segment, request;
let tab = 'Overview';
let metric = 'views';
const historyMode = () => get('source').value === 'history';

let matchedRange;
const archive = () => !historyMode();
function el(tag, label, cls) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (label != null) e.textContent = label;
  return e;
}
function label(key, value) {
  if (key === 'countries' && /^[A-Z]{2}$/.test(value)) return regions.of(value);
  return ['devices','events','formats','outcomes','errors','reasons','intent','feedback'].includes(key) ? human(value) : value;
}
function download(key, values) {
  const cell = value => {
    let str = String(value);
    if (/^[=+@\-\t\r]/.test(str)) str = "'" + str;
    return '"' + str.replaceAll('"','""') + '"';
  };
  const csv = [[names[key], 'Count', 'Visitors'], ...values.map(row => [row.label,row.count,row.visitors ?? ''])]
    .map(row => row.map(cell).join(',')).join('\r\n');
  const a = el('a');
  a.href = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  a.download = key + '-' + date(Date.now()) + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function panel(key, values = []) {
  const box = el('article',null,'card panel');
  const head = el('div',null,'row');
  head.append(el('h2', names[key]));
  box.append(head);
  if (!values.length) {
    const absent = historyMode() && ['browsers','systems','countries','cities','regions','hosts','osVersions','browserVersions','scripts','engines'].includes(key);
    box.append(el('p',absent?'Not recorded for these visits':'No activity in this period','empty'));
    return box;
  }
  const csv = el('button','↓ CSV');
  csv.setAttribute('aria-label','Export ' + names[key]);
  csv.onclick = () => download(key, values);
  head.append(csv);
  const labels = el('div',null,'line muted');
  labels.append(el('span','Name'),el('span',archive() ? '' : 'Visitors'),el('span','Count'));
  box.append(labels);
  const rows = el('div');
  box.append(rows);
  let expanded = false;
  function draw() {
    rows.replaceChildren();
    for (const item of values.slice(0,expanded ? 250 : 6)) {
      const button = el(archive() ? 'div' : 'button',null,'line');
      const name = el('span',label(key,item.label),'bar');
      const fill = el('i');
      fill.style.width = (100 * item.count / Math.max(1,values[0].count)) + '%';
      name.prepend(fill);
      button.append(name,el('span',item.visitors == null ? '' : fmt(item.visitors)),el('span',fmt(item.count)));
      button.title = name.textContent;
      if (!archive()) button.onclick = () => { segment = {field:key, value:item.label}; load(); };
      rows.append(button);
    }
  }
  draw();
  if (values.length > 6) {
    const more = el('button','Show all ' + values.length,'more');
    more.onclick = () => { expanded = !expanded; more.textContent = expanded ? 'Show less' : 'Show all ' + values.length; draw(); };
    box.append(more);
  }
  return box;
}
function metricControl(key, title) {
  if (get('trend').hidden) return el('span',title);
  const button = el('button',title);
  button.onclick = () => { metric = key; render(); };
  return button;
}
function compare() {
  const box = get('compare');
  box.hidden = !historyMode() || tab !== 'Overview';
  if (box.hidden) return [];
  const heading = el('div',null,'row caption');
  const link = el('a','Open Vercel ↗','muted');
  link.href = 'https://vercel.com/mattmcguiness/needlepoint-conversion/analytics';
  link.target = '_blank';
  link.rel = 'noreferrer';
  heading.append(el('h2','Vercel comparison'),link);
  box.replaceChildren(heading);
  const byDay = new Map(report.vercel.map(d=>[d.day,d]));
  const sameDays = report.series.map(b=> b.time % day === 0 && b.time+day <= report.end && report.end-report.start > day
    ? byDay.get(date(b.time)) : undefined);
  const matched = report.series.flatMap((b,i)=>sameDays[i] ? [{railway:b,vercel:sameDays[i]}] : []);
  if (!matched.length) {
    box.append(el('p',segment ? 'Clear the session filter to compare site-wide counts.' :
      'No matching daily totals. Choose a longer date range with complete UTC days covered by both sources.','muted'));
    return [];
  }
  const times = matched.map(pair=>pair.vercel.day);
  const imported = matched.at(-1).vercel.importedAt;
  box.append(el('p',times[0] + ' – ' + times.at(-1) + ' · ' + times.length + ' matched UTC days · Vercel snapshot ' +
    new Date(imported).toISOString().slice(0,16).replace('T',' ') + ' UTC','muted'));
  const grid = el('div',null,'comparison');
  for (const title of ['Metric','Railway','Vercel','Difference']) grid.append(el('span',title,'muted'));
  for (const key of ['views','visitors']) {
    const value = side => matched.reduce((n,x)=>n+x[side][key],0) / (key==='views'?1:matched.length);
    const a = value('railway'), b = value('vercel');
    const change = b ? (a-b)*100/b : null;
    const name = metricControl(key,key==='views'?'Page views':'Avg. daily visitors');
    grid.append(name,el('b',fmt(Math.round(a*10)/10)),el('b',fmt(Math.round(b*10)/10)),
      el('b', change===null?'—':(change>0?'+':'')+change.toFixed(1)+'%'));
  }
  box.append(grid,el('p','Differences are relative to Vercel. Railway counts saved browser IDs. Vercel resets visitor identification after 24 hours. Only matched dates contribute to this table.','muted'));
  const exportButton = el('button','↓ Daily comparison CSV');
  exportButton.onclick = () => {
    const rows = ['UTC date,Railway page views,Vercel page views,Railway visitors,Vercel visitors',
      ...matched.map(({railway:r,vercel:v})=>[v.day,r.views,v.views,r.visitors,v.visitors].join(','))];
    const a=el('a');
    a.download='comparison-'+times[0]+'-'+times.at(-1)+'.csv';
    a.href=URL.createObjectURL(new Blob([rows.join('\r\n')],{type:'text/csv'}));
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  };
  box.append(exportButton);
  return sameDays;
}
function plot(paired) {
  chart?.destroy();
  chart = null;
  if (get('trend').hidden) return;
  const overlay = paired.length && ['views','visitors'].includes(metric);
  const hourly = archive() || report.end - report.start <= day;
  get('chartLabel').textContent = metrics[metric] + (archive() ? ' · rolling 24-hour totals during trial' : ' over time');
  get('axis').textContent = hourly ? 'Hourly · UTC' : 'Daily · UTC';
  const canvas = get('chart');
  const fill = canvas.getContext('2d').createLinearGradient(0,0,0,240);
  fill.addColorStop(0,'rgba(46,134,104,.28)');
  fill.addColorStop(1,'rgba(46,134,104,0)');
  const labels = report.series.map(bin => new Date(archive() ? bin.time : Math.min(report.end, bin.time + (hourly ? 3600000 : day)) - 1).toLocaleString('en-US',
    {timeZone:'UTC',...(hourly ? {hour:'numeric', minute:'2-digit', ...(archive()?{month:'short',day:'numeric'}:{})} : {month:'short',day:'numeric'})}));
  chart = new Chart(canvas,{
    type:'line', data:{labels,datasets:[{label:overlay?'Railway':metrics[metric],data:report.series.map(b => b[metric]),
      borderColor:'#187458',borderWidth:2.5,pointRadius:labels.length>31 ? 0 : 3,pointHoverRadius:5,
      backgroundColor:fill,pointBackgroundColor:'#187458',fill:true,cubicInterpolationMode:'monotone'},
      ...(overlay ? [{label:'Vercel',data:paired.map(v=>v?.[metric] ?? null),
        borderColor:'#b3602b',backgroundColor:'#b3602b',borderWidth:2,borderDash:[5,4],pointRadius:2,fill:false}] : [])]},
    options:{responsive:true,maintainAspectRatio:false,animation:false,interaction:{intersect:false,mode:'index'},
      plugins:{legend:{display:!!overlay,position:'top',align:'end'}},scales:{
        x:{grid:{display:false},ticks:{maxTicksLimit:window.innerWidth<600?5:8,maxRotation:0}},
        y:{beginAtZero:true,suggestedMax:metric==='bounce'?100:1,ticks:{precision:0,maxTicksLimit:6},grid:{color:'#edf0eb'},border:{display:false}}
      }}
  });
}
function render() {
  const { current, previous } = report;
  if (current[metric] == null) metric = 'views';
  get('report').hidden = false;
  get('trend').hidden = !report.series.length || (!archive() && tab !== 'Overview');
  get('metrics').replaceChildren();
  for (const [key, title] of Object.entries(metrics)) {
    if (current[key] == null) continue;
    const item = metricControl(key);
    item.className = 'metric' + (!get('trend').hidden && key === metric ? ' selected':'');
    item.append(el('span',title),el('b',fmt(current[key]) + (key==='bounce'?'%':'')));
    if (!archive()) {
      const delta = previous[key] ? Math.round((current[key] / previous[key] - 1)*100) : null;
      item.append(el('small',delta == null ? 'No baseline' : (delta > 0 ? '+' : '') + delta + '% vs prior',
        delta && ((key==='bounce') === (delta < 0)) ? 'up' : delta ? 'down' : ''));
    }
    get('metrics').append(item);
  }
  plot(compare());
  const funnel = get('funnel');
  funnel.hidden = archive() || tab !== 'Product';
  if (!funnel.hidden) {
    const row = el('div',null,'row');
    for (const [key,title] of [['sessions','visits'],['converted','with a conversion'],['exported','with an export']]) {
      const part = el('span');
      const rate = key !== 'sessions' && current.sessions ? ' · ' + Math.round(100*current[key]/current.sessions) + '%' : '';
      part.append(el('b',fmt(current[key])),title + rate);
      row.append(part);
    }
    funnel.replaceChildren(el('h2','Session outcomes'), row);
  }
  const keys = archive() ? [] : panels[tab];
  get('panels').replaceChildren(...keys.map(k => panel(k,report.panels[k])));
  get('notes').textContent = archive()
    ? report.series.length + ' archived hourly samples. Each point covers the preceding 24 hours. Cards show the last sample. These overlapping totals cannot be added together.'
    : 'Read-only production records since ' + (report.earliest ? date(report.earliest) : 'the first recorded event') +
      '. Choose a row to filter sessions. Older data has no browser, OS or location fields. Visitors are distinct browsers with a page view. A bounce is a single-page session.';
}
function archivedReport(data) {
  const series = data.samples.map(row => ({...row, time:Date.parse(row.sampled_at)}));
  return {series, current:series.at(-1) || {}, latest:series.at(-1)?.time};
}
async function load() {
  request?.abort();
  request = new AbortController();
  const period = get('period').value;
  const now = Date.now();
  const end = period==='matched' ? matchedRange.end : period==='custom' ? Math.min(now,Date.parse(get('to').value)+day) : now;
  const start = period==='matched' ? matchedRange.start : period==='custom' ? Date.parse(get('from').value) : period==='all' ? now-day :
    historyMode() && Number(period)>1 ? Math.floor(now/day)*day-(Number(period)-1)*day : end-Number(period)*day;
  get('notice').textContent = 'Loading…';
  get('report').hidden = true;
  get('segment').hidden = !segment;
  if (segment) get('segment').textContent = names[segment.field] + ' · ' + label(segment.field,segment.value) + '  ×';
  document.querySelector('nav').hidden = archive();
  try {
    const url = archive() ? '/analytics/samples' :
      '/analytics/history?' +
      new URLSearchParams({start,end,...segment,...(period==='all'?{all:1}:{})});
    const response = await fetch('https://api.needlepointmaker.com'+url,{signal:request.signal,cache:'no-store',credentials:'include',redirect:'error'});
    if (response.status === 401) return location.replace('/analytics');
    if (!response.ok) throw Error(response.status === 422 ? 'Choose a shorter period.' : response.status === 400 ? 'Check the dates.' : 'Report unavailable. Try refreshing.');
    const data = await response.json();
    report = archive() ? archivedReport(data) : data;
    if (historyMode() && data.vercel?.length) {
      matchedRange = {start:Date.parse(data.vercel[0].day),end:Date.parse(data.vercel.at(-1).day)+day};
      get('period').querySelector('[value=matched]').hidden = false;
    }
    if (historyMode() && data.earliest) get('from').min = date(data.earliest);
    else get('from').removeAttribute('min');
    get('environment').textContent = archive() ? 'Archived trial' : 'Production';
    get('freshness').textContent = archive()
      ? (report.latest ? 'Last sample · ' + new Date(report.latest).toISOString().slice(0,16).replace('T',' ') + ' UTC' : 'No samples')
      : report.active + ' active in last 5 min · Updated ' + new Date().toISOString().slice(11,16) + ' UTC';
    get('notice').textContent = !archive() && !report.latest ? 'No events in this range yet.' : '';
    render();
  } catch (error) {
    if (error.name !== 'AbortError') {
      get('notice').textContent = error.message;
      get('report').hidden = true;
    }
  }
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  tab = b.dataset.tab;
  document.querySelectorAll('nav button').forEach(btn=>btn.classList.toggle('selected',btn===b));
  if (report && !get('report').hidden) render();
});
get('from').value = date(Date.now()-6*day);
get('to').value = get('to').max = get('from').max = date(Date.now());
get('dates').onsubmit = e => {e.preventDefault(); load();};
get('period').onchange = () => {
  get('dates').hidden = get('period').value !== 'custom';
  if (get('dates').hidden) load();
};
get('source').onchange = () => {
  segment = null;
  get('period').hidden = archive();
  if (get('period').value === 'custom') get('period').value = '7';
  get('dates').hidden = true;
  load();
};
get('segment').onclick = () => {segment=null; load();};
get('refresh').onclick = load;
get('logout').onclick = async () => {
  try {
    const response = await fetch('https://api.needlepointmaker.com/analytics/logout',{method:'POST',credentials:'include',redirect:'error'});
    if (!response.ok) throw Error();
    location.replace('/analytics');
  } catch { get('notice').textContent = 'Sign out failed. Check your connection and retry.'; }
};
load();
