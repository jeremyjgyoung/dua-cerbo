// The one registry. Every area of the app and every kind of item is listed here once.
// The sidebar, the bar, panel headers, search and export all read this file,
// so a new kind is one new entry, not an edit in ten places.

export type AreaId =
	'today' | 'inbox' | 'tasks' | 'calendar' | 'journal' | 'notes' | 'saved' | 'tags' | 'people';

export type ItemKind = 'todo' | 'event' | 'journal' | 'note' | 'saved' | 'capture';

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
	{ id: 'inbox', label: 'Inbox', route: '/inbox', inNav: true, built: false },
	{ id: 'tasks', label: 'Tasks', route: '/tasks', inNav: true, built: true },
	{ id: 'calendar', label: 'Calendar', route: '/calendar', inNav: true, built: false },
	{ id: 'journal', label: 'Journal', route: '/journal', inNav: true, built: false },
	{ id: 'notes', label: 'Notes', route: '/notes', inNav: true, built: false },
	{ id: 'saved', label: 'Saved', route: '/saved', inNav: true, built: false },
	{ id: 'tags', label: 'Tags', route: '/tags', inNav: false, built: false },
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
		where: 'Saved',
		timed: false,
		table: 'media'
	},
	{ kind: 'capture', area: 'inbox', noun: 'capture', where: 'the inbox', timed: false, table: null }
];

export const kindOf = (kind: ItemKind): Kind => KINDS.find((k) => k.kind === kind)!;

/** The kinds that the bar can add with a slash command, in the order the bar shows them. */
export const COMMAND_KINDS = KINDS.filter((k) => k.command);

export function kindForCommand(word: string): Kind | null {
	const w = word.toLowerCase();
	return COMMAND_KINDS.find((k) => k.command === w || k.aliases!.includes(w)) ?? null;
}
