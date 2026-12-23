// Does what the bar's text asks for: adds the item, starts the timer, or logs the tracker.
// One path for a command that was typed and Enter pressed, and for one that was spoken.
// The bar shows what will happen before Enter. A spoken command cannot be looked at first,
// so when nothing is done the answer also says why.

import { resolve } from '$app/paths';
import { actions } from '#lib/actions.js';
import { db, device } from '#lib/db/index.js';
import { parseClip, priceText } from '#lib/data/buy.js';
import { CHECKLISTS_SQL, readChecklistAsk } from '#lib/data/checklists.js';
import { PROJECT_CHOICES_SQL, matchProject } from '#lib/data/projects.js';
import { likeContains } from '#lib/data/search.js';
import { SPACE_CHOICES_SQL, addSpace, cleanSpaceName, type SpaceChoice } from '#lib/data/spaces.js';
import { FIND_OPEN_TODO_SQL, FIND_TODO_SQL } from '#lib/data/tasks.js';
import { matchTracker, parseLog, waitText } from '#lib/data/tracker-words.js';
import { RUNNING_LOG_SQL, TRACKERS_SQL, afterAlert, type TrackerRow } from '#lib/data/trackers.js';
import { amountText, parseIngredient } from '#lib/grocery/ingredients.js';
import { sectionFor } from '#lib/grocery/sections.js';
import { spaceSwitch } from '#lib/spaces/switch.svelte.js';
import { timer } from '#lib/timer/timer.svelte.js';
import { clockTime, type Day } from '#lib/utils/dates.js';
import type { Parsed } from './parse';
import type { BarNote } from './state.svelte.js';

export interface Ran {
	/** False when nothing was done: the words do not say enough yet, or point at nothing. */
	done: boolean;
	/** What to tell the person. When nothing was done, it is set only if they must be told. */
	note?: BarNote;
	/** The screen that shows what was made. The bar goes there; a spoken command stays put. */
	goto?: string;
	/** Why nothing was done, in words that fit after "because". */
	why?: string;
}

export interface RunOptions {
	today: Day;
	/** On a project's screen: the project that a new to-do goes into unless it names another. */
	into?: { id: string; title: string };
}

type Named = { id: string; title: string };

const no = (why: string): Ran => ({ done: false, why });

