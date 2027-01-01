import { Pool } from 'pg';
import { insightsAccumulator, type Range, type TrafficRow } from './insights.js';

export function historyReader(url: string) {
  if (new URL(url).username !== 'needlepoint_dashboard') {
    throw new Error('History requires the dedicated reporting role');
  }
  const pool = new Pool({
    connectionString: url, max: 1, connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 30000, application_name: 'needlepoint-history',
    options: '-c default_transaction_read_only=on -c statement_timeout=12000'
  });
  pool.on('error', () => { /* Broken idle connections are replaced on checkout. */ });

  return {
    close: () => pool.end(),
    async samples() {
      return (await pool.query(`select sampled_at, views, sessions, conversions, exports
        from needlepoint_reporting.trial_samples order by sampled_at`)).rows;
    },
    async vercelDays() {
      return (await pool.query(`select to_char(day,'YYYY-MM-DD') as day, views, visitors,
        imported_at as "importedAt" from needlepoint_reporting.vercel_days order by day`)).rows;
    },
    async report(range: Range, all: boolean) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const {rows} = await client.query(`select current_user = 'needlepoint_dashboard'
          and current_setting('transaction_read_only') = 'on'
          and not has_any_column_privilege('public.analytics_events', 'SELECT, INSERT, UPDATE')
          and not has_any_column_privilege('public.feedback', 'SELECT, INSERT, UPDATE')
          and not has_any_column_privilege('public.intent_responses', 'SELECT, INSERT, UPDATE')
          and not has_table_privilege('needlepoint_reporting.events','INSERT, UPDATE, DELETE') as safe,
          min(occurred_at) as earliest from needlepoint_reporting.events`);
        if (!rows[0].safe) throw new Error('Unsafe reporting permissions');
        const earliest: number | null = rows[0].earliest?.getTime() ?? null;
        const day = 86400000;
        const start = all && earliest && earliest < range.end ? Math.floor(earliest/day)*day : range.start;
        const report = insightsAccumulator({...range,start});
        // Keep one session at a time while scanning a consistent snapshot. The view
        // exposes pseudonymous keys and categorical fields only.
        await client.query(`DECLARE history_rows NO SCROLL CURSOR FOR
          select anonymous_id, session_id, path, occurred_at, event_name, properties
          from needlepoint_reporting.events where occurred_at >= $1 and occurred_at < $2
          order by anonymous_id, session_id, occurred_at`, [new Date(2*start - range.end),new Date(range.end)]);
        let session: TrafficRow[] = [];
        for (;;) {
          const batch = await client.query<TrafficRow>('FETCH FORWARD 2000 FROM history_rows');
          if (!batch.rows.length) break;
          for (const row of batch.rows) {
            const first = session[0];
            if (first && (row.anonymous_id !== first.anonymous_id || row.session_id !== first.session_id ||
                (row.occurred_at.getTime() >= start) !== (first.occurred_at.getTime() >= start))) {
              report.add(session);
              session = [];
            }
            session.push(row);
          }
        }
        if (session.length) report.add(session);
        await client.query('COMMIT');
        return {...report.finish(), earliest};
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    }
  };
}
