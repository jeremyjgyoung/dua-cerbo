<script lang="ts">
	// To buy: things clipped to buy later. "Decided" ones first, then the ones you are thinking over.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import Check from '#lib/components/Check.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import PersonChip from '#lib/components/PersonChip.svelte';
	import ShareLabel from '#lib/components/ShareLabel.svelte';
	import TaskViews from '#lib/components/TaskViews.svelte';
	import {
		BUYS_SQL,
		BUY_TABLES,
		parsePrice,
		priceText,
		sumText,
		type BuyRow
	} from '#lib/data/buy.js';
	import { splitWords } from '#lib/data/refs.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { dateText, toDay } from '#lib/utils/dates.js';

	const today = $derived(clock.today);
	const all = liveQuery<BuyRow>(BUYS_SQL, () => [], BUY_TABLES);
	const open = $derived(all.rows.filter((b) => b.done_at === null));
	const decided = $derived(open.filter((b) => b.state === 'decided'));
	const thinking = $derived(open.filter((b) => b.state === 'thinking'));
	const bought = $derived(
		all.rows.filter((b) => b.done_at !== null).sort((a, b) => b.done_at! - a.done_at!)
	);
	const groups = $derived([
		{ id: 'decided', title: 'to buy / decided', rows: decided },
		{ id: 'thinking', title: 'to buy / thinking it over', rows: thinking }
	]);
	let showBought = $state(false);

	const pickedId = $derived(page.url.searchParams.get('item'));
	const selected = $derived(all.rows.find((b) => b.id === pickedId) ?? decided[0] ?? thinking[0]);
	const linkTo = (id: string) => resolve('/tasks/buy') + `?item=${id}`;

	const meta = (b: BuyRow) =>
		[
			b.shop || (b.url ? '' : 'typed, no link yet'),
			`clipped ${dateText(toDay(new Date(b.created_at)))}`,
			b.body.split('\n')[0]
		]
			.filter(Boolean)
			.join(' · ');
	const byText = (b: BuyRow) => (b.due_day ? `by ${dateText(b.due_day)}` : 'no date');
	const late = (b: BuyRow) => b.due_day !== null && b.due_day < today && b.done_at === null;

	const blurOnEnter = (e: KeyboardEvent) => {
		if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur();
	};
	function saveText(field: 'title' | 'body' | 'shop' | 'url', e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (field === 'title' && !value) return;
		if (value !== (selected[field] ?? '')) {
			void actions.updateBuy(selected.id, { [field]: field === 'url' ? value || null : value });
		}
	}
	// A price that cannot be read is said so, and nothing is saved: the old price stays.
	let badPrice = $state(false);
	function savePrice(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		badPrice = false;
		if (!value) {
			if (selected.price_cents !== null) void actions.updateBuy(selected.id, { price_cents: null });
			return;
		}
		const price = parsePrice(value);
		if (!price) {
			badPrice = true;
			return;
		}
		// Leaving the field without a change writes nothing.
		if (price.cents === selected.price_cents && price.currency === selected.currency) return;
		void actions.updateBuy(selected.id, { price_cents: price.cents, currency: price.currency });
	}
	function savePeople(e: Event) {
		const people = [
			...new Set(
				(e.currentTarget as HTMLInputElement).value
					.split(/[\s,]+/)
					.map((p) => p.replace(/^@/, '').toLowerCase())
					.filter((p) => /^[\p{L}\p{N}_-]+$/u.test(p))
			)
		].sort();
		if (people.join(' ') !== splitWords(selected.people).join(' '))
			void actions.updateBuy(selected.id, { people });
	}
	function saveTags(e: Event) {
		const tags = (e.currentTarget as HTMLInputElement).value
			.split(/[\s,]+/)
			.map((t) => t.replace(/^#/, '').toLowerCase())
			.filter(Boolean);
		if (tags.join(' ') !== splitWords(selected.tags).join(' '))
			void actions.updateBuy(selected.id, { tags });
	}
	async function remove() {
		if (!confirm(`Delete "${selected.title}"?`)) return;
		await actions.deleteItem(selected.id);
		await goto(resolve('/tasks/buy'), { reset: false });
	}
</script>

<PageHeader
	kicker={`${open.length} to buy · ${decided.length} decided · ${open.filter((b) => b.due_day).length} with a date`}
	title="To buy"
>
	<a class="btn" data-area="tasks" href={resolve('/tasks/buy/new')}>
		<svg
			aria-hidden="true"
			width="12"
			height="12"
			viewBox="0 0 12 12"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
		>
			<path d="M6 1v10M1 6h10" />
		</svg>
		New clip
	</a>
	<TaskViews current="buy" />
</PageHeader>

<Bar home="buy" />

<div class="cols" data-sveltekit-reset="false">
	<div class="col main">
		{#snippet row(b: BuyRow)}
			<div class="row" class:selected={b.id === selected?.id} class:done={b.done_at !== null}>
				<Check
					checked={b.done_at !== null}
					label={`Bought: ${b.title}`}
					onchange={(c: boolean) => void actions.setDone(b.id, c)}
				/>
				<span class="thumb" class:typed={!b.url} aria-hidden="true">
					{(b.shop || b.title).charAt(0).toUpperCase()}
				</span>
				<span class="what">
					<a
						class="name"
						href={linkTo(b.id)}
						aria-current={b.id === selected?.id ? 'true' : undefined}
					>
						{b.title}
					</a>
					<span class="meta">{meta(b)}</span>
				</span>
				{#if b.tags || b.people}
					<span class="tags mono">
						{#each splitWords(b.tags) as t (t)}<span>#{t}</span>{/each}
						{#each splitWords(b.people) as p (p)}<PersonChip handle={p} small />{/each}
					</span>
				{/if}
				<span class="slot mono" class:placed={!!b.due_day} class:late={late(b)}>
					{b.done_at !== null ? `bought ${dateText(toDay(new Date(b.done_at)))}` : byText(b)}
				</span>
				<span class="price mono" class:none={b.price_cents === null}>
					{b.price_cents === null ? 'no price' : priceText(b.price_cents, b.currency)}
				</span>
			</div>
		{/snippet}

		{#each groups as g (g.id)}
			<Panel area="tasks" title={g.title}>
				{#snippet meta()}<span>
						{g.rows.length}{sumText(g.rows) ? ` · ${sumText(g.rows)}` : ''}
					</span>{/snippet}
				{#each g.rows as b (b.id)}
					{@render row(b)}
				{:else}
					{#if all.ready}
						<p class="empty">
							{g.id === 'decided'
								? 'Nothing is decided. When you are sure about a clip, say so on it.'
								: 'Nothing to think over.'}
						</p>
					{/if}
				{/each}
			</Panel>
		{/each}

		<div class="strip dashed">
			<span>
				<span class="mono">to buy / bought</span> · {bought.length}
				{bought.length === 1 ? 'thing' : 'things'}. Tick a clip when you have bought it, and it
				moves here with the day.
			</span>
			{#if bought.length}
				<button
					type="button"
					class="btn small"
					data-area="tasks"
					aria-expanded={showBought}
					onclick={() => (showBought = !showBought)}
				>
					{showBought ? 'Hide them' : 'Show them'}
				</button>
			{/if}
		</div>
		{#if showBought && bought.length}
			<Panel area="tasks" title="to buy / bought">
				{#snippet meta()}<span>{sumText(bought)}</span>{/snippet}
				{#each bought as b (b.id)}{@render row(b)}{/each}
			</Panel>
		{/if}
	</div>

	<div class="col side">
		{#if selected}
			<Panel area="tasks" title="to buy / selected">
				{#snippet meta()}<span>
						{selected.done_at !== null ? 'bought' : selected.state}
					</span>{/snippet}
				<div class="detail">
					{#key selected.id}
						<div
							class="picture"
							role="img"
							aria-label="No picture: the app cannot read the page yet"
						>
							{selected.url ? 'no picture yet' : 'typed, no link'}
						</div>
						<label class="sr-only" for="b-title">What it is</label>
						<input
							id="b-title"
							class="title serif"
							type="text"
							value={selected.title}
							onblur={(e) => saveText('title', e)}
							onkeydown={blurOnEnter}
						/>
						<div class="fields">
							<div class="field">
								<label class="k mono" for="b-price">PRICE</label>
								<input
									id="b-price"
									type="text"
									inputmode="decimal"
									placeholder="$0"
									value={priceText(selected.price_cents, selected.currency)}
									aria-invalid={badPrice}
									aria-describedby={badPrice ? 'b-price-bad' : undefined}
									onblur={savePrice}
									onkeydown={blurOnEnter}
								/>
								{#if badPrice}
									<span class="bad" id="b-price-bad" role="alert">
										Not a price. Write it like $129 or 129.50. The old price is kept.
									</span>
								{/if}
							</div>
							<div class="field">
								<label class="k mono" for="b-shop">FROM</label>
								<input
									id="b-shop"
									type="text"
									placeholder="The shop"
									value={selected.shop}
									onblur={(e) => saveText('shop', e)}
									onkeydown={blurOnEnter}
								/>
							</div>
							<div class="field">
								<label class="k mono" for="b-url">LINK</label>
								<input
									id="b-url"
									class="mono wide"
									type="url"
									placeholder="Paste a link"
									value={selected.url ?? ''}
									onblur={(e) => saveText('url', e)}
									onkeydown={blurOnEnter}
								/>
							</div>
							<div class="field">
								<label class="k mono" for="b-by">BUY BY</label>
								<input
									id="b-by"
									type="date"
									value={selected.due_day ?? ''}
									onchange={(e) =>
										actions.updateBuy(selected.id, { due_day: e.currentTarget.value || null })}
								/>
								{#if selected.due_day}<span class="note mono">shows on that day</span>{/if}
							</div>
							<div class="field">
								<label class="k mono" for="b-for">FOR</label>
								<input
									id="b-for"
									type="text"
									placeholder="@sam, if it is for someone"
									autocomplete="off"
									autocapitalize="off"
									value={splitWords(selected.people)
										.map((p) => '@' + p)
										.join(' ')}
									onblur={savePeople}
									onkeydown={blurOnEnter}
								/>
								{#if selected.people}
									<span class="chips">
										{#each splitWords(selected.people) as p (p)}<PersonChip
												handle={p}
												small
											/>{/each}
										<span class="muted">a mention. They cannot see this.</span>
									</span>
								{/if}
							</div>
							<div class="field">
								<label class="k mono" for="b-note">NOTE</label>
								<input
									id="b-note"
									class="wide"
									type="text"
									placeholder="A note, if you want one"
									value={selected.body}
									onblur={(e) => saveText('body', e)}
									onkeydown={blurOnEnter}
								/>
							</div>
							<div class="field">
								<label class="k mono" for="b-tags">TAGS</label>
								<input
									id="b-tags"
									class="mono wide tags-in"
									type="text"
									placeholder="#tag"
									value={splitWords(selected.tags)
										.map((t) => '#' + t)
										.join(' ')}
									onblur={saveTags}
									onkeydown={blurOnEnter}
								/>
							</div>
							<div class="field">
								<span class="k mono">SHARED</span>
								<ShareLabel itemId={selected.id} />
							</div>
						</div>
					{/key}
					<div class="buttons">
						{#if selected.url}
							<a
								class="btn solid"
								data-area="tasks"
								href={selected.url}
								target="_blank"
								rel="noopener noreferrer"
							>
								Open the page
							</a>
						{/if}
						<button
							type="button"
							class="btn"
							data-area="tasks"
							onclick={() => actions.setDone(selected.id, selected.done_at === null)}
						>
							{selected.done_at === null ? 'Mark bought' : 'Not bought yet'}
						</button>
						{#if selected.done_at === null}
							<button
								type="button"
								class="btn"
								data-area="tasks"
								onclick={() =>
									actions.updateBuy(selected.id, {
										state: selected.state === 'decided' ? 'thinking' : 'decided'
									})}
							>
								{selected.state === 'decided' ? 'Back to thinking' : 'I have decided'}
							</button>
						{/if}
						<button type="button" class="btn quiet" onclick={remove}>Delete</button>
					</div>
				</div>
			</Panel>
		{/if}

		<Panel area="tasks" title="to buy / what it adds up to">
			<div class="tiles">
				<div>
					<div class="num serif">{sumText(decided) || '—'}</div>
					<div class="cap mono">
						decided, {decided.length}
						{decided.length === 1 ? 'thing' : 'things'}
					</div>
				</div>
				<div>
					<div class="num serif">{sumText(thinking) || '—'}</div>
					<div class="cap mono">
						thinking, {thinking.filter((b) => b.price_cents !== null).length} with a price
					</div>
				</div>
			</div>
		</Panel>

		<div class="strip dashed how">
			<p>
				<strong>To clip:</strong> type <span class="mono">/buy</span>, what it is, its price with
				the sign, and paste the link. The link is kept, and the day after
				<span class="mono">by</span> is the day to buy it by.
			</p>
			<p>
				<strong>Later:</strong> the name, price and picture read from the page, a button in the browser,
				and Share on the phone.
			</p>
		</div>
	</div>
</div>

<style>
	.cols {
		display: flex;
		flex-wrap: wrap;
		gap: var(--gap);
		margin-top: var(--gap);
	}
	.col {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--gap);
	}
	.main {
		flex: 1.7 1 520px;
	}
	.side {
		flex: 1 1 320px;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 68px;
		padding: 6px 14px;
		border-top: 1px solid var(--line-3);
	}
	.row:first-of-type {
		border-top: 0;
	}
	.row.selected {
		background: var(--tasks-wash);
	}
	.thumb {
		flex: 0 0 44px;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 44px;
		border: 1px solid var(--line-2);
		border-radius: var(--radius-s);
		background: var(--neutral-tint);
		color: var(--ink-2);
		font-family: var(--serif);
		font-size: 18px;
		font-weight: 600;
	}
	.thumb.typed {
		border-style: dashed;
		border-color: var(--dash);
		background: none;
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.name {
		display: block;
		color: inherit;
		font-weight: 500;
		text-decoration: none;
	}
	.name:hover {
		text-decoration: underline;
	}
	.selected .name {
		font-weight: 600;
	}
	.done {
		color: var(--muted);
	}
	.done .name {
		text-decoration: line-through;
	}
	.meta {
		display: block;
		font-size: 12px;
		color: var(--muted);
	}
	.tags {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 0 8px;
		font-size: 12px;
		color: var(--tags-mid);
	}
	.slot {
		flex: 0 0 104px;
		padding: 3px 0;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-xs);
		text-align: center;
		font-size: 12px;
		color: var(--muted);
	}
	.slot.placed {
		border: 1px solid transparent;
		background: var(--calendar-tint);
		color: var(--calendar-dark);
	}
	.slot.late {
		background: var(--journal-tint);
		color: var(--journal-dark);
	}
	.done .slot {
		border-color: transparent;
		background: none;
		color: inherit;
	}
	.price {
		flex: 0 0 68px;
		text-align: right;
		font-size: 14px;
		font-weight: 500;
	}
	.price.none {
		font-size: 12px;
		font-weight: 400;
		color: var(--muted);
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
	}
	.strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
		padding: 12px 14px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
		color: var(--ink-2);
	}
	.strip .mono {
		font-size: 12px;
	}
	.how {
		display: block;
	}
	.how p + p {
		margin-top: 8px;
	}
	.how .mono {
		color: var(--ink);
	}
	.detail {
		padding: 16px;
	}
	.picture {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 110px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-s);
		color: var(--muted);
		font-family: var(--mono);
		font-size: 12px;
	}
	.title {
		display: block;
		width: 100%;
		margin-top: 12px;
		padding: 0 0 4px;
		border: 0;
		border-bottom: 1px solid var(--line-3);
		border-radius: 0;
		background: transparent;
		font-size: 24px;
		line-height: 1.25;
		font-weight: 600;
	}
	.fields {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-top: 14px;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 36px;
	}
	.k {
		flex: 0 0 64px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.field input {
		min-width: 0;
		min-height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.field .wide {
		flex: 1;
	}
	.field input.mono {
		font-size: 12px;
	}
	.field input[aria-invalid='true'] {
		border-color: var(--journal-dark);
	}
	.bad {
		font-size: 12px;
		color: var(--journal-dark);
	}
	.tags-in {
		color: var(--tags-mid);
	}
	.note {
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		background: var(--calendar-tint);
		color: var(--calendar-dark);
		font-size: 12px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
	}
	.muted {
		font-size: 13px;
		color: var(--muted);
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 16px;
	}
	.tiles {
		display: flex;
		gap: 8px;
		padding: 14px 16px 16px;
	}
	.tiles > div {
		flex: 1;
		min-width: 0;
		padding: 8px 10px;
		border: 1px solid var(--line-2);
		border-radius: var(--radius-s);
	}
	.num {
		font-size: 26px;
		line-height: 1.1;
		font-weight: 600;
	}
	.cap {
		margin-top: 2px;
		font-size: 11px;
		color: var(--muted);
	}
	@media (max-width: 560px) {
		.tags,
		.thumb {
			display: none;
		}
		.slot {
			flex-basis: 92px;
		}
	}
</style>
