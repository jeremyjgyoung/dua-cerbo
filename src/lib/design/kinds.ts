// The one registry. Every area of the app and every kind of item is listed here once.
// The sidebar, the bar, panel headers, search and export all read this file,
// so a new kind is one new entry, not an edit in ten places.

export type AreaId =
	| 'today'
	| 'inbox'
	| 'tasks'
	| 'trackers'
	| 'calendar'
	| 'journal'
	| 'notes'
	| 'saved'
	| 'tags'
	| 'people';

export type ItemKind =
	| 'todo'
	| 'event'
	| 'journal'
	| 'note'
	| 'saved'
	| 'capture'
	| 'project'
	| 'checklist'
	| 'grocery'
	| 'buy'
	| 'tracker';

export interface Area {
	id: AreaId;
	label: string;
	route: string;
	/** Shown in the sidebar. Tags are reached from the tag list instead. */
	inNav: boolean;
	/** False until the area has its own screen. */
	built: boolean;
}

export const AREAS: Area[] = [
	{ id: 'today', label: 'Today', route: '/', inNav: true, built: true },
	{ id: 'inbox', label: 'Inbox', route: '/inbox', inNav: true, built: true },
	{ id: 'tasks', label: 'Tasks', route: '/tasks', inNav: true, built: true },
	// Trackers has no screen of its own: its link opens the first of the screens listed under it.
	{ id: 'trackers', label: 'Trackers', route: '/trackers', inNav: true, built: true },
	{ id: 'calendar', label: 'Calendar', route: '/calendar', inNav: true, built: true },
	{ id: 'journal', label: 'Journal', route: '/journal', inNav: true, built: true },
	{ id: 'notes', label: 'Notes', route: '/notes', inNav: true, built: true },
	{ id: 'saved', label: 'Media', route: '/media', inNav: true, built: true },
	{ id: 'tags', label: 'Tags', route: '/tags', inNav: false, built: true },
	// People are not an area of items. They are listed here so their screens get colours.
	{ id: 'people', label: 'People', route: '/shared', inNav: false, built: true }
];

export const areaById = (id: AreaId): Area => AREAS.find((a) => a.id === id)!;

export interface Kind {
	kind: ItemKind;
	area: AreaId;
	/** "to-do", as in "adds a to-do". */
	noun: string;
	/** The bar command and its short forms. Captures have none: plain text with Shift+Enter makes one. */
	command?: string;
	aliases?: string[];
	/** What the bar says while this command is typed. */
	modeLabel?: string;
	/** "Tasks", as in "adds a to-do to Tasks". */
	where: string;
	/** Whether a time of day means something for this kind. */
	timed: boolean;
	/** The per-kind table that holds the fields `items` does not have. */
	table: string | null;
	/** False for a command that has no button in the bar. It still works when typed. */
	button?: boolean;
}

