<script lang="ts">
	// A person: everything that mentions them, what is shared with them, and their details.
	// A mention is not a share. This screen says so in plain words.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import ShareIcon from '#lib/components/ShareIcon.svelte';
	import {
		MENTIONS_SQL,
		MENTION_TABLES,
		PEOPLE_TABLES,
		PERSON_SQL,
		SHARES_WITH_SQL,
		SHARE_TABLES,
		initial,
		mentionWhen,
		roleText,
		type MentionRow,
		type PersonRow,
		type ShareRow
	} from '#lib/data/people.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { areaById, kindOf, type ItemKind } from '#lib/design/kinds.js';
	import { itemHref } from '#lib/design/links.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { longDay, shortDay, toDay } from '#lib/utils/dates.js';
	import { blurOnEnter } from '#lib/utils/fields.js';
	import { count } from '#lib/utils/words.js';

	const handle = $derived(page.params.handle ?? '');
	const today = $derived(clock.today);
	const dayOf = (ms: number) => toDay(new Date(ms));

	const personRows = liveQuery<PersonRow>(PERSON_SQL, () => [handle], PEOPLE_TABLES);
	const mentions = liveQuery<MentionRow>(MENTIONS_SQL, () => [handle], MENTION_TABLES);
	const shares = liveQuery<ShareRow>(SHARES_WITH_SQL, () => [handle], SHARE_TABLES);

	const person = $derived(personRows.rows[0] ?? null);

	const ORDER: ItemKind[] = [
		'project',
		'todo',
		'checklist',
		'event',
		'note',
		'journal',
		'saved',
		'capture'
	];
	const groups = $derived(
		ORDER.map((kind) => ({
			kind,
			area: areaById(kindOf(kind).area),
			items: mentions.rows.filter((m) => m.kind === kind)
		})).filter((g) => g.items.length > 0)
	);

	const mentionHref = (m: MentionRow) => itemHref({ kind: m.kind, id: m.id, day: m.journal_day });
	const mentionText = (m: MentionRow) => {
		const text = m.title || m.body.split('\n')[0];
		return m.kind === 'journal' && m.journal_day ? `${shortDay(m.journal_day)}: ${text}` : text;
	};

	const sharedLine = $derived(
		shares.rows.length ? count(shares.rows.length, 'item shared', 'items shared') : 'nothing shared'
	);

	function saveName(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (person && value && value !== person.name)
			void actions.updatePerson(person.id, { name: value });
	}
	async function remove() {
		if (!person) return;
		const n = mentions.rows.length;
		const what = n
			? `${count(n, 'item mentions', 'items mention')} ${person.name} here. ${n === 1 ? 'It stays' : 'They stay'}, without the mention.`
			: `Nothing mentions ${person.name} here.`;
		const ended = shares.rows.length ? ' What is shared between you is no longer shared.' : '';
		if (
			!confirm(
				`Delete ${person.name} from your people? ${what}${ended} Typing @${person.handle} again puts ${person.name} back.`
			)
		)
			return;
		await actions.deletePerson(person.id);
		await goto(resolve('/shared'));
	}
	function saveEmail(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (person && value !== (person.email ?? ''))
			void actions.updatePerson(person.id, { email: value });
	}
</script>

<svelte:head><title>{person ? `${person.name} · Dua Cerbo` : 'Dua Cerbo'}</title></svelte:head>

