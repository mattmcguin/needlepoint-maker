export interface TrafficRow {
  anonymous_id: string;
  session_id: string;
  path: string;
  occurred_at: Date;
  event_name: string;
  properties: Record<string, string>;
}

type Counter = { visitors: Set<string>; views: number; sessions: number; bounces: number;
  conversions: number; exports: number; converted: number; exported: number };
function counter(): Counter {
  return { visitors: new Set(), views: 0, sessions: 0, bounces: 0,
    conversions: 0, exports: 0, converted: 0, exported: 0 };
}
function totals(c: Counter) {
  return { ...c, visitors: c.visitors.size, bounce: c.sessions ? Math.round(c.bounces * 1000 / c.sessions) / 10 : 0 };
}

function pageFields(row: TrafficRow) {
  const p = row.properties;
  const os = p.os;
  const browser = p.browser;
  return {
    pages: row.path, routes: row.path, hosts: p.hostname, referrers: p.referrerDomain || 'Direct / internal',
    sources: p.utmSource, mediums: p.utmMedium, campaigns: p.utmCampaign,
    terms: p.utmTerm, content: p.utmContent, refs: p.ref, countries: p.country,
    regions: p.region && [p.region, p.country].filter(Boolean).join(', '),
    cities: p.city && [p.city, p.region, p.country].filter(Boolean).join(', '),
    devices: p.device || p.deviceClass, browsers: browser, systems: os,
    browserVersions: [browser, p.browserVersion].filter(Boolean).join(' '),
    osVersions: os && `${os} ${p.osVersion || '(version unavailable)'}`, engines: p.engine, scripts: p.scriptVersion
  };
}

function dimensions(session: TrafficRow[]) {
  const views = session.filter(row => row.event_name === 'page_view');
  const fields: [string,string][] = [];
  if (views.length) {
    fields.push(['entries', views[0]!.path], ['exits', views.at(-1)!.path]);
    for (const view of views) {
      for (const [name, value] of Object.entries(pageFields(view))) {
        if (value) fields.push([name, value]);
      }
    }
  }
  for (const row of session) {
    fields.push(['events', row.event_name]);
    if (row.properties.feedbackCategory) fields.push(['feedback', row.properties.feedbackCategory]);
    if (row.properties.feature) fields.push(['intent', row.properties.feature]);
    if (row.properties.exportType) fields.push(['formats', row.properties.exportType]);
    if (row.properties.response) fields.push(['outcomes', row.properties.response]);
    if (row.properties.reason) fields.push(['reasons', row.properties.reason]);
    if (row.properties.errorCode) fields.push(['errors', row.properties.errorCode]);
  }
  return fields;
}

export type Range = { start: number; end: number; field?: string | undefined; value?: string | undefined };
export function summarize(rows: TrafficRow[], range: Range, now = Date.now()) {
  const start = range.start;
  const sessions = new Map<string, TrafficRow[]>();
  for (const row of rows) {
    const key = [row.occurred_at.getTime() >= start, row.anonymous_id, row.session_id].join(':');
    if (!sessions.has(key)) sessions.set(key, []);
    sessions.get(key)!.push(row);
  }
  const report = insightsAccumulator(range, now);
  for (const session of sessions.values()) report.add(session);
  return report.finish();
}

export function insightsAccumulator(range: Range, now = Date.now()) {
  const { start, end } = range;
  const unit = end - start <= 86400000 ? 3600000 : 86400000;
  const bins = Array.from({ length: Math.ceil((end-start)/unit) }, counter);
  const current = counter();
  const previous = counter();
  const active = new Set<string>();
  let latest = 0;
  const groups = new Map<string, Map<string, { visitors: Set<string>; count: number }>>();

  function add(session: TrafficRow[]) {
    const fields = dimensions(session);
    if (range.field && !fields.some(([k,v]) => k === range.field && v === range.value)) return;
    const id = session[0]!.anonymous_id;
    const stats = session[0]!.occurred_at.getTime() >= start ? current : previous;
    let views = 0;
    let converted = false;
    let exported = false;
    let first: Counter | undefined;
    for (const row of session) {
      const time = row.occurred_at.getTime();
      const bin = bins[Math.floor((time - start) / unit)];
      if (stats === current) {
        latest = Math.max(latest, time);
        if (time >= now - 300000 && !row.session_id.includes(':')) active.add(id);
      }
      for (const c of bin ? [stats, bin] : [stats]) {
        if (row.event_name === 'page_view') { c.visitors.add(id); c.views++; }
        if (row.event_name === 'conversion_completed') c.conversions++;
        if (row.event_name === 'export_clicked') c.exports++;
      }
      if (row.event_name === 'page_view') { views++; first ??= bin; }
      converted ||= row.event_name === 'conversion_completed';
      exported ||= row.event_name === 'export_clicked';
    }
    if (views) {
      for (const c of first ? [stats, first] : [stats]) {
        c.sessions++;
        if (views === 1) c.bounces++;
        if (converted) c.converted++;
        if (exported) c.exported++;
      }
    }
    if (stats !== current) return;
    for (const [key, label] of fields) {
      if (!groups.has(key)) groups.set(key, new Map());
      const group = groups.get(key)!;
      if (!group.has(label)) group.set(label, { visitors: new Set(), count: 0 });
      const entry = group.get(label)!;
      entry.visitors.add(id);
      entry.count++;
    }
  }

  function finish() {
    const panels = Object.fromEntries([...groups].map(([key, values]) => [key,
      [...values].map(([label, entry]) => ({ label, count: entry.count, visitors: entry.visitors.size }))
        .sort((a,b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0,250)
    ]));
    return { start, end, active: active.size, latest, current: totals(current), previous: totals(previous),
      series: bins.map((bin, i) => ({ time: start + i * unit, ...totals(bin) })), panels };
  }
  return {add,finish};
}
