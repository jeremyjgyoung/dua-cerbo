<script lang="ts">
	// The search-and-add bar. One field: plain words search, "#" finds a tag,
	// "@" finds a person, and a slash command adds to an area.
	// The buttons, the label and the border colour always show what the bar is doing.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import { db } from '#lib/db/index.js';
	import {
		COMMAND_KINDS,
		ITEM_KINDS,
		kindOf,
		type AreaId,
		type ItemKind
	} from '#lib/design/kinds.js';
	import {
		PEOPLE_FIND_SQL,
		SEARCH_COUNT_SQL,
		SEARCH_SQL,
		TAGS_FIND_SQL,
		ftsQuery,
		hitLabel,
		likeContains,
		type Hit,
		type PersonHit,
		type TagHit
	} from '#lib/data/search.js';
	import { BUY_FIND_SQL, parseClip, priceText } from '#lib/data/buy.js';
	import { CHECKLISTS_SQL, readChecklistAsk, type ChecklistAsk } from '#lib/data/checklists.js';
	import { PROJECT_CHOICES_SQL, matchProject } from '#lib/data/projects.js';
	import { SPACE_CHOICES_SQL, cleanSpaceName, type SpaceChoice } from '#lib/data/spaces.js';
	import { FIND_OPEN_TODO_SQL, FIND_TODO_SQL } from '#lib/data/tasks.js';
	import { matchTracker, parseLog, waitText } from '#lib/data/tracker-words.js';
	import { RUNNING_LOG_SQL, TRACKERS_SQL, type TrackerRow } from '#lib/data/trackers.js';
	import { amountText, parseIngredient } from '#lib/grocery/ingredients.js';
	import { sectionFor } from '#lib/grocery/sections.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { clockTime, durationText, shortDay } from '#lib/utils/dates.js';
	import MicIcon from '#lib/components/MicIcon.svelte';
	import PersonChip from '#lib/components/PersonChip.svelte';
	import { itemHref } from '#lib/design/links.js';
	import { voice } from '#lib/voice/voice.svelte.js';
	import { onDestroy } from 'svelte';
	import { runBar } from './run';
	import { bar } from './state.svelte.js';
	import { parseBar } from './parse';

	let {
		full = false,
		home = 'search',
		into = undefined
	}: {
		/** The dashboard version: mode buttons on top and the preview row always shown. */
		full?: boolean;
		/** What the bar is set to on this screen while it is empty. */
		home?: ItemKind | 'search' | 'person' | 'tag' | 'log';
		/** On a project's screen: the project that a new to-do goes into unless it names another. */
		into?: { id: string; title: string };
	} = $props();

	type ModeId = ItemKind | 'search' | 'tag' | 'person' | 'log';
	const MODES: { id: ModeId; label: string; area: AreaId }[] = [
		{ id: 'search', label: 'search', area: 'today' },
		...COMMAND_KINDS.filter((k) => k.button !== false).map((k) => ({
			id: k.kind,
			label: k.command!,
			area: k.area
		})),
		// "/log" adds no item: it writes down one time of a tracker.
		{ id: 'log', label: '/log', area: 'trackers' },
		{ id: 'tag', label: '#tag', area: 'tags' },
		{ id: 'person', label: '@person', area: 'people' }
	];

	const parsed = $derived(parseBar(bar.text, clock.today, bar.ignored));
	/** While it listens: what the words so far would do if they were kept now. */
	const heardAs = $derived(voice.on && voice.command ? parseBar(voice.typed, clock.today) : null);

	const active = $derived.by((): ModeId | null => {
		switch (parsed.mode) {
			case 'add':
				return parsed.kind!.kind;
			case 'tag':
				return 'tag';
			case 'person':
				return 'person';
			case 'search':
				return 'search';
			case 'log':
				return 'log';
			case 'start':
			case 'space':
			case 'menu':
				return null;
			default:
				return home;
		}
	});
	// A command without a button, such as /project, still colours the bar with its area.
	// While it listens the bar has the colour of where the words will go: the inbox, unless a kind was said.
	const area = $derived<AreaId>(
		voice.on
			? heardAs?.mode === 'add'
				? heardAs.kind!.area
				: heardAs?.mode === 'log' || heardAs?.mode === 'start'
					? 'trackers'
					: 'inbox'
			: (MODES.find((m) => m.id === active)?.area ??
					(parsed.mode === 'start'
						? 'trackers'
						: active && ITEM_KINDS.includes(active as ItemKind)
							? kindOf(active as ItemKind).area
							: 'today'))
	);
	const modeLabel = $derived.by(() => {
		if (voice.phase === 'starting') return 'waiting for the microphone';
		if (voice.phase === 'keeping') return 'keeping it';
		if (voice.phase === 'listening') {
			const s = Math.floor(voice.elapsed / 1000);
			return `listening ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
		}
		if (parsed.mode === 'menu') return 'add to…';
		if (parsed.mode === 'start') return 'starting a timer';
		if (parsed.mode === 'space') return parsed.make ? 'making a space' : 'opening a space';
		if (parsed.mode === 'add' && parsed.isHabit) return 'adding a habit';
		if (active === 'search') return 'searching';
		if (active === 'tag') return 'finding a tag';
		if (active === 'person') return 'finding a person';
		if (active === 'log') return 'logging';
		if (active === 'todo' && into && !parsed.project)
			return `adding to ${into.title.toLowerCase()}`;
		return kindOf(active as ItemKind).modeLabel!;
	});
	const placeholder = $derived(
		home === 'search'
			? 'Search everything, or type / to add'
			: {
					person: '@name finds a person',
					tag: '#name finds a tag',
					todo: '/to-do buy milk #grocery',
					note: '/note Title of the note #tag',
					journal: '/journal A line about today',
					event: '/event Dinner with Priya 19:00',
					saved: '/save paste a link, then #tags',
					capture: '',
					grocery: '/grocery oat milk x2',
					buy: '/buy rain jacket $129',
					project: '/project Name of the project',
					checklist: '/checklist name of the list, then a day',
					tracker: '/track water the monstera every 7 days',
					log: '/log watered the ferns, or /log nap 12:50 to 14:25'
				}[home]
	);

	// ---- what the bar found ----
	let hits = $state.raw<Hit[]>([]);
	let hitTotal = $state(0);
	let tagHits = $state.raw<TagHit[]>([]);
	let personHits = $state.raw<PersonHit[]>([]);
	/** The to-do that the words after ">" point at, or null when none matches. */
	let parent = $state.raw<{ id: string; title: string } | null>(null);
	/** The project that the word after "+" points at, or null when none matches. */
	let project = $state.raw<{ id: string; title: string } | null>(null);
	/** What the words after "/checklist" ask for: use a checklist, make one, or neither yet. */
	let ask = $state.raw<ChecklistAsk<{ id: string; title: string; things: number }> | null>(null);
	/** The tracker that the words after "/log" point at, and its span that is running, if one is. */
	let logTarget = $state.raw<{
		tracker: TrackerRow;
		running: { id: string; started_at: number } | null;
	} | null>(null);
	/** The space that the words after "/space" point at, or null when none matches. */
	let spaceHit = $state.raw<SpaceChoice | null>(null);
	/** What was typed after "/log": the words that name the tracker, and the times. */
	const logAsk = $derived(
		parsed.mode === 'log' ? parseLog(parsed.query, clock.today, clock.now) : null
	);

	$effect(() => {
		const p = parsed;
		let dead = false;
		(async () => {
			let h: Hit[] = [];
			let total = 0;
			let t: TagHit[] = [];
			let pe: PersonHit[] = [];
			let above: { id: string; title: string } | null = null;
			if (p.mode === 'start' && p.query) {
				// Only a to-do that is open can be timed.
				const found = await db().query<{ id: string; title: string }>(FIND_OPEN_TODO_SQL, [
					likeContains(p.query),
					p.query
				]);
				above = found[0] ?? null;
			}
			if (p.mode === 'add' && p.under) {
				const found = await db().query<{ id: string; title: string }>(FIND_TODO_SQL, [
					likeContains(p.under),
					p.under
				]);
				above = found[0] ?? null;
			}
			let named: { id: string; title: string } | null = null;
			if (p.mode === 'add' && p.project) {
				named = matchProject(
					p.project,
					await db().query<{ id: string; title: string }>(PROJECT_CHOICES_SQL)
				);
			}
			let target: typeof logTarget = null;
			if (p.mode === 'log') {
				const words = parseLog(p.query, clock.today, Date.now()).query;
				const trackers = await db().query<TrackerRow>(TRACKERS_SQL);
				const tracker = matchTracker(
					words,
					trackers.filter((t) => !t.stopped_at)
				);
				if (tracker) {
					const running = await db().query<{ id: string; started_at: number }>(RUNNING_LOG_SQL, [
						tracker.id
					]);
					target = { tracker, running: running[0] ?? null };
				}
			}
			let space: SpaceChoice | null = null;
			if (p.mode === 'space' && !p.make && p.query) {
				space = matchProject(p.query, await db().query<SpaceChoice>(SPACE_CHOICES_SQL));
			}
			let list: typeof ask = null;
			if (p.mode === 'add' && p.kind!.kind === 'checklist' && p.plain) {
				list = readChecklistAsk(
					p,
					await db().query<{ id: string; title: string; things: number }>(CHECKLISTS_SQL)
				);
			}
			if (p.mode === 'search') {
				const q = ftsQuery(p.query);
				if (q) {
					h = await db().query<Hit>(SEARCH_SQL, [q, 4]);
					total = (await db().query<{ n: number }>(SEARCH_COUNT_SQL, [q]))[0].n;
				}
				if (p.query.trim().length >= 3) {
					// A clip is also found by its shop and its link, which the search index does not hold.
					const like = likeContains(p.query.trim());
					const clips = (await db().query<Hit>(BUY_FIND_SQL, [like, like])).filter(
						(c) => !h.some((x) => x.id === c.id)
					);
					total += clips.length;
					h = [...h, ...clips].slice(0, 4);
				}
				t = await db().query<TagHit>(TAGS_FIND_SQL, [likeContains(p.query.toLowerCase()), 2]);
			} else if (p.mode === 'tag') {
				t = await db().query<TagHit>(TAGS_FIND_SQL, [likeContains(p.query), 8]);
			} else if (p.mode === 'person') {
				const like = likeContains(p.query);
				pe = await db().query<PersonHit>(PEOPLE_FIND_SQL, [like, like, 8]);
			}
			if (dead) return;
			hits = h;
			hitTotal = total;
			tagHits = t;
			personHits = pe;
			parent = above;
			project = named;
			ask = list;
			logTarget = target;
			spaceHit = space;
		})().catch(() => {});
		return () => {
			dead = true;
		};
	});

	const menu = $derived.by(() => {
		const f = parsed.menuFilter;
		const some = COMMAND_KINDS.filter((k) => f === '/' || k.command!.startsWith(f));
		return some.length ? some : COMMAND_KINDS;
	});

	/** For "/grocery oat milk x2": the thing, with its amount read out of the words. */
	const thing = $derived(
		parsed.mode === 'add' && parsed.kind!.kind === 'grocery' ? parseIngredient(parsed.title) : null
	);

	/** For "/buy rain jacket $129 https://…": the name, the price, the link and the day. */
	const clip = $derived(
		parsed.mode === 'add' && parsed.kind!.kind === 'buy'
			? parseClip(parsed.title, clock.today)
			: null
	);

	/** For "/checklist": false when the day words are part of a name, so they are not shown as a day. */
	const dayCounts = $derived(
		!(parsed.mode === 'add' && parsed.kind!.kind === 'checklist') ||
			(ask?.do === 'use' && ask.timed)
	);
	const dayLabel = $derived.by(() => {
		if (parsed.day === undefined || !dayCounts) return null;
		if (parsed.day === null) return 'someday';
		return parsed.dayWord === 'today' ? 'today' : `${parsed.dayWord} · ${shortDay(parsed.day)}`;
	});
	const noTime = $derived(
		parsed.mode === 'add' && parsed.kind!.timed && !parsed.time && !parsed.isHabit && dayCounts
	);

	function set(text: string) {
		bar.text = text;
		bar.focus();
	}

	function pickMode(id: ModeId) {
		const body = parsed.mode === 'add' ? parsed.rest : parsed.mode === 'search' ? parsed.query : '';
		if (id === 'search') set(body);
		else if (id === 'tag') set('#');
		else if (id === 'person') set('@');
		else if (id === 'log') set(`/log ${body}`);
		else set(`${kindOf(id).command} ${body}`);
	}

	// ---- talking ----
	// Hold the talk button, or Ctrl+Space, and let go: what was said is kept.
	// A short press leaves it listening, and the next press keeps it.
	const HOLD_MS = 400;
	/** When the press that opened the microphone began. 0: this press did not open it. */
	let pressAt = 0;
	let keyAt = 0;

	function talkDown(e: PointerEvent) {
		if (e.button !== 0) return;
		if (voice.on) {
			pressAt = 0;
			return;
		}
		pressAt = Date.now();
		// The finger may slide off the button while it is held. Letting go still counts.
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		void voice.start();
	}
	function talkUp() {
		if (pressAt && Date.now() - pressAt >= HOLD_MS) void voice.keep();
	}
	function talkClick(e: MouseEvent) {
		if (e.detail === 0) {
			// From the keyboard there is no holding: one press starts, the next keeps.
			void (voice.on ? voice.keep() : voice.start());
			return;
		}
		if (!pressAt) void voice.keep();
		pressAt = 0;
	}
	function windowDown(e: KeyboardEvent) {
		if (e.key === 'Escape' && voice.on) {
			e.preventDefault();
			voice.drop();
			return;
		}
		if (e.code !== 'Space' || !e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !voice.can)
			return;
		e.preventDefault();
		if (e.repeat) return;
		if (voice.on) {
			keyAt = 0;
			void voice.keep();
		} else {
			keyAt = Date.now();
			void voice.start();
		}
	}
	function windowUp(e: KeyboardEvent) {
		if (!keyAt || (e.code !== 'Space' && e.key !== 'Control')) return;
		const held = Date.now() - keyAt >= HOLD_MS;
		keyAt = 0;
		if (held) void voice.keep();
	}
	// Leaving the screen while it listens keeps what was said: nothing spoken is lost.
	onDestroy(() => void voice.keep());

	async function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			bar.text = '';
			return;
		}
		if (e.key !== 'Enter' || e.isComposing) return;
		const p = parsed;

		if (p.mode === 'start' || p.mode === 'log' || p.mode === 'add' || p.mode === 'space') {
			// The same path as a command that is spoken. The line under the field has said what it does.
			const ran = await runBar(p, { today: clock.today, into });
			if (!ran.done) {
				if (ran.note) bar.note = ran.note;
				return;
			}
			bar.text = '';
			if (ran.goto) await goto(ran.goto);
			else if (ran.note) bar.note = ran.note;
		} else if (p.mode === 'search' && e.shiftKey) {
			await actions.add({ kind: 'capture', title: p.query });
			bar.note = { text: `saved to the inbox: ${p.query}`, area: 'inbox' };
			bar.text = '';
		} else if (p.mode === 'search' && p.query.trim()) {
			// Enter on a search opens the screen with every hit. The bar shows only the first four.
			await goto(resolve('/search') + `?q=${encodeURIComponent(p.query.trim())}`);
		} else if (p.mode === 'tag' && tagHits.length) {
			await goto(resolve('/tags/[name]', { name: tagHits[0].name }));
		} else if (p.mode === 'person' && personHits.length) {
			await goto(resolve('/people/[handle]', { handle: personHits[0].handle }));
		}
	}
</script>

<svelte:window onkeydown={windowDown} onkeyup={windowUp} />

<section
	class="bar"
	class:full
	class:listening={voice.on}
	data-area={area}
	aria-label="Search and add"
>
	<div class="modes mono" role="group" aria-label="What the bar is doing">
		{#each MODES as m (m.id)}
			<button
				type="button"
				data-area={m.area}
				aria-pressed={active === m.id}
				onclick={() => pickMode(m.id)}
			>
				{m.label}
			</button>
		{/each}
	</div>

	<div class="field">
		<span class="mode mono">{modeLabel}</span>
		{#if voice.on}
			<p class="heard mono" aria-live="polite">
				{#if voice.said || voice.hearing}
					{voice.said}
					<span class="quiet">{voice.hearing}</span>
				{:else if voice.phase === 'starting'}
					<span class="quiet">allow the microphone, and then talk</span>
				{:else if voice.wordless}
					<span class="quiet">recording. This browser gives no words, so the sound is kept</span>
				{:else}
					<span class="quiet">say it</span>
				{/if}
			</p>
		{:else}
			<label class="sr-only" for="bar-input">Search everything, or type a slash to add</label>
			<input
				id="bar-input"
				type="text"
				class="mono"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				{placeholder}
				value={bar.text}
				oninput={(e) => (bar.text = e.currentTarget.value)}
				{onkeydown}
			/>
		{/if}
		{#if voice.can}
			<button
				type="button"
				class="talk"
				aria-pressed={voice.on}
				aria-label={voice.on ? 'Keep' : 'Talk'}
				title={voice.on
					? 'Keep what was said'
					: 'Hold and talk, then let go. Or click to start and click again to keep. Ctrl+Space does the same.'}
				disabled={voice.phase === 'keeping'}
				onpointerdown={talkDown}
				onpointerup={talkUp}
				onpointercancel={() => (pressAt = 0)}
				onclick={talkClick}
			>
				<MicIcon />{#if full || voice.on}<span>{voice.on ? 'Keep' : 'Talk'}</span>{/if}
			</button>
		{/if}
		{#if full && !voice.on}<span class="hint mono" aria-hidden="true">↵ enter</span>{/if}
	</div>

	{#if full || parsed.mode !== 'empty' || bar.note || voice.on}
		<div class="preview mono" aria-live="polite">
			{#if voice.on}
				{#if heardAs?.mode === 'add'}
					{@const kind = heardAs.kind!}
					<span class="quiet">let go, or press Keep, and it adds a</span>
					<span class="chip solid" data-area={kind.area}>
						{heardAs.isHabit ? 'habit' : kind.noun}
					</span>
					<span class="quiet">to {heardAs.isHabit ? 'Habits' : kind.where}</span>
					{#each heardAs.tags as t (t)}<span class="chip tag">#{t}</span>{/each}
					{#each heardAs.people as h (h)}<PersonChip handle={h} link={false} />{/each}
					{#if heardAs.dayWord}<span class="chip time">{heardAs.dayWord}</span>{/if}
					{#if heardAs.time}<span class="chip time">{heardAs.time}</span>{/if}
					{#if heardAs.durationMin}
						<span class="chip">{durationText(heardAs.durationMin)}</span>
					{/if}
				{:else if heardAs?.mode === 'log'}
					<span class="quiet">let go, or press Keep, and it logs a</span>
					<span class="chip solid" data-area="trackers">tracker</span>
				{:else if heardAs?.mode === 'start'}
					<span class="quiet">let go, or press Keep, and it starts the</span>
					<span class="chip solid" data-area="trackers">timer</span>
				{:else if heardAs?.mode === 'space'}
					<span class="quiet">
						let go, or press Keep, and it {heardAs.make ? 'makes' : 'opens'} the space
					</span>
					<span class="chip solid" data-area="today">{heardAs.query}</span>
				{:else}
					<span class="quiet">let go, or press Keep, and it is kept in the</span>
					<span class="chip solid" data-area="inbox">inbox</span>
				{/if}
				<button type="button" class="chip dashed" onclick={() => voice.drop()}>throw away</button>
				<span class="end quiet">Ctrl+Space keeps · Esc throws away</span>
			{:else if parsed.mode === 'add'}
				{@const kind = parsed.kind!}
				{#if kind.kind === 'checklist'}
					{#if ask?.do === 'use'}
						<span class="quiet">uses the checklist</span>
						<span class="chip tasks">{ask.list.title}</span>
						{#if ask.runName}
							<span class="quiet">as</span><span class="chip">{ask.runName}</span>
						{/if}
						{#if ask.list.things === 0}
							<span class="chip dashed">it has nothing on it yet</span>
						{/if}
					{:else if ask?.do === 'make'}
						<span class="quiet">makes a new checklist:</span>
						<span class="chip">{ask.name}</span>
					{:else if ask?.do === 'none'}
						<span class="chip dashed">no checklist is called "{ask.asked}"</span>
					{:else}
						<span class="quiet">
							type the name of a checklist, "name: what this time is for", or "new" and a name
						</span>
					{/if}
				{:else}
					<span class="quiet">adds a</span>
					<span class="chip kind">{parsed.isHabit ? 'habit' : kind.noun}</span>
					<span class="quiet">to {parsed.isHabit ? 'Habits' : kind.where}:</span>
					{#if clip}
						{#if clip.name}<span class="chip">{clip.name}</span>{/if}
						{#if clip.price}
							<span class="chip">{priceText(clip.price.cents, clip.price.currency)}</span>
						{/if}
						{#if clip.url}<span class="chip dashed">with its link</span>{/if}
						{#if clip.dueWord}<span class="chip time">by {clip.dueWord}</span>{/if}
						{#if !clip.name && !clip.url}<span class="quiet">
								type what it is, or paste a link
							</span>{/if}
					{:else if thing}
						<span class="chip">{thing.name}</span>
						{#if thing.amount !== null}
							<span class="chip">{amountText(thing.amount, thing.unit)}</span>
						{/if}
						<span class="quiet">in {sectionFor(thing.name)}</span>
					{:else if parsed.title}<span class="chip">{parsed.title}</span>{:else}<span class="quiet">
							type what it is
						</span>{/if}
				{/if}
				{#if parsed.under}
					{#if parent}
						<span class="quiet">as a step of</span><span class="chip tasks">{parent.title}</span>
					{:else}
						<span class="chip dashed">no to-do is called "{parsed.under}"</span>
					{/if}
				{/if}
				{#if parsed.project}
					{#if project}
						<span class="quiet">in</span><span class="chip tasks">{project.title}</span>
					{:else}
						<span class="chip dashed">no project is called "+{parsed.project}"</span>
					{/if}
				{:else if into && parsed.kind?.kind === 'todo' && !parsed.isHabit && !parsed.under}
					<span class="quiet">in</span><span class="chip tasks">{into.title}</span>
				{/if}
				{#each parsed.tags as t (t)}<span class="chip tag">#{t}</span>{/each}
				{#each parsed.people as p (p)}<PersonChip handle={p} link={false} />{/each}
				{#if parsed.durationMin}
					<button
						type="button"
						class="chip"
						title="Read this as plain text"
						onclick={() => bar.ignore(parsed.words.duration!)}
					>
						{durationText(parsed.durationMin)}
					</button>
				{/if}
				{#if parsed.repeatLabel}
					<button
						type="button"
						class="chip tasks"
						title="Read this as plain text"
						onclick={() => bar.ignore(parsed.words.repeat!)}
					>
						repeats {parsed.repeatLabel}
					</button>
				{/if}
				{#if dayLabel}
					<button
						type="button"
						class="chip time"
						title="Read this as plain text"
						onclick={() => bar.ignore(parsed.words.day!)}
					>
						{dayLabel}
					</button>
				{/if}
				{#if parsed.time && dayCounts}
					<button
						type="button"
						class="chip time"
						title="Read this as plain text"
						onclick={() => bar.ignore(parsed.words.time!)}
					>
						{parsed.time}
					</button>
				{:else if noTime}
					<span class="chip dashed">no time yet</span>
				{/if}
				{#if kind.kind === 'tracker'}
					{#if parsed.waitMin}
						<span class="chip time">
							alert after {waitText(parsed.waitMin)}{parsed.waitAt ? ` at ${parsed.waitAt}` : ''}
						</span>
					{:else}
						<span class="chip dashed">no alert yet: add "every 3 days"</span>
					{/if}
				{/if}
				<span class="end quiet">↵ to add</span>
			{:else if parsed.mode === 'start'}
				{#if parent}
					<span class="quiet">starts the timer on</span>
					<span class="chip tasks">{parent.title}</span>
					<span class="end quiet">↵ to start</span>
				{:else if parsed.query}
					<span class="quiet">no to-do is called "{parsed.query}"</span>
				{:else}
					<span class="quiet">type a few words of a to-do, or start the timer on</span>
					<span class="chip dashed">no to-do yet</span>
					<span class="end quiet">↵ to start</span>
				{/if}
			{:else if parsed.mode === 'log'}
				{#if logTarget}
					{@const t = logTarget.tracker}
					<span class="quiet">
						{t.log_kind !== 'span' || (logAsk?.start && logAsk.end)
							? 'logs'
							: logTarget.running
								? 'ends'
								: 'starts'}
					</span>
					<span class="chip trackers">{t.title}</span>
					{#if t.log_kind === 'amount'}
						{#if logAsk?.amount !== null && logAsk?.amount !== undefined}
							<span class="chip">{logAsk.amount}{t.unit ? ` ${t.unit}` : ''}</span>
						{:else}
							<span class="chip dashed">type how much</span>
						{/if}
					{/if}
					{#if logAsk?.start && logAsk.end && t.log_kind === 'span'}
						<span class="chip time">{clockTime(logAsk.start)} to {clockTime(logAsk.end)}</span>
					{:else if logAsk?.start}
						<span class="chip time">at {clockTime(logAsk.start)}</span>
					{:else}
						<span class="chip time">now</span>
					{/if}
					<span class="end quiet">↵ to log</span>
				{:else}
					<span class="quiet">
						{logAsk?.query
							? `no tracker is called "${logAsk.query}"`
							: 'type a few words of a tracker, and a time if it was not now'}
					</span>
				{/if}
			{:else if parsed.mode === 'space'}
				{#if !cleanSpaceName(parsed.query)}
					<span class="quiet">type the name of a space, or "new" and a name</span>
				{:else if parsed.make}
					<span class="quiet">makes a new space and opens it:</span>
					<span class="chip">{cleanSpaceName(parsed.query)}</span>
				{:else if spaceHit}
					<span class="quiet">{spaceHit.open ? 'is open already:' : 'opens the space'}</span>
					<span class="chip solid" data-area="today">{spaceHit.title}</span>
				{:else}
					<span class="chip dashed">no space is called "{parsed.query}"</span>
				{/if}
			{:else if parsed.mode === 'menu'}
				<span class="quiet">add to</span>
				{#each menu as k (k.kind)}
					<button
						type="button"
						class="chip solid"
						data-area={k.area}
						onclick={() => set(k.command + ' ')}
					>
						{k.command}
					</button>
				{/each}
				{#if parsed.menuFilter === '/' || '/log'.startsWith(parsed.menuFilter)}
					<button
						type="button"
						class="chip solid"
						data-area="trackers"
						onclick={() => set('/log ')}
					>
						/log
					</button>
				{/if}
				<span class="end quiet">short forms: /t /g /b /n /j /e /s /p /c /tr /l</span>
			{:else if parsed.mode === 'tag'}
				<span class="quiet">
					{tagHits.length ? `${tagHits.length} found` : 'no tag has this name'}
				</span>
				{#each tagHits as t (t.name)}
					<a class="chip tag" href={resolve('/tags/[name]', { name: t.name })}>#{t.name} {t.n}</a>
				{/each}
				<span class="end quiet">↵ opens the first tag</span>
			{:else if parsed.mode === 'person'}
				<span class="quiet">
					{personHits.length ? `${personHits.length} found` : 'no person has this name'}
				</span>
				{#each personHits as p (p.handle)}
					<PersonChip handle={p.handle} count={p.n} />
				{/each}
				<span class="end quiet">↵ opens the first person</span>
			{:else if parsed.mode === 'search'}
				<span class="quiet">
					{#if hitTotal + tagHits.length === 0}nothing found{:else if hitTotal > hits.length}{hits.length}
						of {hitTotal} found{:else}{hitTotal + tagHits.length} found{/if}
				</span>
				{#each tagHits as t (t.name)}
					<a class="chip tag" href={resolve('/tags/[name]', { name: t.name })}>#{t.name} {t.n}</a>
				{/each}
				{#each hits as h (h.id)}
					<a class="chip hit" data-area={kindOf(h.kind).area} href={itemHref(h)}>
						<span class="square" aria-hidden="true"></span>{hitLabel(h)}<span class="where">
							{kindOf(h.kind).noun}
						</span>
					</a>
				{/each}
				{#if hitTotal > hits.length}
					<a
						class="chip dashed"
						href={resolve('/search') + `?q=${encodeURIComponent(parsed.query.trim())}`}
					>
						all {hitTotal}
					</a>
				{/if}
				<span class="end quiet">↵ shows all · ⇧↵ saves the text to the inbox</span>
			{:else}
				{#if bar.note}<span class="chip solid" data-area={bar.note.area}>{bar.note.text}</span>{/if}
				{#if full}
					<span class="quiet">try</span>
					<button type="button" class="chip" onclick={() => set('sync')}>sync</button>
					<button type="button" class="chip tag" onclick={() => set('#')}>#</button>
					<button type="button" class="chip person" onclick={() => set('@')}>@</button>
					<button
						type="button"
						class="chip solid"
						data-area="tasks"
						onclick={() => set('/to-do Call the bank 10m 12:30')}
					>
						/to-do
					</button>
					<button
						type="button"
						class="chip solid"
						data-area="journal"
						onclick={() => set('/journal Felt clear after the walk #health')}
					>
						/journal
					</button>
					<span class="end quiet">
						⌘K or / from anywhere{voice.can ? ' · hold Ctrl+Space to talk' : ''}
					</span>
				{/if}
			{/if}
		</div>
	{/if}
</section>

<style>
	.bar {
		display: grid;
		grid-template-columns: 1fr auto;
		grid-template-areas:
			'field modes'
			'preview preview';
		align-items: center;
		margin-top: 18px;
		border: 2px solid var(--a-line);
		border-radius: 12px;
		background: var(--panel);
	}
	.bar.full {
		grid-template-columns: 1fr;
		grid-template-areas:
			'modes'
			'field'
			'preview';
		margin-top: 20px;
	}

	.modes {
		grid-area: modes;
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		padding: 6px 8px 6px 0;
		font-size: 12px;
	}
	.full .modes {
		padding: 8px 8px 0;
	}
	.modes button {
		min-height: 34px;
		padding: 0 10px;
		border: 0;
		border-radius: var(--radius-s);
		background: var(--neutral-tint);
		color: var(--ink);
	}
	.full .modes button {
		min-height: 36px;
		padding: 0 12px;
	}
	.modes button[aria-pressed='true'] {
		background: var(--a);
		color: var(--a-on);
	}
	.modes button[data-area='notes'][aria-pressed='true'] {
		background: var(--notes-button);
	}

	.field {
		grid-area: field;
		display: flex;
		align-items: center;
		gap: 6px 12px;
		padding: 6px 8px 6px 12px;
	}
	.full .field {
		padding: 6px 8px 6px 16px;
	}
	.mode {
		padding: 4px 10px;
		border-radius: var(--radius-xs);
		background: var(--a);
		color: var(--a-on);
		font-size: 12px;
		white-space: nowrap;
	}
	.bar[data-area='notes'] .mode {
		background: var(--notes-button);
	}
	input {
		flex: 1 1 200px;
		/* Room to see what is typed. In a narrow one-row bar the mode buttons wrap to give it. */
		min-width: 160px;
		min-height: 44px;
		border: 0;
		background: transparent;
		color: var(--ink);
		font-size: 15px;
		outline: none;
	}
	.full input {
		min-height: 48px;
		font-size: 16px;
	}
	input::placeholder {
		color: var(--muted);
	}
	.bar:focus-within {
		box-shadow:
			0 0 0 2px var(--panel),
			0 0 0 4px var(--a-line);
	}
	.hint {
		padding: 0 8px;
		font-size: 12px;
		color: var(--muted);
	}
	.heard {
		flex: 1 1 200px;
		min-width: 0;
		overflow-wrap: anywhere;
		margin: 0;
		padding: 11px 0;
		font-size: 15px;
		line-height: 1.5;
	}
	.full .heard {
		padding: 12px 0;
		font-size: 16px;
	}
	.talk {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-width: 44px;
		min-height: 40px;
		padding: 0 12px;
		border: 1px solid var(--ink);
		border-radius: var(--radius-s);
		background: var(--panel);
		color: var(--ink);
		font-weight: 600;
		/* Holding it must not scroll the page or select its word. */
		touch-action: none;
		user-select: none;
	}
	.talk[aria-pressed='true'] {
		background: var(--ink);
		color: #ffffff;
	}
	/* In the one-row bar the mode buttons would leave the words a sliver. They come back when it stops. */
	@media (min-width: 901px) {
		.bar.listening:not(.full) {
			grid-template-columns: 1fr;
			grid-template-areas:
				'field'
				'preview';
		}
		.bar.listening:not(.full) .modes {
			display: none;
		}
	}
	.listening .mode::before {
		content: '';
		display: inline-block;
		width: 8px;
		height: 8px;
		margin-right: 8px;
		border-radius: 4px;
		background: currentColor;
		animation: listening 1s ease-in-out infinite alternate;
	}
	@keyframes listening {
		from {
			opacity: 0.3;
		}
		to {
			opacity: 1;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.listening .mode::before {
			animation: none;
		}
	}

	.preview {
		grid-area: preview;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		min-height: 50px;
		padding: 9px 16px 10px;
		border-top: 1px solid var(--line-3);
		font-size: 12px;
	}
	.quiet {
		color: var(--muted);
	}
	.end {
		margin-left: auto;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 26px;
		padding: 3px 8px;
		border: 0;
		border-radius: var(--radius-xs);
		background: var(--neutral-tint);
		color: var(--ink);
		font: inherit;
		text-decoration: none;
	}
	button.chip,
	a.chip {
		min-height: 30px;
		padding: 0 10px;
	}
	.chip.kind,
	.chip.solid {
		background: var(--a);
		color: var(--a-on);
	}
	.chip.solid[data-area='notes'],
	.bar[data-area='notes'] .chip.kind {
		background: var(--notes-button);
	}
	.chip.tag {
		background: var(--tags-tint);
		color: var(--tags-dark);
	}
	.chip.person {
		border-radius: 15px;
		background: var(--panel);
		box-shadow: inset 0 0 0 1px var(--ink-2);
	}
	.chip.tasks {
		background: var(--tasks-tint);
		color: var(--tasks-dark);
	}
	.chip.trackers {
		background: var(--trackers-tint);
		color: var(--trackers-dark);
	}
	.chip.time {
		background: var(--calendar-tint);
		color: var(--calendar-dark);
	}
	.chip.dashed {
		background: none;
		box-shadow: inset 0 0 0 1px var(--dash);
		color: var(--muted);
	}
	.chip.hit {
		font-family: var(--sans);
		font-size: 13px;
	}
	.chip.hit .square {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--a);
	}
	.chip.hit .where {
		font-family: var(--mono);
		font-size: 11px;
		color: var(--muted);
	}

	@media (max-width: 900px) {
		.bar {
			grid-template-columns: 1fr;
			grid-template-areas:
				'field'
				'modes'
				'preview';
		}
		.modes {
			padding: 0 8px 8px;
		}
		.mode {
			display: none;
		}
		/* The label is the only sign of how long it has listened. */
		.listening .mode {
			display: inline;
		}
	}
</style>
