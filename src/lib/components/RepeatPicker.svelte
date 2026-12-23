<script lang="ts">
	// Chooses how often a habit repeats: every day, weekdays, or the days of the week that are picked.
	// At least one day stays picked, as a habit with no day is no habit.
	import { daysOfRepeat, repeatFromDays } from '#lib/data/habits.js';

	let { repeat, onchange }: { repeat: string; onchange: (repeat: string) => void } = $props();

	const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
	const picked = $derived(daysOfRepeat(repeat));
	/** True once "On chosen days" was picked, also while the days still make "every day". */
	let choosing = $state(false);
	const mode = $derived(
		choosing || repeat.startsWith('weekly:') ? 'days' : repeat === 'weekdays' ? 'weekdays' : 'daily'
	);

	function pickMode(e: Event) {
		const value = (e.currentTarget as HTMLSelectElement).value;
		choosing = value === 'days';
		if (value === 'daily' || value === 'weekdays') {
			if (value !== repeat) onchange(value);
		}
	}

	function toggle(day: number) {
		const next = picked.includes(day) ? picked.filter((d) => d !== day) : [...picked, day];
		const rule = repeatFromDays(next);
		if (rule && rule !== repeat) onchange(rule);
	}
</script>

<span class="pick">
	<select aria-label="How often it repeats" value={mode} onchange={pickMode}>
		<option value="daily">Every day</option>
		<option value="weekdays">Weekdays</option>
		<option value="days">On chosen days</option>
	</select>
	{#if mode === 'days'}
		<span class="days" role="group" aria-label="The days it is due on">
			{#each DAYS as name, i (name)}
				<button
					type="button"
					class="mono"
					aria-pressed={picked.includes(i + 1)}
					aria-label={name}
					title={name}
					disabled={picked.length === 1 && picked[0] === i + 1}
					onclick={() => toggle(i + 1)}
				>
					{name[0]}
				</button>
			{/each}
		</span>
	{/if}
</span>

<style>
	.pick {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	select {
		min-height: 30px;
		padding: 0 6px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: transparent;
		font: inherit;
	}
	.days {
		display: inline-flex;
		gap: 3px;
	}
	.days button {
		width: 28px;
		height: 28px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: transparent;
		font-size: 11px;
		color: var(--ink-2);
		cursor: pointer;
	}
	.days button[aria-pressed='true'] {
		border-color: var(--area, var(--ink));
		background: var(--area, var(--ink));
		color: #fff;
	}
	.days button:disabled {
		cursor: default;
	}
</style>