export async function runBar(p: Parsed, opt: RunOptions): Promise<Ran> {
	if (p.mode === 'start') {
		// The words point at a to-do that is open, and the timer starts on it.
		if (!p.query) {
			// "/start" with no words: the time is on no to-do yet, and can be put on one afterwards.
			await timer.startFree();
			return {
				done: true,
				note: { text: 'the timer is running, on no to-do yet', area: 'trackers' }
			};
		}
		const found = await db().query<Named>(FIND_OPEN_TODO_SQL, [likeContains(p.query), p.query]);
		const todo = found[0];
		if (!todo) return no(`no open to-do matches "${p.query}"`);
		await timer.start(todo.id);
		return {
			done: true,
			note: { text: `the timer is running on: ${todo.title}`, area: 'trackers' }
		};
	}

	if (p.mode === 'log') {
		// The words point at a tracker, and one time of it is written down.
		const typed = parseLog(p.query, opt.today, Date.now());
		const trackers = await db().query<TrackerRow>(TRACKERS_SQL);
		const t = matchTracker(
			typed.query,
			trackers.filter((x) => !x.stopped_at)
		);
		if (!t) return no(typed.query ? `no tracker matches "${typed.query}"` : 'no tracker was named');
		let text: string;
		if (t.log_kind === 'span') {
			const running =
				(await db().query<{ id: string; started_at: number }>(RUNNING_LOG_SQL, [t.id]))[0] ?? null;
			if (typed.start !== null && typed.end !== null) {
				await actions.logTracker(t.id, { start: typed.start, end: typed.end });
				text = `logged ${t.title}: ${clockTime(typed.start)} to ${clockTime(typed.end)}`;
			} else if (typed.start !== null && running) {
				const end = Math.max(typed.start, running.started_at);
				await actions.updateLog(running.id, t.id, { end });
				text = `ended ${t.title} at ${clockTime(end)}`;
			} else if (typed.start !== null) {
				await actions.logTracker(t.id, { start: typed.start, end: null });
				text = `started ${t.title} at ${clockTime(typed.start)}`;
			} else {
				text = `${await actions.logNow(t.id)} ${t.title}`;
			}
		} else {
			// An amount needs its number. Nothing is logged until there is one.
			if (t.log_kind === 'amount' && typed.amount === null) return no(`${t.title} needs an amount`);
			await actions.logTracker(t.id, {
				start: typed.start ?? undefined,
				amount: t.log_kind === 'amount' ? typed.amount : null
			});
			text = `logged ${t.title}${typed.start !== null ? ` at ${clockTime(typed.start)}` : ''}`;
		}
		return { done: true, note: { text, area: 'trackers' } };
	}

	if (p.mode === 'space') {
		// The words name a space, and it is opened. After "new" it is made first.
		const name = cleanSpaceName(p.query);
		if (!name) return no('no space was named');
		if (p.make) {
			const id = await addSpace(db(), device(), name);
			if (!id) return no(`another space is called "${name}"`);
			await spaceSwitch.to(id, resolve('/'));
			return { done: true, note: { text: `made the space ${name}, and opened it`, area: 'today' } };
		}
		const hit = matchProject(name, await db().query<SpaceChoice>(SPACE_CHOICES_SQL));
		if (!hit) return no(`no space is called "${name}"`);
		if (hit.open) {
			return {
				done: true,
				note: { text: `${hit.title} is the space that is open`, area: 'today' }
			};
		}
		await spaceSwitch.to(hit.id);
		return { done: true, note: { text: `opened the space ${hit.title}`, area: 'today' } };
	}

	if (p.mode !== 'add') return no('it is not a command');
	const kind = p.kind!;
	if (p.title === '') return no(`the ${kind.noun} has no words`);
	const item = {
		kind: kind.kind,
		title: p.title,
		tags: p.tags,
		people: p.people,
		day: p.day,
		time: p.time,
		durationMin: p.durationMin,
		repeat: p.repeat
	};
	const extra = [...p.tags.map((t) => '#' + t), ...p.people.map((x) => '@' + x)].join(' ');

	if (kind.kind === 'buy') {
		const clip = parseClip(p.title, opt.today);
		if (!clip.name && !clip.url) return no('the clip has no name');
		await actions.addBuy({
			title: clip.name,
			url: clip.url,
			priceCents: clip.price?.cents,
			currency: clip.price?.currency,
			dueDay: clip.dueDay,
			tags: p.tags,
			people: p.people
		});
		const price = clip.price ? ' ' + priceText(clip.price.cents, clip.price.currency) : '';
		return {
			done: true,
			note: { text: `clipped to To buy: ${clip.name || clip.url}${price}`, area: kind.area }
		};
	}

	if (kind.kind === 'grocery') {
		const thing = parseIngredient(p.title);
		if (!thing) return no('the words do not name a thing to get');
		await actions.addGrocery({
			name: thing.name,
			amount: thing.amount,
			unit: thing.unit,
			tags: p.tags
		});
		const amount = amountText(thing.amount, thing.unit);
		return {
			done: true,
			note: {
				text: `added to Grocery: ${thing.name}${amount ? ' ' + amount : ''}, in ${sectionFor(thing.name)}${p.tags.length ? ' ' + p.tags.map((t) => '#' + t).join(' ') : ''}`,
				area: kind.area
			}
		};
	}

	if (kind.kind === 'checklist') {
		// Use a checklist, or make a new one: the words and the checklists there are decide.
		const a = p.plain
			? readChecklistAsk(
					p,
					await db().query<{ id: string; title: string; things: number }>(CHECKLISTS_SQL)
				)
			: null;
		if (!a) return no('no checklist was named');
		if (a.do === 'none') return no(`no checklist is called "${a.asked}"`);
		if (a.do === 'use') {
			const id = await actions.useChecklist(a.list.id, {
				title: a.runName ?? undefined,
				day: !a.timed || p.day === undefined ? opt.today : p.day,
				time: a.timed ? p.time : null
			});
			if (!id) {
				return {
					done: true,
					note: { text: `${a.list.title} has nothing on it yet, so it was not used`, area: 'tasks' }
				};
			}
			return {
				done: true,
				goto: resolve('/tasks/checklists/use/[id]', { id }),
				note: {
					text: `used the checklist ${a.list.title}${a.runName ? ` as ${a.runName}` : ''}`,
					area: 'tasks'
				}
			};
		}
		const id = await actions.addChecklist({ title: a.name, tags: p.tags });
		return {
			done: true,
			goto: resolve('/tasks/checklists') + `?list=${id}`,
			note: { text: `made a new checklist: ${a.name}`, area: 'tasks' }
		};
	}

	if (kind.kind === 'tracker') {
		await actions.addTracker({
			title: p.title,
			tags: p.tags,
			alerts: p.waitMin ? [afterAlert(p.waitMin, p.waitAt)] : []
		});
		return {
			done: true,
			note: {
				text: `added to Trackers: ${p.title}${p.waitMin ? `, alert after ${waitText(p.waitMin)}` : ''}`,
				area: kind.area
			}
		};
	}

	if (kind.kind === 'project') {
		const id = await actions.addProject({ title: p.title, tags: p.tags, people: p.people });
		return {
			done: true,
			goto: resolve('/tasks/projects/[id]', { id }),
			note: { text: `added to Projects: ${p.title}`, area: kind.area }
		};
	}

	if (p.under) {
		// Nothing is added until the words after ">" point at a to-do that can take a step.
		const above = (await db().query<Named>(FIND_TODO_SQL, [likeContains(p.under), p.under]))[0];
		if (!above) return no(`no to-do matches "${p.under}"`);
		const id = await actions.addUnder(above.id, item);
		if (!id) {
			const text = `"${above.title}" is already three levels deep. It cannot take a step.`;
			return { done: false, why: text, note: { text, area: kind.area } };
		}
		return {
			done: true,
			note: {
				text: `added as a step of ${above.title}: ${p.title}${extra ? ' ' + extra : ''}`,
				area: kind.area
			}
		};
	}

	// A to-do goes into the project it names with "+", or into the project of this screen.
	const named = p.project
		? matchProject(p.project, await db().query<Named>(PROJECT_CHOICES_SQL))
		: null;
	if (p.project && !named) return no(`no project matches "${p.project}"`);
	const target = kind.kind === 'todo' && !p.isHabit ? (named ?? opt.into ?? null) : null;
	await actions.add(target ? { ...item, projectId: target.id } : item);
	return {
		done: true,
		note: {
			text: `added to ${p.isHabit ? 'Habits' : (target?.title ?? kind.where)}: ${p.title}${extra ? ' ' + extra : ''}`,
			area: kind.area
		}
	};
}
