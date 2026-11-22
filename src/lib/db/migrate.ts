// Forward-only migrations. Each file in ./migrations runs once, in order.
// The number in the file name is stored in `PRAGMA user_version`.

import type { Driver } from './driver';

export interface Migration {
	version: number;
	sql: string;
	/**
	 * True for a migration that rebuilds a table other tables point at.
	 * SQLite can only do that with foreign keys off, and they cannot be turned off inside a transaction.
	 * The file asks for it with a first line of `-- foreign_keys: off`, and must check the keys itself before it ends.
	 */
	foreignKeysOff: boolean;
}

const KEYS_OFF = /^\s*--\s*foreign_keys:\s*off\b/i;

/** Turns { './migrations/0001_init.sql': '...' } into an ordered list. */
export function toMigrations(files: Record<string, string>): Migration[] {
	return Object.entries(files)
		.map(([path, sql]) => {
			const m = /(\d+)[^/]*\.sql$/.exec(path);
			if (!m) throw new Error(`Migration file name has no number: ${path}`);
			return { version: Number(m[1]), sql, foreignKeysOff: KEYS_OFF.test(sql) };
		})
		.sort((a, b) => a.version - b.version);
}

/** Runs every migration above the stored version. Returns how many ran. */
export async function migrate(driver: Driver, migrations: Migration[]): Promise<number> {
	const rows = await driver.query<{ user_version: number }>('PRAGMA user_version');
	const current = rows[0]?.user_version ?? 0;
	let ran = 0;
	for (const m of migrations) {
		if (m.version <= current) continue;
		const batch = [{ sql: m.sql }, { sql: `PRAGMA user_version = ${m.version}` }];
		if (m.foreignKeysOff) {
			await driver.query('PRAGMA foreign_keys = OFF');
			try {
				await driver.batch(batch);
			} finally {
				await driver.query('PRAGMA foreign_keys = ON');
			}
		} else {
			await driver.batch(batch);
		}
		ran++;
	}
	return ran;
}
