// What the screens call to change data. Each function uses the open database
// and this device's ID, so components do not pass them around.

import { addItem, type NewItem } from './data/add';
import { changeRepeat, setHabitDay, type Record } from './data/habits';
import {
	addGrocery,
	addRecipe,
	addStore,
	clearBasket,
	moveStoreSection,
	removeGrocery,
	removeStore,
	renameStore,
	updateGrocery,
	type GroceryPatch,
	resetOrder,
	setGot,
	setSection,
	setStore,
	takeOffRecipe,
	type NewGrocery,
	type NewRecipe
} from './data/grocery';
import { sortCapture, type SortKind } from './data/inbox';
import { addHeard, type Heard } from './data/voice';
import { addBuy, updateBuy, type BuyPatch, type NewBuy } from './data/buy';
import {
	addChecklist,
	addForThisTime,
	addGroup,
	addThing,
	copyChecklist,
	decide,
	leaveOut,
	moveGroup,
	moveThing,
	putBack,
	removeGroup,
	renameGroup,
	saveAsChecklist,
	updateThing,
	useChecklist,
	type NewChecklist,
	type ThingPatch,
	type UseOptions
} from './data/checklists';
import { addLink, removeLink, updateItem, type ItemPatch } from './data/items';
import { saveJournal } from './data/journal';
import { addPhoto, clearEntry, removePhoto, type NewPhoto } from './data/photos';
import { deletePerson, updatePerson, type PersonPatch } from './data/people';
import { updateMedia, type MediaPatch } from './data/saved';
import {
	addProject,
	addSection,
	deleteProject,
	moveSection,
	removeSection,
	renameSection,
	todoToProject,
	updateProject,
	type NewProject,
	type ProjectPatch
} from './data/projects';
import { updateEvent, type EventPatch } from './data/calendar';
import { deleteTag, renameTag } from './data/tags';
import {
	addAlert,
	addLog,
	addTracker,
	logNow,
	removeAlert,
	removeLog,
	updateAlert,
	updateLog,
	updateTracker,
	type LogPatch,
	type NewAlert,
	type NewLog,
	type NewTracker,
	type TrackerPatch
} from './data/trackers';
import {
	addStep,
	canHoldSteps,
	deleteItem,
	moveTodo,
	nestOut,
	nestUnder,
	setDone,
	settleNewStep,
	updateTodo,
	type TodoPatch
} from './data/tasks';
import { db, device } from './db';
import type { Section } from './grocery/sections';
import type { Day } from './utils/dates';

/**
 * Runs one job after the one before it has ended. For a change that first looks for a row
 * and then adds one: two of them at once would both find nothing and both add.
 */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
	const next = turn.then(job, job);
	turn = next.catch(() => {});
	return next;
}

