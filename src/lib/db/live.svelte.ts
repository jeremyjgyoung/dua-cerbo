// Live queries: a screen asks a question once and the answer stays current.
// A query names the tables it reads. After any write to one of them it runs again.
//
// Answers are kept after the screen that asked has gone. When the same question is asked
// again (going back to a screen, or two parts of a screen asking the same thing) the rows
// are there at once. The screen is then drawn at its full height in one step, so nothing
// moves under the reader and the scroll position holds.

// The maps and sets here are plain on purpose: they are bookkeeping that nothing on screen
// reads, and a query is looked up while a value is being derived, where state may not change.
/* eslint-disable svelte/prefer-svelte-reactivity */

import { tick } from 'svelte';
import type { Db, SqlValue } from './driver';
import { db } from './index';

export interface Live<T> {
	readonly rows: T[];
	/** False until the first answer arrives. */
	readonly ready: boolean;
	readonly error: unknown;
}

/** How many answers are kept at most. Only the ones no screen is using are dropped. */
const KEEP = 200;

/** One question and its current answer, shared by everything that asks it. */
export class Query<T> {
	// Raw state: rows are replaced as a whole, so they need no deep tracking.
	rows = $state.raw<T[]>([]);
	ready = $state(false);
	error = $state<unknown>(null);

	readonly #db: Db;
	readonly #sql: string;
	readonly #params: SqlValue[];
	readonly #off: () => void;
	/** Each row as text, to tell which rows a new answer changed. */
	#texts: string[] = [];
	#users = 0;
	/** A table changed while no screen was using this answer. */
	#stale = false;
	#running = false;
	#dirty = false;

	constructor(handle: Db, sql: string, params: SqlValue[], tables: readonly string[]) {
		this.#db = handle;
		this.#sql = sql;
		this.#params = params;
		this.#off = handle.subscribe(tables, () => {
			if (this.#users > 0) void this.#run();
			else this.#stale = true;
		});
	}

	get idle(): boolean {
		return this.#users === 0;
	}

	/** A screen starts using the answer. Asks the database only if the answer is missing or old. */
	retain(): void {
		this.#users++;
		if (this.#stale) void this.#run();
		else if (!this.ready && !this.#running) waitFor(this.#run());
	}

	release(): void {
		this.#users--;
	}

	/** Stops listening for changes. Called when the answer is dropped. */
	drop(): void {
		this.#off();
	}

	async #run(): Promise<void> {
		if (this.#running) {
			this.#dirty = true;
			return;
		}
		this.#running = true;
		do {
			this.#dirty = false;
			this.#stale = false;
			try {
				this.#take(await this.#db.query<T>(this.#sql, this.#params));
				this.ready = true;
				this.error = null;
			} catch (e) {
				this.error = e;
			}
		} while (this.#dirty);
		this.#running = false;
	}

	/**
	 * Stores a new answer. A row that did not change stays the same object, and an answer
	 * with no change at all leaves `rows` untouched, so only what changed is drawn again.
	 */
	#take(next: T[]): void {
		const texts = next.map((row) => JSON.stringify(row));
		const known = new Map<string, T>();
		this.#texts.forEach((text, i) => known.set(text, this.rows[i]));

		let same = texts.length === this.#texts.length;
		const rows = next.map((row, i) => {
			if (texts[i] !== this.#texts[i]) same = false;
			return known.get(texts[i]) ?? row;
		});
		this.#texts = texts;
		if (!same) this.rows = rows;
	}
}

// ---- the kept answers ----

let owner: Db | null = null;
const kept = new Map<string, Query<unknown>>();

/** The shared query for this question. Makes it if nobody has asked yet. */
export function queryFor<T>(
	handle: Db,
	sql: string,
	params: SqlValue[],
	tables: readonly string[]
): Query<T> {
	// A database that was closed and opened again starts with nothing kept.
	if (handle !== owner) {
		for (const q of kept.values()) q.drop();
		kept.clear();
		owner = handle;
	}

	const key = sql + '\n' + JSON.stringify(params);
	let query = kept.get(key) as Query<T> | undefined;
	if (query) {
		// Move it to the end: the map's order is from least to most recently asked.
		kept.delete(key);
	} else {
		query = new Query<T>(handle, sql, params, tables);
	}
	kept.set(key, query);

	if (kept.size > KEEP) {
		for (const [k, q] of kept) {
			if (kept.size <= KEEP) break;
			if (q.idle && q !== query) {
				q.drop();
				kept.delete(k);
			}
		}
	}
	return query;
}

// ---- first answers ----

const first = new Set<Promise<void>>();

function waitFor(answer: Promise<void>): void {
	first.add(answer);
	void answer.finally(() => first.delete(answer));
}

/**
 * Resolves when every query on screen has had its first answer.
 * The app shell waits for this before it shows a new screen.
 */
export async function settled(): Promise<void> {
	while (first.size) {
		await Promise.all([...first]);
		// An answer can lead to the next question, such as a list and then its first row.
		await tick();
	}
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
	const query = $derived(queryFor<T>(db(), sql, params(), tables));

	// When the values change, the last answer stays on screen until the new one arrives.
	let shown: Query<T> | null = null;
	const view = $derived.by(() => {
		if (query.ready || !shown) shown = query;
		return shown;
	});

	$effect(() => {
		const q = query;
		q.retain();
		return () => q.release();
	});

	return {
		get rows() {
			return view.rows;
		},
		get ready() {
			return view.ready;
		},
		get error() {
			return query.error;
		}
	};
}
