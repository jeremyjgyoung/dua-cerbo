// What the screens call to change data. Each function uses the open database
// and this device's ID, so components do not pass them around.

import { addItem, type NewItem } from './data/add';
import { setHabitDay, type Record } from './data/habits';
import { sortCapture, type SortKind } from './data/inbox';
import { addLink, removeLink, updateItem, type ItemPatch } from './data/items';
import { saveJournal } from './data/journal';
import { updatePerson, type PersonPatch } from './data/people';
import { updateMedia, type MediaPatch } from './data/saved';
import { renameTag } from './data/tags';
import { deleteItem, setDone, updateTodo, type TodoPatch } from './data/tasks';
import { db, device } from './db';
import type { Day } from './utils/dates';

export const actions = {
	add: (item: NewItem) => addItem(db(), device(), item),
	setDone: (id: string, done: boolean) => setDone(db(), device(), id, done),
	updateTodo: (id: string, patch: TodoPatch) => updateTodo(db(), device(), id, patch),
	updateItem: (id: string, patch: ItemPatch) => updateItem(db(), device(), id, patch),
	deleteItem: (id: string) => deleteItem(db(), device(), id),
	setHabitDay: (id: string, day: Day, state: Record) => setHabitDay(db(), device(), id, day, state),
	saveJournal: (day: Day, body: string) => saveJournal(db(), device(), day, body),
	updatePerson: (id: string, patch: PersonPatch) => updatePerson(db(), device(), id, patch),
	sortCapture: (id: string, kind: SortKind, today: Day) =>
		sortCapture(db(), device(), id, kind, today),
	addLink: (fromId: string, toId: string) => addLink(db(), device(), fromId, toId),
	removeLink: (linkId: string, fromId: string) => removeLink(db(), device(), linkId, fromId),
	updateMedia: (id: string, patch: MediaPatch) => updateMedia(db(), device(), id, patch),
	renameTag: (oldName: string, newName: string) => renameTag(db(), device(), oldName, newName)
};
