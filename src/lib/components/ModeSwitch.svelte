<script lang="ts">
	// The calendar's two modes, as two wide cards. Plan looks ahead; Activity looks back.
	import { resolve } from '$app/paths';

	let { mode }: { mode: 'plan' | 'activity' } = $props();
</script>

<nav aria-label="Calendar mode" data-area="calendar">
	<a href={resolve('/calendar')} aria-current={mode === 'plan' ? 'page' : undefined}>
		<span class="icon" aria-hidden="true">
			<svg
				width="18"
				height="18"
				viewBox="0 0 16 16"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<path d="M2 8h11M9 4l4 4-4 4" />
			</svg>
		</span>
		<span class="text">
			<span class="name serif">Plan</span>
			<span class="what">What is ahead. Your events, and the times you gave to to-dos.</span>
		</span>
		{#if mode === 'plan'}<span class="showing mono">SHOWING</span>{/if}
	</a>
	<a href={resolve('/calendar/activity')} aria-current={mode === 'activity' ? 'page' : undefined}>
		<span class="icon" aria-hidden="true">
			<svg
				width="18"
				height="18"
				viewBox="0 0 16 16"
				fill="none"
				stroke="currentColor"
				stroke-width="1.8"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<path d="M14 8H3M7 4L3 8l4 4" />
			</svg>
		</span>
		<span class="text">
			<span class="name serif">Activity</span>
			<span class="what">
				What you did. When you made and changed notes, to-dos, journal entries and saved items.
			</span>
		</span>
		{#if mode === 'activity'}<span class="showing mono">SHOWING</span>{/if}
	</a>
</nav>

<style>
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: var(--gap);
	}
	a {
		flex: 1 1 300px;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 68px;
		padding: 10px 16px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		color: var(--ink);
		text-decoration: none;
	}
	a[aria-current='page'] {
		border: 2px solid var(--calendar);
		background: var(--panel);
	}
	.icon {
		flex: 0 0 40px;
		height: 40px;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--radius-s);
		background: var(--neutral-tint);
		color: var(--ink-2);
	}
	a[aria-current='page'] .icon {
		background: var(--calendar);
		color: #fff;
	}
	.text {
		flex: 1;
		min-width: 0;
	}
	.name {
		display: block;
		font-size: 20px;
		line-height: 1.2;
		font-weight: 600;
	}
	.what {
		display: block;
		font-size: 13px;
		color: var(--ink-2);
	}
	.showing {
		padding: 3px 8px;
		border-radius: var(--radius-xs);
		background: var(--calendar-tint);
		color: var(--calendar-dark);
		font-size: 11px;
		letter-spacing: 0.06em;
	}
</style>
