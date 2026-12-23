// Tags and people: finds the ones that exist, makes the ones that do not,
// and links them to an item. A mention of a person is only a link.
// It gives that person no access to anything.

import type { Db } from '#lib/db/driver.js';
import type { Tx } from '#lib/db/tx.js';
import { newId } from '#lib/utils/ids.js';

/** "#name" and "@name" in a line of text, each at the start of a word. */
export const TAG_RE = /(^|\s)#([\p{L}\p{N}_-]+)/gu;
export const PERSON_RE = /(^|\s)@([\p{L}\p{N}_-]+)/gu;

/** A line of text split into its words, its tags and the people it mentions. */
export function readRefs(text: string): { text: string; tags: string[]; people: string[] } {
	const tags = [...text.matchAll(TAG_RE)].map((m) => m[2].toLowerCase());
	const people = [...text.matchAll(PERSON_RE)].map((m) => m[2].toLowerCase());
	const rest = text.replace(TAG_RE, ' ').replace(PERSON_RE, ' ').replace(/\s+/g, ' ').trim();
	return { text: rest, tags, people };
}

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

const unique = (names: string[]) => {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const raw of names) {
		const name = raw.replace(/^[#@]/, '').trim();
		const key = name.toLowerCase();
		if (name && !seen.has(key)) {
			seen.add(key);
			out.push(name);
		}
	}
	return out;
};

/** Links tags to an item, making any tag that does not exist yet. */
export async function tagItem(db: Db, tx: Tx, itemId: string, names: string[]): Promise<void> {
	const wanted = unique(names);
	if (wanted.length === 0) return;
	const found = await db.query<{ id: string; name: string }>(
		`SELECT id, name FROM tags WHERE name IN (${marks(wanted.length)})`,
		wanted
	);
	const byName = new Map(found.map((t) => [t.name.toLowerCase(), t.id]));
	for (const name of wanted) {
		let id = byName.get(name.toLowerCase());
		if (!id) {
			id = newId();
			tx.insert('tags', { id, name: name.toLowerCase(), created_at: tx.at }, null);
		}
		tx.upsert('item_tags', { item_id: itemId, tag_id: id }, { deleted_at: null }, itemId);
	}
}

/** Links people to an item, adding any person who is not in the list yet. */
export async function mentionPeople(
	db: Db,
	tx: Tx,
	itemId: string,
	handles: string[]
): Promise<void> {
	const wanted = unique(handles);
	if (wanted.length === 0) return;
	const found = await db.query<{ id: string; handle: string; deleted_at: number | null }>(
		`SELECT id, handle, deleted_at FROM people WHERE handle IN (${marks(wanted.length)})`,
		wanted
	);
	const byHandle = new Map(found.map((p) => [p.handle.toLowerCase(), p.id]));
	// A person who was deleted and is mentioned again is in the list again.
	for (const p of found) {
		if (p.deleted_at !== null) tx.update('people', { id: p.id }, { deleted_at: null }, null, p.id);
	}
	for (const handle of wanted) {
		let id = byHandle.get(handle.toLowerCase());
		if (!id) {
			id = newId();
			const name = handle.charAt(0).toUpperCase() + handle.slice(1);
			tx.insert('people', { id, handle: handle.toLowerCase(), name, created_at: tx.at }, null);
		}
		tx.upsert('item_people', { item_id: itemId, person_id: id }, { deleted_at: null }, itemId);
	}
}

/** SQL fragments that give an item's tags and people as space-separated text. */
export const TAGS_COL = `(SELECT group_concat(g.name, ' ' ORDER BY g.name) FROM item_tags it JOIN tags g ON g.id = it.tag_id WHERE it.item_id = i.id AND it.deleted_at IS NULL)`;
export const PEOPLE_COL = `(SELECT group_concat(p.handle, ' ' ORDER BY p.handle) FROM item_people ip JOIN people p ON p.id = ip.person_id WHERE ip.item_id = i.id AND ip.deleted_at IS NULL)`;

export const splitWords = (text: string | null): string[] => (text ? text.split(' ') : []);
