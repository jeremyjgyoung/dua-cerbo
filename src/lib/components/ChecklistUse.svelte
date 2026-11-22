<script lang="ts">
	// Using a checklist: a name for this time ("Bali trip"), a day, and the things to take.
	// A thing that is unticked is left out this time. The checklist itself does not change.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { actions } from '#lib/actions.js';
	import Check from '#lib/components/Check.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import type { ChecklistRow, Group, ThingRow } from '#lib/data/checklists.js';
	import { longDay, type Day } from '#lib/utils/dates.js';

	let {
		list,
		groups,
		today,
		back
	}: {
		list: ChecklistRow;
		groups: Group<ThingRow>[];
		today: Day;
		/** Where Cancel goes: the checklist itself. */
		back: string;
	} = $props();

	let name = $state('');
	// The day starts as today, and is then whatever is chosen here.
	// svelte-ignore state_referenced_locally
	let day = $state<string>(today);
	const skip = new SvelteSet<string>();
	let saving = $state(false);

	// The cursor goes to the name when the panel opens, wherever it was before (the search box
	// of the list, most often): the next thing typed is the name.
	let nameInput: HTMLInputElement;
	onMount(() => nameInput.focus());

	const all = $derived(groups.flatMap((g) => g.things));
	const taken = $derived(all.filter((t) => !skip.has(t.id)).length);
	const dayLine = $derived(
		!day
			? 'It has no day yet. It waits under Someday on Tasks.'
			: day === today
				? 'It is a to-do of today.'
				: `It is a to-do of ${longDay(day)}.`
	);

	function toggle(id: string, take: boolean) {
		if (take) skip.delete(id);
		else skip.add(id);
	}
	function setAll(take: boolean) {
		skip.clear();
		if (!take) for (const t of all) skip.add(t.id);
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (saving || taken === 0) return;
		saving = true;
		const id = await actions.useChecklist(list.id, {
			title: name.trim() || undefined,
			day: day || null,
			skip: [...skip]
		});
		saving = false;
		if (id) await goto(resolve('/tasks/checklists/use/[id]', { id }));
	}
</script>

<Panel area="tasks" title="checklist / use it">
	{#snippet meta()}<span>{taken} of {all.length} things</span>{/snippet}
	<form class="use" onsubmit={submit}>
		<div class="top">
			<div class="k mono">USING {list.title.toUpperCase()}</div>
			<label class="sr-only" for="use-name">A name for this time</label>
			<input
				id="use-name"
				class="title serif"
				type="text"
				placeholder={list.title}
				autocomplete="off"
				bind:this={nameInput}
				bind:value={name}
			/>
			<p class="hint">
				A name for this time, such as "Bali trip". Leave it empty to use the checklist's name.
			</p>
			<div class="field">
				<label class="k mono" for="use-day">DAY</label>
				<input id="use-day" type="date" min={today} bind:value={day} />
				<button
					type="button"
					class="btn small"
					class:solid={day === today}
					class:quiet={day !== today}
					aria-pressed={day === today}
					data-area="tasks"
					onclick={() => (day = today)}
				>
					Today
				</button>
				<button
					type="button"
					class="btn small"
					class:solid={!day}
					class:quiet={!!day}
					aria-pressed={!day}
					data-area="tasks"
					onclick={() => (day = '')}
				>
					No day
				</button>
			</div>
		</div>

		{#each groups as g (g.id ?? '')}
			{#if g.things.length}
				{#if g.name}
					<div class="group-head">
						<h3>{g.name}</h3>
						<span class="mono count">
							{g.things.filter((t) => !skip.has(t.id)).length} of {g.things.length}
						</span>
					</div>
				{/if}
				{#each g.things as t (t.id)}
					{@const take = !skip.has(t.id)}
					<div class="thing" class:out={!take}>
						<Check
							checked={take}
							label={`Take this time: ${t.name}`}
							onchange={(c: boolean) => toggle(t.id, c)}
						/>
						<span class="name">{t.name}</span>
						{#if t.note}<span class="note mono">{t.note}</span>{/if}
						{#if !take}<span class="chip mono">left out this time</span>{/if}
					</div>
				{/each}
			{/if}
		{/each}

		<div class="buttons" data-area="tasks">
			<button type="submit" class="btn solid" disabled={saving || taken === 0}>Use it</button>
			<a class="btn quiet" href={back}>Cancel</a>
			<span class="all">
				<button type="button" class="link" onclick={() => setAll(true)}>Tick all</button>
				<button type="button" class="link" onclick={() => setAll(false)}>Untick all</button>
			</span>
		</div>
		<p class="foot">
			{taken === 0 ? 'Tick at least one thing.' : dayLine}
			The things are its steps. What you untick is left out this time and can be put back; the checklist
			itself stays as it is.
		</p>
	</form>
</Panel>

<style>
	.top {
		padding: 18px 18px 14px;
	}
	.k {
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.title {
		display: block;
		width: 100%;
		min-height: 44px;
		margin-top: 4px;
		padding: 0 0 4px;
		border: 0;
		border-bottom: 2px solid var(--tasks);
		border-radius: 0;
		background: transparent;
		font-size: 28px;
		font-weight: 600;
	}
	.hint {
		margin-top: 6px;
		font-size: 13px;
		color: var(--ink-2);
	}
	.field {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 14px;
	}
	.field .k {
		flex: 0 0 40px;
	}
	.field input {
		min-height: 40px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.group-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		min-height: 40px;
		padding: 0 14px 0 18px;
		border-top: 1px solid var(--line);
		background: var(--ground);
	}
	.group-head h3 {
		font-size: 13px;
		font-weight: 600;
	}
	.count {
		font-size: 12px;
		color: var(--muted);
	}
	.thing {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 46px;
		padding: 0 14px 0 18px;
		border-top: 1px solid var(--line-3);
	}
	.thing .name {
		flex: 1;
		min-width: 0;
	}
	.thing.out .name {
		color: var(--muted);
		text-decoration: line-through;
	}
	.note {
		font-size: 12px;
		color: var(--ink-2);
	}
	.chip {
		padding: 2px 8px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-xs);
		font-size: 11px;
		color: var(--muted);
		white-space: nowrap;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 14px 18px;
		border-top: 1px solid var(--line);
	}
	.buttons .btn {
		min-height: 44px;
	}
	.all {
		display: inline-flex;
		gap: 14px;
		margin-left: auto;
	}
	.link {
		min-height: 32px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--ink-2);
		font: inherit;
		text-decoration: underline;
	}
	.foot {
		padding: 10px 18px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
		font-size: 13px;
	}
</style>
