// What the screens call to change data. Each function uses the open database
// and this device's ID, so components do not pass them around.

import { addItem, type NewItem } from './data/add';
import { setHabitDay, type Record } from './data/habits';
import { saveJournal } from './data/journal';
import { updatePerson, type PersonPatch } from './data/people';
import { deleteItem, setDone, updateTodo, type TodoPatch } from './data/tasks';
import { db, device } from './db';
import type { Day } from './utils/dates';

export const actions = {
	add: (item: NewItem) => addItem(db(), device(), item),
	setDone: (id: string, done: boolean) => setDone(db(), device(), id, done),
	updateTodo: (id: string, patch: TodoPatch) => updateTodo(db(), device(), id, patch),
	deleteItem: (id: string) => deleteItem(db(), device(), id),
	setHabitDay: (id: string, day: Day, state: Record) => setHabitDay(db(), device(), id, day, state),
	saveJournal: (day: Day, body: string) => saveJournal(db(), device(), day, body),
	updatePerson: (id: string, patch: PersonPatch) => updatePerson(db(), device(), id, patch)
};
