// Live queries: a screen asks a question once and the answer stays current.
// A query names the tables it reads. After any write to one of them it runs again.

import type { SqlValue } from './driver';
import { db } from './index';

export interface Live<T> {
	readonly rows: T[];
	/** False until the first answer arrives. */
	readonly ready: boolean;
	readonly error: unknown;
}

/**
 * Call while a component is being set up.
 * `params` is a function so the query runs again when the values it reads change.
 */
export function liveQuery<T>(
	sql: string,
	params: () => SqlValue[],
	tables: readonly string[]
): Live<T> {
	// Raw state: rows are replaced as a whole, so they need no deep tracking.
	let rows = $state.raw<T[]>([]);
	let ready = $state(false);
	let error = $state<unknown>(null);

	$effect(() => {
		const p = params();
		let dead = false;
		let running = false;
		let dirty = false;

		const run = async () => {
			if (running) {
				dirty = true;
				return;
			}
			running = true;
			do {
				dirty = false;
				try {
					const r = await db().query<T>(sql, p);
					if (!dead) {
						rows = r;
						ready = true;
						error = null;
					}
				} catch (e) {
					if (!dead) error = e;
				}
			} while (dirty && !dead);
			running = false;
		};

		void run();
		const off = db().subscribe(tables, () => void run());
		return () => {
			dead = true;
			off();
		};
	});

	return {
		get rows() {
			return rows;
		},
		get ready() {
			return ready;
		},
		get error() {
			return error;
		}
	};
}
