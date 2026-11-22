<script lang="ts">
	// The timer, at the top of every screen while one is set. It stays while screens change.
	import { resolve } from '$app/paths';
	import { BLOCKS, clockText, phaseText } from '#lib/timer/core.js';
	import { timer } from '#lib/timer/timer.svelte.js';

	const c = $derived(timer.cursor);
	const stopwatch = $derived(c?.mode === 'stopwatch');
	const onBreak = $derived(c?.mode === 'pomodoro' && c.phase === 'break');
	const clock = $derived(clockText(stopwatch ? timer.elapsed : timer.remaining));
	// A pomodoro block that has not begun: the one before it ended, and this one waits for a click.
	const waiting = $derived(!!c && !timer.running && c.mode === 'pomodoro' && c.spentMs === 0);
	const stateText = $derived(
		!c
			? ''
			: waiting && onBreak
				? `block ${c.block} of ${BLOCKS} done · time for a break`
				: waiting
					? `next · ${phaseText(c)}`
					: (timer.running ? '' : 'paused · ') + phaseText(c)
	);
	const goText = $derived(
		timer.running ? 'Pause' : waiting ? (onBreak ? 'Start the break' : 'Start') : 'Resume'
	);

	// The time left is in the title of the tab too, while the clock is going.
	// Each screen sets its own title, so the time is put in front of whatever is there.
	const TIME_IN_TITLE = /^\d+(:\d\d)+ · /;
	$effect(() => {
		const front = c && timer.running ? `${clock} · ` : '';
		const rest = document.title.replace(TIME_IN_TITLE, '');
		if (document.title !== front + rest) document.title = front + rest;
	});
</script>

{#if c}
	<section class="strip" class:paused={!timer.running} aria-label="Timer" data-area="tasks">
		<div class="clock mono" role="timer" aria-label={`${clock} ${stopwatch ? 'so far' : 'left'}`}>
			{clock}
		</div>
		<div class="what">
			<a class="title" href={resolve('/tasks') + `?item=${c.itemId}`}>
				{onBreak ? `Break, then ${timer.title}` : timer.title}
			</a>
			<div class="state">
				<span class="mono">{stateText}</span>
				{#if !stopwatch}
					<span class="track" aria-hidden="true">
						<span style:width={`${timer.percent}%`}></span>
					</span>
				{/if}
			</div>
		</div>
		<button
			type="button"
			class="btn solid"
			onclick={() => (timer.running ? timer.pause() : timer.resume())}
		>
			{goText}
		</button>
		{#if onBreak}
			<button type="button" class="btn" onclick={() => timer.next()}>Skip the break</button>
		{/if}
		<button type="button" class="btn" onclick={() => timer.stop()}>Stop</button>
		<a class="open" href={resolve('/tasks/time')}>Open the timer</a>
	</section>
{/if}
{#if timer.error}
	<p class="error" role="alert" data-area="tasks">
		{timer.error}
		<button type="button" class="btn small" onclick={() => timer.dismissError()}>OK</button>
	</p>
{/if}

<style>
	.strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 16px;
		margin: 16px 36px 0;
		padding: 8px 8px 8px 16px;
		border: 1px solid var(--tasks);
		border-radius: 12px;
		background: var(--tasks-tint);
		color: var(--tasks-dark);
	}
	.strip.paused {
		border-style: dashed;
	}
	.clock {
		font-size: 26px;
		line-height: 1;
		font-weight: 500;
		letter-spacing: -0.02em;
		color: var(--ink);
	}
	.what {
		flex: 1 1 240px;
		min-width: 0;
	}
	.title {
		display: block;
		color: var(--ink);
		font-weight: 600;
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.title:hover {
		text-decoration: underline;
	}
	.state {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 2px;
		font-size: 12px;
	}
	.track {
		flex: 1;
		max-width: 260px;
		height: 6px;
		border-radius: 3px;
		background: var(--tasks-soft);
		overflow: hidden;
	}
	.track span {
		display: block;
		height: 6px;
		background: var(--tasks);
	}
	.btn {
		min-height: 44px;
		background: var(--panel);
	}
	.btn.solid {
		min-width: 88px;
		background: var(--tasks);
	}
	.error {
		display: flex;
		align-items: center;
		gap: 12px;
		margin: 8px 36px 0;
		padding: 8px 16px;
		border: 1px dashed var(--tasks);
		border-radius: 12px;
		color: var(--ink);
	}
	.open {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		padding: 0 10px;
		color: var(--tasks-dark);
	}
	@media (max-width: 720px) {
		.strip {
			margin: 10px 16px 0;
		}
		.error {
			margin: 8px 16px 0;
		}
		.open {
			display: none;
		}
	}
</style>
