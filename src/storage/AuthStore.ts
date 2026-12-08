import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';
import { hashPassword } from '../lib/jwt-auth';

const nodeRequire = createRequire(path.join(process.cwd(), '__quantum_require__.js'));

export interface AuthUser { id: string; email: string; password_hash: string; created_at: number }

/** D1 is authoritative; local SQLite is read only during legacy migration. */
export class AuthStore {
  constructor(private url = process.env.D1_API_URL || '', private secret = process.env.D1_API_SECRET || '') {}
  private async call(route: string, body?: unknown): Promise<any> {
    if (!this.url || !this.secret) throw new Error('D1 authentication storage is not configured');
    const response = await fetch(`${this.url.replace(/\/$/, '')}/d1/auth/${route}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${this.secret}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Authentication storage unavailable (${response.status})`);
    return response.json();
  }
  async count(): Promise<number> { return (await this.call('health')).count; }
  async find(email: string): Promise<AuthUser | null> { return (await this.call('lookup', { email })).user; }
  async create(user: AuthUser, bootstrapOnly = false): Promise<boolean> {
    return (await this.call('users', { ...user, bootstrapOnly })).created;
  }
  async initialize(legacyPath: string, allowed: (email: string) => boolean): Promise<void> {
    await this.count(); // Never fall back to an empty, temporary local database.
    if (fs.existsSync(legacyPath)) {
      // Legacy migration is read-only. sql.js keeps this path portable on
      // Botkeep and avoids compiling a platform-specific addon at startup.
      const SQL = await initSqlJs({
        locateFile: fileName => path.join(path.dirname(nodeRequire.resolve('sql.js')), fileName),
      });
      const db = new SQL.Database(fs.readFileSync(legacyPath));
      try {
        const result = db.exec('SELECT id,email,password_hash,created_at FROM users');
        const users: AuthUser[] = result.length === 0 ? [] : result[0].values.map(row => ({
          id: String(row[0]),
          email: String(row[1]),
          password_hash: String(row[2]),
          created_at: Number(row[3]),
        }));
        for (const user of users) {
          const email = user.email.trim().toLowerCase();
          // Existing D1 passwords always win, including after a password change.
          if (!await this.find(email)) await this.create({ ...user, email });
        }
      } finally { db.close(); }
    }
    if (await this.count() === 0) {
      const email = (process.env.USER_EMAIL || '').trim().toLowerCase();
      const password = process.env.USER_PASSWORD || '';
      if (!email || !allowed(email)) throw new Error('Empty account store: USER_EMAIL must be listed in ADMIN_EMAILS');
      if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) throw new Error('Empty account store: USER_PASSWORD must be 12+ characters and at most 72 UTF-8 bytes');
      await this.create({ id: randomUUID(), email, password_hash: await hashPassword(password), created_at: Date.now() }, true);
    }
    const configured = (process.env.USER_EMAIL || '').trim().toLowerCase();
    if (configured) {
      const user = await this.find(configured);
      const matches = user && process.env.USER_PASSWORD
        ? await (await import('../lib/jwt-auth')).comparePassword(process.env.USER_PASSWORD, user.password_hash) : false;
      console.log(`Auth bootstrap check: account=${!!user} operator=${allowed(configured)} configuredPasswordMatches=${!!matches}`);
    }
  }
}
