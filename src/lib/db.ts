import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
export const dataDir = () => path.resolve(/* turbopackIgnore: true */ process.env.WANDERLUST_DATA_DIR || './data');
let connection: Database.Database | undefined;
export function db() {
  if (!connection) {
    fs.mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
    const file = path.join(dataDir(), 'wanderlust.sqlite');
    connection = new Database(file, { timeout: 5000 });
    fs.chmodSync(file, 0o600);
    connection.pragma('journal_mode = WAL');
    connection.pragma('foreign_keys = ON');
    connection.pragma('synchronous = FULL');
  }
  return connection;
}
export function closeDb() { connection?.close(); connection = undefined; }
export function now() { return new Date().toISOString(); }
export function maintenance() { return (db().prepare("SELECT value FROM app_settings WHERE key='maintenance'").get() as {value:string})?.value === '1'; }
