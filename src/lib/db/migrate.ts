// Forward-only migrations. Each file in ./migrations runs once, in order.
// The number in the file name is stored in `PRAGMA user_version`.

import type { Driver } from './driver';

export interface Migration {
	version: number;
	sql: string;
}

/** Turns { './migrations/0001_init.sql': '...' } into an ordered list. */
export function toMigrations(files: Record<string, string>): Migration[] {
	return Object.entries(files)
		.map(([path, sql]) => {
			const m = /(\d+)[^/]*\.sql$/.exec(path);
			if (!m) throw new Error(`Migration file name has no number: ${path}`);
			return { version: Number(m[1]), sql };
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
		await driver.batch([{ sql: m.sql }, { sql: `PRAGMA user_version = ${m.version}` }]);
		ran++;
	}
	return ran;
}
