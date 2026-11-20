// Opens the database for the app and holds the one open handle.
// Only one browser tab can use the database at a time (the storage allows one
// connection), so a tab first takes a lock. A second tab can ask to take over.

import { createDb, type Db } from './driver';
import { migrate } from './migrate';
import { MIGRATIONS } from './schema';
import { createWebDriver } from './web-driver';
import { newId } from '#lib/utils/ids.js';

const LOCK = 'dua-cerbo-db';
const CHANNEL = 'dua-cerbo-control';

let current: Db | null = null;
let deviceId = '';
let releaseLock: (() => void) | null = null;
let channel: BroadcastChannel | null = null;

/** The open database. Screens are only shown once it is open. */
export function db(): Db {
	if (!current) throw new Error('The database is not open yet.');
	return current;
}

/** An ID for this browser, written on every change. Sync will need it. */
export function device(): string {
	return deviceId;
}

export type OpenResult =
	| { status: 'ready'; persistent: boolean }
	| { status: 'elsewhere' } // another tab has the database
	| { status: 'error'; message: string };

function takeLock(wait: boolean): Promise<boolean> {
	return new Promise((resolve) => {
		if (!('locks' in navigator)) {
			resolve(true);
			return;
		}
		void navigator.locks.request(LOCK, wait ? {} : { ifAvailable: true }, (lock) => {
			if (!lock) {
				resolve(false);
				return;
			}
			resolve(true);
			// The lock is held until this promise settles.
			return new Promise<void>((done) => {
				releaseLock = done;
			});
		});
	});
}

async function start(): Promise<OpenResult> {
	try {
		const driver = createWebDriver();
		const info = await driver.open();
		await migrate(driver, MIGRATIONS);
		const handle = createDb(driver, info);

		const meta = await handle.query<{ value: string }>(
			"SELECT value FROM meta WHERE key = 'device_id'"
		);
		if (meta.length) {
			deviceId = meta[0].value;
		} else {
			deviceId = newId();
			await handle.write(
				[{ sql: "INSERT INTO meta (key, value) VALUES ('device_id', ?)", params: [deviceId] }],
				['meta']
			);
		}

		current = handle;
		if (info.persistent && navigator.storage?.persist) {
			// Ask the browser not to clear the data when it is short of space.
			void navigator.storage.persist().catch(() => {});
		}
		return { status: 'ready', persistent: info.persistent };
	} catch (err) {
		if (releaseLock) releaseLock();
		releaseLock = null;
		return { status: 'error', message: err instanceof Error ? err.message : String(err) };
	}
}

/**
 * Opens the database if no other tab has it.
 * `onTakenOver` is called if another tab later takes the database from this one.
 */
export async function openDb(onTakenOver: () => void): Promise<OpenResult> {
	if (current) return { status: 'ready', persistent: current.info.persistent };
	listen(onTakenOver);
	if (!(await takeLock(false))) return { status: 'elsewhere' };
	return start();
}

/** Asks the tab that has the database to let go, then opens it here. */
export async function takeOver(onTakenOver: () => void): Promise<OpenResult> {
	listen(onTakenOver);
	channel?.postMessage('take-over');
	await takeLock(true);
	return start();
}

function listen(onTakenOver: () => void): void {
	if (channel || typeof BroadcastChannel === 'undefined') return;
	channel = new BroadcastChannel(CHANNEL);
	channel.onmessage = async (ev) => {
		if (ev.data !== 'take-over' || !current) return;
		const handle = current;
		current = null;
		onTakenOver();
		try {
			await handle.close();
		} finally {
			if (releaseLock) releaseLock();
			releaseLock = null;
		}
	};
}

/**
 * Deletes the stored database and reloads the page. For development and tests only:
 * it is how to get the first-run state back.
 */
export async function resetAll(): Promise<void> {
	if (current) await current.close();
	current = null;
	if (releaseLock) releaseLock();
	releaseLock = null;
	const root = await navigator.storage.getDirectory();
	await root.removeEntry('.dua-cerbo', { recursive: true }).catch(() => {});
	location.reload();
}