{#if person}
	<div class="head" data-area="people">
		<div>
			<div class="kicker mono">
				person · {count(mentions.rows.length, 'mention')} · {sharedLine}
			</div>
			<h1 class="serif">
				<span class="mark" aria-hidden="true">{initial(person.name)}</span>
				{person.name}
				<span class="handle mono">@{person.handle}</span>
			</h1>
		</div>
	</div>

	<Bar home="person" />

	<div class="cols">
		<div class="col main">
			<Panel area="people" title="person / mentions">
				{#snippet meta()}
					<span>
						{count(mentions.rows.length, 'item')} · {count(groups.length, 'area')}
					</span>
				{/snippet}
				{#each groups as g (g.kind)}
					<div class="group" data-area={g.area.id}>
						<div class="group-head mono">
							<span class="square" aria-hidden="true"></span>{g.area.label.toUpperCase()} · {g.items
								.length}
						</div>
						{#each g.items as m (m.id)}
							<a class="mention" href={mentionHref(m)}>
								<span class="text" class:serif={m.kind === 'journal'}>{mentionText(m)}</span>
								<span class="when mono">{mentionWhen(m, today, dayOf)}</span>
								<span class="private" class:shared={!!m.shared}>
									<ShareIcon shared={!!m.shared} size={13} />
									{m.shared ? 'shared' : 'private'}
								</span>
							</a>
						{/each}
					</div>
				{:else}
					{#if mentions.ready}
						<p class="empty">
							Nothing mentions {person.name} now. Type <span class="mono">@{person.handle}</span> when
							you add something.
						</p>
					{/if}
				{/each}
				{#if mentions.rows.length}
					<div class="foot">
						You mentioned {person.name} in these items.
						{#if mentions.rows.some((m) => m.shared)}
							A mention gives {person.name} no access: only a share does.
						{:else}
							{person.name} cannot see them.
						{/if}
					</div>
				{/if}
			</Panel>
		</div>

		<div class="col side">
			<Panel area="people" title={`shared / you and ${person.name.toLowerCase()}`}>
				{#snippet meta()}<span>{count(shares.rows.length, 'item')}</span>{/snippet}
				<div class="shared">
					{#if shares.rows.length}
						{#each shares.rows as s (s.id)}
							<div class="share-row">
								<span>{s.title}</span>
								<span class="mono when">
									{s.from_me ? roleText(s) : `shared with you · ${roleText(s)}`}
								</span>
							</div>
						{/each}
					{:else}
						<p class="serif big">Nothing is shared with {person.name}.</p>
						<p class="more">
							A mention is not a share. To share an item, you open it and choose who can see it and
							whether they can edit it or only read it. What {person.name} shares with you is listed here
							too. Sharing needs accounts, which come later.
						</p>
					{/if}
				</div>
			</Panel>

			<Panel area="people" title="person / details">
				<div class="details">
					{#key person.id}
						<div class="field">
							<label class="name mono" for="p-name">NAME</label>
							<input
								id="p-name"
								type="text"
								value={person.name}
								onblur={saveName}
								onkeydown={blurOnEnter}
							/>
						</div>
						<div class="field">
							<span class="name mono">HANDLE</span>
							<span class="mono">@{person.handle}</span>
						</div>
						<div class="field">
							<label class="name mono" for="p-email">EMAIL</label>
							<input
								id="p-email"
								type="email"
								value={person.email ?? ''}
								placeholder="none"
								autocomplete="off"
								onblur={saveEmail}
								onkeydown={blurOnEnter}
							/>
						</div>
						<div class="field">
							<span class="name mono">ACCOUNT</span>
							<span class="quiet">None yet. {person.name} is a name in your own list.</span>
						</div>
						{#if person.first_at}
							<div class="field">
								<span class="name mono">FIRST</span>
								<span>Mentioned on {longDay(dayOf(person.first_at))}</span>
							</div>
						{/if}
						<div class="field">
							<span class="name mono"></span>
							<button type="button" class="btn small quiet" onclick={remove}>
								Delete this person
							</button>
						</div>
					{/key}
				</div>
			</Panel>
		</div>
	</div>
{:else if personRows.ready}
	<div class="head" data-area="people">
		<div>
			<div class="kicker mono">person</div>
			<h1 class="serif">@{handle}</h1>
		</div>
	</div>
	<Bar home="person" />
	<p class="missing">
		There is no person with this name. Type <span class="mono">@{handle}</span> when you add something,
		and the person is made.
	</p>
{/if}

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 10px 32px;
	}
	.kicker {
		font-size: 12px;
		letter-spacing: 0.04em;
		color: var(--muted);
		text-transform: uppercase;
	}
	h1 {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 14px;
		margin-top: 6px;
		font-size: 40px;
		line-height: 1.1;
		font-weight: 600;
		letter-spacing: -0.01em;
	}
	.mark {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--ink);
		color: #fff;
		font-family: var(--sans);
		font-size: 18px;
	}
	.handle {
		font-size: 16px;
		font-weight: 400;
		letter-spacing: 0;
		color: var(--muted);
	}

	.main {
		flex: 1.6 1 520px;
	}
	.side {
		flex: 1 1 340px;
	}

	.group {
		padding: 12px 14px 4px;
		border-top: 1px solid var(--line-3);
	}
	.group:first-of-type {
		border-top: 0;
	}
	.group-head {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--a-dark);
	}
	.square {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--a);
	}
	.mention {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 44px;
		color: var(--ink);
		text-decoration: none;
	}
	.mention:hover .text {
		text-decoration: underline;
	}
	.text {
		flex: 1;
		min-width: 0;
	}
	.text.serif {
		font-style: italic;
		font-size: 15px;
	}
	.when {
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.private {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 12px;
		color: var(--muted);
	}
	.private.shared {
		color: var(--ink);
		font-weight: 500;
	}
	.empty,
	.missing {
		padding: 14px;
		color: var(--ink-2);
	}
	.missing {
		margin-top: var(--gap);
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
	}
	.foot {
		padding: 12px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
	}

	.shared {
		padding: 16px;
	}
	.big {
		font-size: 22px;
		line-height: 1.3;
	}
	.more {
		margin-top: 10px;
		color: var(--ink-2);
	}
	.share-row {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		min-height: 36px;
		align-items: center;
	}

	.details {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 16px 16px;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 32px;
	}
	.name {
		flex: 0 0 72px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.field input {
		flex: 1;
		min-width: 0;
		min-height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.quiet {
		color: var(--muted);
	}
	@media (max-width: 560px) {
		h1 {
			font-size: 30px;
		}
		.when {
			display: none;
		}
	}
</style>
