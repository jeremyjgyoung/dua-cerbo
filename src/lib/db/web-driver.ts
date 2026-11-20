// The browser driver: passes each call to the database worker and waits for the answer.

import type { Driver, OpenInfo, SqlValue, Stmt } from './driver';
import { toObjects } from './sqlite-core';
import type { Req, Res } from './worker';

// A distributive Omit, so each request keeps its own fields.
type Body = Req extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

export function createWebDriver(): Driver {
	const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
	const waiting = new Map<
		number,
		{ resolve: (r: Res & { ok: true }) => void; reject: (e: Error) => void }
	>();
	let nextId = 1;

	worker.onmessage = (ev: MessageEvent<Res>) => {
		const res = ev.data;
		const w = waiting.get(res.id);
		if (!w) return;
		waiting.delete(res.id);
		if (res.ok) w.resolve(res);
		else w.reject(new Error(res.error));
	};
	worker.onerror = (ev) => {
		const err = new Error(ev.message || 'The database worker stopped.');
		for (const w of waiting.values()) w.reject(err);
		waiting.clear();
	};

	const call = (body: Body) =>
		new Promise<Res & { ok: true }>((resolve, reject) => {
			const id = nextId++;
			waiting.set(id, { resolve, reject });
			worker.postMessage({ id, ...body });
		});

	return {
		async open(): Promise<OpenInfo> {
			return (await call({ op: 'open' })).info!;
		},
		async query<T>(sql: string, params: SqlValue[] = []): Promise<T[]> {
			const res = await call({ op: 'query', sql, params });
			return toObjects<T>({ cols: res.cols!, rows: res.rows! });
		},
		async batch(stmts: Stmt[]): Promise<void> {
			await call({ op: 'batch', stmts });
		},
		async exportFile(): Promise<Uint8Array> {
			return (await call({ op: 'export' })).file!;
		},
		async close(): Promise<void> {
			await call({ op: 'close' });
			worker.terminate();
		}
	};
}
