<script lang="ts">
	// The tick box used for to-dos and habits. It is the Tasks green unless a screen sets --check.
	let {
		checked,
		label,
		onchange
	}: {
		checked: boolean;
		/** Read by screen readers, for example "Done: Buy milk". */
		label: string;
		onchange: (checked: boolean) => void;
	} = $props();
</script>

<button
	type="button"
	role="checkbox"
	aria-checked={checked}
	aria-label={label}
	class:checked
	onclick={() => onchange(!checked)}
>
	{#if checked}
		<svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
			<path
				d="M5 9.5l2.5 2.5L13 6.5"
				fill="none"
				stroke="#fff"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
			/>
		</svg>
	{/if}
</button>

<style>
	button {
		flex: 0 0 18px;
		width: 18px;
		height: 18px;
		padding: 0;
		border: 1.5px solid var(--check, var(--tasks));
		border-radius: 4px;
		background: var(--panel);
		position: relative;
	}
	/* A larger area to tap than the box that is drawn. */
	button::after {
		content: '';
		position: absolute;
		inset: -12px;
	}
	button.checked {
		background: var(--check, var(--tasks));
	}
	svg {
		display: block;
		margin: -1.5px;
	}
</style>
