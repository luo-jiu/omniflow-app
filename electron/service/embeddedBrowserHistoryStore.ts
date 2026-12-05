import sqlite3 from 'sqlite3';
import type { BrowserHistoryPage, BrowserHistoryQuery, BrowserHistoryRange, BrowserHistoryRow } from '../../src/shared/browser-history';

const DAY = 86_400_000;
const PAGE = 100;
const ADDRESS_SUGGESTIONS = 8;

function historySearch(term: string, matchWwwAlias = false) {
  const variants = new Set([term]);
  try {
    variants.add(encodeURI(term));
    variants.add(encodeURIComponent(term));
  } catch { /* Search a partial surrogate literally, as may occur while typing. */ }
  if (matchWwwAlias && /^https?:\/\/(?!www\.)/i.test(term)) {
    for (const value of [...variants]) variants.add(value.replace(/^(https?:\/\/)/i, '$1www.'));
  }
  const urls = [...variants];
  const urlMatches = urls.map(() => 'instr(lower(url),lower(?))');
  const predicate = `(instr(lower(title),lower(?)) OR instr(lower(domain),lower(?)) OR ${urlMatches.join(' OR ')})`;
  return { urls, predicate, parameters: [term, term, ...urls] };
}

export interface BrowserHistoryCutoff {
  since: number;
  until: number;
  maxId: number;
  count: number;
}

export class BrowserHistoryStore {
  private database?: Promise<sqlite3.Database>;
  private lastPruned = -Infinity;

  constructor(private path: () => string, private now = Date.now) {}

  private async connection() {
    if (!this.database) this.database = this.open().catch(error => { this.database = undefined; throw error; });
    return this.database;
  }

  private async open() {
    const db = await new Promise<sqlite3.Database>((resolve, reject) => {
      const db = new sqlite3.Database(this.path(), error => error ? reject(error) : resolve(db));
    });
    try {
      await new Promise<void>((resolve, reject) => db.exec(`
        PRAGMA journal_mode=WAL;
        PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS visits (
          id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, visitedAt INTEGER NOT NULL,
          url TEXT NOT NULL, domain TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', iconUrl TEXT NOT NULL DEFAULT ''
        );
        CREATE INDEX IF NOT EXISTS visits_search ON visits(scope, visitedAt DESC, id DESC, url, domain, title);
        CREATE INDEX IF NOT EXISTS visits_url ON visits(scope, url, visitedAt DESC, id DESC);
        CREATE INDEX IF NOT EXISTS visits_expiry ON visits(visitedAt);
      `, error => error ? reject(error) : resolve()));
      return db;
    } catch (error) { db.close(); throw error; }
  }

  private async run(sql: string, params: unknown[]) {
    const db = await this.connection();
    return new Promise<{ changes: number; lastID: number }>((resolve, reject) => db.run(sql, params,
      function (error) { if (error) reject(error); else resolve({ changes: this.changes, lastID: this.lastID }); }));
  }

  private async rows<T>(sql: string, params: unknown[]) {
    const db = await this.connection();
    return new Promise<T[]>((resolve, reject) => db.all<T>(sql, params, (error, rows) => error ? reject(error) : resolve(rows)));
  }

  async prune() {
    const now = this.now();
    if (now >= this.lastPruned && now - this.lastPruned < 3_600_000) return;
    await this.run('DELETE FROM visits WHERE visitedAt < ?', [now - 90 * DAY]);
    this.lastPruned = now;
  }

  async insert(scope: string, url: string, domain: string, visitedAt: number, title: string, iconUrl: string) {
    return (await this.run('INSERT INTO visits(scope,url,domain,visitedAt,title,iconUrl) VALUES(?,?,?,?,?,?)',
      [scope, url, domain, visitedAt, title, iconUrl])).lastID;
  }

  async update(scope: string, id: number, field: 'title' | 'iconUrl', value: string) {
    return (await this.run(`UPDATE visits SET ${field}=? WHERE scope=? AND id=? AND ${field}<>?`, [value, scope, id, value])).changes;
  }

  async list(scope: string, { query, cursor }: BrowserHistoryQuery): Promise<BrowserHistoryPage> {
    let predicate = 'scope=? AND visitedAt>=?';
    const params: unknown[] = [scope, this.now() - 90 * DAY];
    if (cursor) {
      predicate += ' AND (visitedAt,id)<(?,?)';
      params.push(cursor.visitedAt, cursor.id);
    }
    if (query?.trim()) {
      const search = historySearch(query.trim());
      predicate += ' AND ' + search.predicate;
      params.push(...search.parameters);
    }
    const rows = await this.rows<BrowserHistoryRow>(`SELECT id,visitedAt,url,title,domain,iconUrl FROM visits WHERE ${predicate}
      ORDER BY visitedAt DESC,id DESC LIMIT ${PAGE + 1}`, params);
    const more = rows.length > PAGE;
    if (more) rows.pop();
    const last = rows.at(-1);
    return { rows, nextCursor: more && last ? { visitedAt: last.visitedAt, id: last.id } : null };
  }