export const KINDS: Kind[] = [
	{
		kind: 'todo',
		area: 'tasks',
		noun: 'to-do',
		command: '/to-do',
		aliases: ['/todo', '/t'],
		modeLabel: 'adding a to-do',
		where: 'Tasks',
		timed: true,
		table: 'todos'
	},
	{
		kind: 'note',
		area: 'notes',
		noun: 'note',
		command: '/note',
		aliases: ['/n'],
		modeLabel: 'adding a note',
		where: 'Notes',
		timed: false,
		table: null
	},
	{
		kind: 'journal',
		area: 'journal',
		noun: 'line',
		command: '/journal',
		aliases: ['/j'],
		modeLabel: 'adding a journal line',
		where: 'the journal for today',
		timed: false,
		table: 'journals'
	},
	{
		kind: 'event',
		area: 'calendar',
		noun: 'event',
		command: '/event',
		aliases: ['/e'],
		modeLabel: 'adding an event',
		where: 'Calendar',
		timed: true,
		table: 'events'
	},
	{
		kind: 'saved',
		area: 'saved',
		noun: 'link',
		command: '/save',
		aliases: ['/s'],
		modeLabel: 'saving a link',
		where: 'Media',
		timed: false,
		table: 'media'
	},
	{
		kind: 'capture',
		area: 'inbox',
		noun: 'capture',
		where: 'the inbox',
		timed: false,
		table: null
	},
	// A thing on the grocery list. It lives under Tasks, and it is never a task of a day.
	{
		kind: 'grocery',
		area: 'tasks',
		noun: 'thing',
		command: '/grocery',
		aliases: ['/g'],
		modeLabel: 'adding to grocery',
		where: 'Grocery',
		timed: false,
		table: 'grocery_items'
	},
	// A thing clipped to buy later. With a day to buy it by, it shows on that day.
	{
		kind: 'buy',
		area: 'tasks',
		noun: 'clip',
		command: '/buy',
		aliases: ['/b'],
		modeLabel: 'clipping to buy',
		where: 'To buy',
		timed: false,
		table: 'buys'
	},
	// A project is a named list of to-dos. A checklist is a list that is used again and again.
	// Both live under Tasks. Their commands work when typed, and have no button in the bar.
	{
		kind: 'project',
		area: 'tasks',
		noun: 'project',
		command: '/project',
		aliases: ['/p'],
		modeLabel: 'adding a project',
		where: 'Projects',
		timed: false,
		table: 'projects',
		button: false
	},
	{
		kind: 'checklist',
		area: 'tasks',
		noun: 'checklist',
		// The command uses a checklist: it makes a to-do from it, on the day that is typed.
		command: '/checklist',
		aliases: ['/c'],
		modeLabel: 'using a checklist',
		where: 'Checklists',
		timed: true,
		button: false,
		table: null
	},
	// A tracker is a thing that is logged each time it happens: a nap, a watered plant.
	// It counts from the last time, not from the calendar. "/log" writes down one time.
	{
		kind: 'tracker',
		area: 'trackers',
		noun: 'tracker',
		command: '/track',
		aliases: ['/tr'],
		modeLabel: 'adding a tracker',
		where: 'Trackers',
		timed: false,
		table: 'trackers',
		button: false
	}
];

/** Every kind an item may have. The database trusts this list: it has no list of its own. */
export const ITEM_KINDS: readonly ItemKind[] = KINDS.map((k) => k.kind);

/**
 * The screens under an area. The sidebar shows them as indented links and every screen of the
 * area shows them as one row of tabs, so a new screen is one new entry here.
 */
export interface AreaView {
	id: string;
	label: string;
	route: string;
	/** False for a screen the sidebar does not list: the area's own screen, or one that is a tab only. */
	inSidebar: boolean;
}

export const TASK_VIEWS: AreaView[] = [
	// The first one is Tasks itself, so the sidebar does not list it a second time.
	{ id: 'week', label: 'Today and week', route: '/tasks', inSidebar: false },
	{ id: 'projects', label: 'Projects', route: '/tasks/projects', inSidebar: true },
	{ id: 'checklists', label: 'Checklists', route: '/tasks/checklists', inSidebar: true },
	{ id: 'grocery', label: 'Grocery', route: '/tasks/grocery', inSidebar: true },
	{ id: 'buy', label: 'To buy', route: '/tasks/buy', inSidebar: true }
];

/**
 * The three kinds of tracker. A habit is a to-do that repeats and the timer times a to-do,
 * so both still read the to-dos. They are here because each one tracks something over time.
 */
export const TRACKER_VIEWS: AreaView[] = [
	{ id: 'habits', label: 'Habits', route: '/trackers/habits', inSidebar: true },
	{ id: 'time', label: 'Time', route: '/trackers/time', inSidebar: true },
	{ id: 'custom', label: 'Custom', route: '/trackers/custom', inSidebar: true }
];

/** The areas that have screens under them. */
export const AREA_VIEWS: Partial<Record<AreaId, AreaView[]>> = {
	tasks: TASK_VIEWS,
	trackers: TRACKER_VIEWS
};

export const kindOf = (kind: ItemKind): Kind => KINDS.find((k) => k.kind === kind)!;

/** The kinds that the bar can add with a slash command, in the order the bar shows them. */
export const COMMAND_KINDS = KINDS.filter((k) => k.command);

export function kindForCommand(word: string): Kind | null {
	const w = word.toLowerCase();
	return COMMAND_KINDS.find((k) => k.command === w || k.aliases!.includes(w)) ?? null;
}
