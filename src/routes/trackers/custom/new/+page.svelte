<script lang="ts">
	// New tracker: its name, what one log is, and when to alert. A starting point fills the fields.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import QuietCard from '#lib/components/QuietCard.svelte';
	import { parseTags } from '#lib/data/items.js';
	import {
		LOG_KINDS,
		MORNING,
		TEMPLATES,
		parseWait,
		waitText,
		wholeDays,
		type Template
	} from '#lib/data/tracker-words.js';
	import { afterAlert, type LogKind, type NewAlert } from '#lib/data/trackers.js';
	import { trackerHref } from '#lib/design/links.js';

	let name = $state('');
	let kind = $state<LogKind>('moment');
	let waitIn = $state('');
	let atTime = $state(MORNING);
	let tagText = $state('');
	let verb = $state('');
	/** The starting point that was picked. Its extra alerts are added with the tracker. */
	let picked = $state<Template | null>(null);
	let saving = $state(false);

	const tags = $derived(parseTags(tagText));
	const waitMin = $derived(parseWait(waitIn));
	const waitWrong = $derived(waitIn.trim() !== '' && waitMin === null);
	const inDays = $derived(wholeDays(waitMin));
	const ready = $derived(name.trim() !== '' && !waitWrong);

	const alerts = $derived.by((): NewAlert[] => {
		const out: NewAlert[] = [];
		if (waitMin !== null) {
			out.push({ ...afterAlert(waitMin, atTime), againMin: picked?.againMin ?? null });
		}
		if (kind === 'span' && picked?.runningMin) {
			out.push({ kind: 'running', minutes: picked.runningMin });
		}
		if (picked?.dailyAt) {
			out.push({ kind: 'at', atTime: picked.dailyAt, againMin: picked.againMin });
		}
		return out;
	});

	const where = $derived.by(() => {
		const parts = ['Goes to Trackers, under Custom.'];
		if (waitMin !== null) {
			parts.push(
				`It alerts ${waitText(waitMin)} after the last time${inDays ? `, at ${atTime || MORNING}` : ''}.`
			);
		}
		if (kind === 'span' && picked?.runningMin) {
			parts.push(`It also alerts when one runs longer than ${waitText(picked.runningMin)}.`);
		}
		if (picked?.dailyAt) parts.push(`It alerts at ${picked.dailyAt} on a day with no log.`);
		if (alerts.length === 0) parts.push('It has no alert: it only counts.');
		else if (waitMin !== null) parts.push('The first wait starts when you log it the first time.');
		return parts.join(' ');
	});

	const command = $derived(
		[
			'/track',
			name.trim().toLowerCase() || 'what you track',
			waitMin !== null ? `every ${waitText(waitMin)}` : '',
			...tags.map((t) => '#' + t)
		]
			.filter(Boolean)
			.join(' ')
	);

	function start(t: Template) {
		picked = t;
		kind = t.logKind;
		waitIn = t.waitMin ? waitText(t.waitMin) : '';
		atTime = t.atTime ?? MORNING;
		verb = t.verb;
		// The name of the starting point is only a first guess: it is selected, so typing replaces it.
		const el = document.getElementById('n-title') as HTMLInputElement | null;
		if (name.trim() === '' || TEMPLATES.some((x) => x.name === name)) name = t.name;
		el?.focus();
		requestAnimationFrame(() => el?.select());
	}

	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (!ready || saving) return;
		saving = true;
		const id = await actions.addTracker({
			title: name,
			logKind: kind,
			verb,
			tags,
			alerts,
			// Naps are for the day: the nights stay quiet.
			quietFrom: picked?.id === 'naps' ? '19:00' : null,
			quietTo: picked?.id === 'naps' ? '07:00' : null
		});
		await goto(trackerHref(id));
	}
</script>

<svelte:head><title>New tracker · Dua Cerbo</title></svelte:head>

<QuietCard
	area="trackers"
	crumb="TRACKERS / CUSTOM / NEW TRACKER"
	backHref={resolve('/trackers/custom')}
	backLabel="Back to trackers"
	strip="tracker / new"
	label="New tracker"
	onsubmit={add}
>
	<label class="sr-only" for="n-title">What do you track?</label>
	<!-- svelte-ignore a11y_autofocus -->
	<input
		id="n-title"
		class="q-title"
		type="text"
		placeholder="What do you track?"
		autocomplete="off"
		autofocus
		bind:value={name}
	/>

	<div class="q-pills">
		<label class="q-pill">
			<span class="q-k">EACH LOG IS</span>
			<select bind:value={kind}>
				{#each LOG_KINDS as k (k.id)}<option value={k.id}>{k.label}</option>{/each}
			</select>
		</label>
		<label class="q-pill" class:unset={waitMin === null}>
			<span class="q-k">ALERT ME AFTER</span>
			<input
				class="wait"
				type="text"
				placeholder="3 days, 1h 45m"
				autocomplete="off"
				autocapitalize="off"
				aria-describedby="n-wait-hint"
				bind:value={waitIn}
			/>
		</label>
		{#if inDays}
			<label class="q-pill">
				<span class="q-k">AT</span>
				<input type="time" bind:value={atTime} />
			</label>
		{/if}
		<label class="q-pill" class:unset={verb.trim() === ''}>
			<span class="q-k">BUTTON SAYS</span>
			<input
				class="verb"
				type="text"
				maxlength="24"
				placeholder={kind === 'span' ? 'Start' : 'Log it'}
				autocomplete="off"
				bind:value={verb}
			/>
		</label>
		<label class="q-pill" class:unset={tags.length === 0}>
			<span class="q-k">TAGS</span>
			<input
				class="tags"
				type="text"
				placeholder="#tag"
				autocapitalize="off"
				bind:value={tagText}
			/>
		</label>
	</div>
	<p id="n-wait-hint" class="hint" class:wrong={waitWrong} aria-live="polite">
		{#if waitWrong}
			"{waitIn.trim()}" is not a length of time. Type one such as 3 days, 1h 45m or 90 min.
		{:else}
			The alert counts from the last time you logged it. Leave it empty for no alert.
		{/if}
	</p>

	<div class="from">
		<span class="q-k">OR START FROM</span>
		{#each TEMPLATES as t (t.id)}
			<button
				type="button"
				class="btn quiet"
				class:on={picked?.id === t.id}
				aria-pressed={picked?.id === t.id}
				onclick={() => start(t)}
			>
				{t.label}
			</button>
		{/each}
	</div>

	<p class="q-where" aria-live="polite">{where}</p>

	<div class="q-buttons">
		<button type="submit" class="btn solid" disabled={!ready || saving}>
			Add tracker<span class="key">↵</span>
		</button>
		<a class="q-cancel" href={resolve('/trackers/custom')}>Cancel</a>
	</div>

	{#snippet fast()}Faster, from any screen: <span class="mono">{command}</span>{/snippet}
</QuietCard>

<style>
	.wait {
		width: 150px;
	}
	.verb {
		width: 110px;
	}
	.hint {
		margin-top: 10px;
		font-size: 13px;
		color: var(--muted);
	}
	.hint.wrong {
		color: var(--journal-dark);
	}
	.from {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 8px;
		margin-top: 20px;
	}
	.from .btn {
		min-height: 44px;
	}
	.from .btn.on {
		background: var(--a-tint);
		color: var(--a-dark);
		font-weight: 500;
	}
</style>
