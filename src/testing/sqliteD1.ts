import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';

const nodeRequire = createRequire(path.join(process.cwd(), '__quantum_require__.js'));

/** Executes Worker SQL against SQLite, with the D1 prepared-statement interface. */
export async function sqliteD1() {
  const SQL = await initSqlJs({
    locateFile: fileName => path.join(path.dirname(nodeRequire.resolve('sql.js')), fileName),
  });
  const db = new SQL.Database();
  for (const name of ['0001_initial.sql', '0002_orders_leases.sql', '0003_telegram_updates.sql', '0004_auth_users.sql', '0005_trade_fills.sql']) {
    const sql = await readFile(new URL(`../../api/migrations/${name}`, import.meta.url), 'utf8');
    db.run(sql);
  }
  return {
    prepare(sql: string) {
      let params: any[] = [];
      const statement = {
        bind(...values: any[]) { params = values; return statement; },
        all: () => {
          const prepared = db.prepare(sql);
          try {
            prepared.bind(params);
            const results: any[] = [];
            while (prepared.step()) results.push(prepared.getAsObject());
            return Promise.resolve({ results });
          } finally { prepared.free(); }
        },
        run: () => {
          db.run(sql, params);
          const row = db.exec('SELECT last_insert_rowid() AS last_row_id');
          return Promise.resolve({ meta: { changes: db.getRowsModified(), last_row_id: row[0]?.values[0]?.[0] ?? 0 } });
        },
      };
      return statement;
    },
    close: () => { db.close(); return Promise.resolve(); },
  };
}