  async suggest(scope: string, query: string): Promise<Pick<BrowserHistoryRow, 'id' | 'url' | 'title' | 'iconUrl'>[]> {
    const since = this.now() - 90 * DAY;
    const term = query.trim();
    if (!term) {
      // Walk newest first, checking duplicates by index. Opening an empty address bar
      // usually touches only a handful of visits even for a large archive.
      return this.rows(`WITH choices AS (
          SELECT v.id,v.visitedAt FROM visits v INDEXED BY visits_search
          WHERE v.scope=? AND v.visitedAt>=? AND v.id=(
            SELECT newest.id FROM visits newest WHERE newest.scope=v.scope AND newest.url=v.url
            ORDER BY newest.visitedAt DESC,newest.id DESC LIMIT 1
          ) ORDER BY v.visitedAt DESC,v.id DESC LIMIT ${ADDRESS_SUGGESTIONS}
        ) SELECT v.id,v.url,v.title,v.iconUrl FROM choices JOIN visits v ON v.id=choices.id
        ORDER BY choices.visitedAt DESC,choices.id DESC`, [scope, since]);
    }

    const search = historySearch(term, true);
    const hasScheme = /^https?:\/\//i.test(term);
    const address = hasScheme ? 'url' : "substr(url, instr(url, '://') + 3)";
    const prefixTerms = hasScheme || /^www\./i.test(term) ? search.urls : search.urls.flatMap(url => [url, 'www.' + url]);
    const prefixes = prefixTerms.map(() => `instr(lower(${address}), lower(?))=1`).join(' OR ');
    // Rank the newest matching visit for each URL, then fetch PNGs for the eight winners.
    // A former page title is still searchable after a later visit receives a new one.
    return this.rows(`WITH matches AS (
        SELECT id, visitedAt, CASE WHEN ${prefixes} THEN 0 ELSE 1 END AS priority,
               row_number() OVER (PARTITION BY url ORDER BY visitedAt DESC,id DESC) AS occurrence
        FROM visits INDEXED BY visits_search WHERE scope=? AND visitedAt>=? AND ${search.predicate}
      ), choices AS (
        SELECT id, visitedAt, priority FROM matches WHERE occurrence=1
        ORDER BY priority,visitedAt DESC,id DESC LIMIT ${ADDRESS_SUGGESTIONS}
      )
      SELECT v.id,v.url,v.title,v.iconUrl FROM choices JOIN visits v ON v.id=choices.id
      ORDER BY choices.priority,choices.visitedAt DESC,choices.id DESC`,
    [...prefixTerms, scope, since, ...search.parameters]);
  }

  async preview(scope: string, range: BrowserHistoryRange): Promise<BrowserHistoryCutoff> {
    const until = this.now();
    const since = range === 'hour' ? until - 3_600_000 : range === 'today' ? new Date(until).setHours(0, 0, 0, 0) : until - 90 * DAY;
    const [row] = await this.rows<{ count: number; maxId: number }>(
      'SELECT count(*) AS count,coalesce(max(id),0) AS maxId FROM visits WHERE scope=? AND visitedAt BETWEEN ? AND ?', [scope, since, until]);
    return { ...row, since, until };
  }

  async clear(scope: string, { since, until, maxId }: BrowserHistoryCutoff) {
    return (await this.run('DELETE FROM visits WHERE scope=? AND visitedAt BETWEEN ? AND ? AND id<=?', [scope, since, until, maxId])).changes;
  }

  async remove(scope: string, id: number) {
    return (await this.run('DELETE FROM visits WHERE scope=? AND id=?', [scope, id])).changes;
  }

  async removeSuggestion(scope: string, selectedId: number) {
    // A deleted AUTOINCREMENT id never names a revisit, even if two clicks race.
    return (await this.run('DELETE FROM visits WHERE scope=? AND url=(SELECT url FROM visits WHERE scope=? AND id=?)',
      [scope, scope, selectedId])).changes;
  }

  async close() {
    const db = await this.database;
    if (db) await new Promise<void>((resolve, reject) => db.close(error => error ? reject(error) : resolve()));
    this.database = undefined;
  }
}