const each = {
	add: (item: NewItem) => addItem(db(), device(), item),
	/** Keeps what was said as a capture in the inbox, with its recording. */
	addHeard: (heard: Heard) => addHeard(db(), device(), heard),
	/** Ticking a to-do that is being timed stops its timer: the timer sees that itself. */
	setDone: (id: string, done: boolean) => setDone(db(), device(), id, done),
	updateTodo: (id: string, patch: TodoPatch) => updateTodo(db(), device(), id, patch),
	updateItem: (id: string, patch: ItemPatch) => updateItem(db(), device(), id, patch),
	/** Pins an item, or takes the pin off. Pinned checklists are on top of their list. */
	pinItem: (id: string, on: boolean) => updateItem(db(), device(), id, { pinned: on }),
	deleteItem: (id: string) => deleteItem(db(), device(), id),
	addStep: (parentId: string, title: string) => addStep(db(), device(), parentId, title),
	nestUnder: (id: string, parentId: string) => nestUnder(db(), device(), id, parentId),
	nestOut: (id: string) => nestOut(db(), device(), id),
	/** Moves a to-do earlier (-1) or later (1) among its steps or in its section of a project. */
	moveTodo: (id: string, by: -1 | 1) => moveTodo(db(), device(), id, by),
	/**
	 * Adds a to-do as a step of another, with all the fields a to-do can have.
	 * Without a day word it has no day and follows the to-do above it.
	 * Returns null when that to-do cannot take a step.
	 */
	async addUnder(parentId: string, item: NewItem): Promise<string | null> {
		if (!(await canHoldSteps(db(), parentId))) return null;
		const id = await addItem(db(), device(), {
			...item,
			kind: 'todo',
			parentId,
			day: item.day === undefined ? null : item.day,
			repeat: null
		});
		await settleNewStep(db(), device(), id, parentId);
		return id;
	},
	setHabitDay: (id: string, day: Day, state: Record) => setHabitDay(db(), device(), id, day, state),
	/** Another repeat rule for a habit, from today on. The days before keep the rule they had. */
	changeRepeat: (id: string, repeat: string, today: Day) =>
		changeRepeat(db(), device(), id, repeat, today),
	saveJournal: (day: Day, body: string) => saveJournal(db(), device(), day, body),
	/** Adds a photo to a day of the journal. The day gets an entry if it has none. */
	addPhoto: (day: Day, photo: NewPhoto) => addPhoto(db(), device(), day, photo),
	removePhoto: (id: string) => removePhoto(db(), device(), id),
	/** Deletes a day's entry: its text and its photos. */
	clearEntry: (day: Day) => clearEntry(db(), device(), day),
	updatePerson: (id: string, patch: PersonPatch) => updatePerson(db(), device(), id, patch),
	/** Takes a person off your list, and their mentions off the items. The items stay. */
	deletePerson: (id: string) => deletePerson(db(), device(), id),
	sortCapture: (id: string, kind: SortKind, today: Day) =>
		sortCapture(db(), device(), id, kind, today),
	addLink: (fromId: string, toId: string) => addLink(db(), device(), fromId, toId),
	removeLink: (linkId: string, fromId: string) => removeLink(db(), device(), linkId, fromId),
	addTracker: (t: NewTracker) => addTracker(db(), device(), t),
	updateTracker: (id: string, patch: TrackerPatch) => updateTracker(db(), device(), id, patch),
	/** Writes down one time of a tracker, with the times that are given. */
	logTracker: (id: string, log: NewLog = {}) => addLog(db(), device(), id, log),
	/** The one button of a tracker: logs it now, or starts or ends a span. */
	logNow: (id: string, amount: number | null = null) => logNow(db(), device(), id, amount),
	updateLog: (logId: string, itemId: string, patch: LogPatch) =>
		updateLog(db(), device(), logId, itemId, patch),
	removeLog: (logId: string, itemId: string) => removeLog(db(), device(), logId, itemId),
	addAlert: (itemId: string, alert: NewAlert) => addAlert(db(), device(), itemId, alert),
	updateAlert: (alertId: string, itemId: string, patch: Omit<NewAlert, 'kind'>) =>
		updateAlert(db(), device(), alertId, itemId, patch),
	removeAlert: (alertId: string, itemId: string) => removeAlert(db(), device(), alertId, itemId),
	updateMedia: (id: string, patch: MediaPatch) => updateMedia(db(), device(), id, patch),
	renameTag: (oldName: string, newName: string) => renameTag(db(), device(), oldName, newName),
	deleteTag: (name: string) => deleteTag(db(), device(), name),
	updateEvent: (id: string, patch: EventPatch) => updateEvent(db(), device(), id, patch),
	addProject: (p: NewProject) => addProject(db(), device(), p),
	updateProject: (id: string, patch: ProjectPatch) => updateProject(db(), device(), id, patch),
	deleteProject: (id: string) => deleteProject(db(), device(), id),
	todoToProject: (id: string) => todoToProject(db(), device(), id),
	addSection: (projectId: string, name: string) => addSection(db(), device(), projectId, name),
	renameSection: (projectId: string, sectionId: string, name: string) =>
		renameSection(db(), device(), projectId, sectionId, name),
	removeSection: (projectId: string, sectionId: string) =>
		removeSection(db(), device(), projectId, sectionId),
	moveSection: (projectId: string, sectionId: string, by: -1 | 1) =>
		moveSection(db(), device(), projectId, sectionId, by),
	addChecklist: (c: NewChecklist) => addChecklist(db(), device(), c),
	copyChecklist: (id: string, title: string) => copyChecklist(db(), device(), id, title),
	addGroup: (listId: string, name: string) => addGroup(db(), device(), listId, name),
	renameGroup: (listId: string, groupId: string, name: string) =>
		renameGroup(db(), device(), listId, groupId, name),
	removeGroup: (listId: string, groupId: string) => removeGroup(db(), device(), listId, groupId),
	moveGroup: (listId: string, groupId: string, by: -1 | 1) =>
		moveGroup(db(), device(), listId, groupId, by),
	addThing: (listId: string, groupId: string | null, name: string) =>
		addThing(db(), device(), listId, groupId, name),
	updateThing: (listId: string, thingId: string, patch: ThingPatch) =>
		updateThing(db(), device(), listId, thingId, patch),
	moveThing: (listId: string, thingId: string, by: -1 | 1) =>
		moveThing(db(), device(), listId, thingId, by),
	useChecklist: (listId: string, opt: UseOptions) => useChecklist(db(), device(), listId, opt),
	leaveOut: (stepId: string) => leaveOut(db(), device(), stepId),
	putBack: (stepId: string) => putBack(db(), device(), stepId),
	addForThisTime: (useId: string, name: string, group: string) =>
		addForThisTime(db(), device(), useId, name, group),
	decide: (stepId: string, choice: 'list' | 'once' | null) =>
		decide(db(), device(), stepId, choice),
	saveAsChecklist: (todoId: string) => saveAsChecklist(db(), device(), todoId),
	addBuy: (b: NewBuy) => addBuy(db(), device(), b),
	updateBuy: (id: string, patch: BuyPatch) => updateBuy(db(), device(), id, patch),
	/** Two things of one name become one thing, which is one reason every change takes its turn. */
	addGrocery: (g: NewGrocery) => addGrocery(db(), device(), g),
	setGot: (id: string, got: boolean) => setGot(db(), device(), id, got),
	setSection: (id: string, section: string) => setSection(db(), device(), id, section),
	removeGrocery: (id: string) => removeGrocery(db(), device(), id),
	updateGrocery: (id: string, patch: GroceryPatch) => updateGrocery(db(), device(), id, patch),
	renameStore: (storeId: string, name: string) => renameStore(db(), device(), storeId, name),
	removeStore: (storeId: string) => removeStore(db(), device(), storeId),
	clearBasket: () => clearBasket(db(), device()),
	addRecipe: (r: NewRecipe) => addRecipe(db(), device(), r),
	takeOffRecipe: (title: string) => takeOffRecipe(db(), device(), title),
	setStore: (storeId: string) => setStore(db(), storeId),
	moveStoreSection: (storeId: string, order: readonly Section[], section: Section, by: -1 | 1) =>
		moveStoreSection(db(), storeId, order, section, by),
	resetOrder: (storeId: string) => resetOrder(db(), storeId),
	addStore: (name: string, order: readonly Section[]) => addStore(db(), device(), name, order)
};

type InTurn<T> = {
	[K in keyof T]: T[K] extends (...args: infer A) => infer R
		? (...args: A) => Promise<Awaited<R>>
		: never;
};

/**
 * Every change waits for the change before it. A change that makes a new tag or a new person
 * first looks whether there is one: two at once would both find none and both make it, and the
 * second would fail. No action here calls another action, so none waits for itself.
 */
export const actions = Object.fromEntries(
	Object.entries(each).map(([name, fn]) => [
		name,
		(...args: unknown[]) => inTurn(() => (fn as (...a: unknown[]) => Promise<unknown>)(...args))
	])
) as InTurn<typeof each>;
