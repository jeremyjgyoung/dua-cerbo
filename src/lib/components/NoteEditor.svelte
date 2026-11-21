<script lang="ts">
	// The text editor for notes. It reads and writes Markdown, so a note's text is
	// never locked in an editor's private format.
	// Use inside {#key id}: the editor takes its text once, when it is made.
	import { Editor } from '@tiptap/core';
	import Placeholder from '@tiptap/extension-placeholder';
	import { Markdown } from '@tiptap/markdown';
	import StarterKit from '@tiptap/starter-kit';
	import { onMount } from 'svelte';

	let {
		value,
		onchange,
		label,
		placeholder = 'Start writing'
	}: {
		/** The Markdown to start with. */
		value: string;
		/** Called with the new Markdown after each change. */
		onchange: (markdown: string) => void;
		/** Read by screen readers. */
		label: string;
		placeholder?: string;
	} = $props();

	let host: HTMLDivElement;
	let editor: Editor | null = null;
	// Which marks are on at the cursor, so the buttons can show it.
	let on = $state({
		heading: false,
		bold: false,
		italic: false,
		bullets: false,
		numbers: false,
		quote: false
	});

	function sync(e: Editor) {
		on = {
			heading: e.isActive('heading', { level: 2 }),
			bold: e.isActive('bold'),
			italic: e.isActive('italic'),
			bullets: e.isActive('bulletList'),
			numbers: e.isActive('orderedList'),
			quote: e.isActive('blockquote')
		};
	}

	onMount(() => {
		const made = new Editor({
			element: host,
			extensions: [StarterKit, Markdown, Placeholder.configure({ placeholder })],
			content: value,
			contentType: 'markdown',
			editorProps: {
				attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': label }
			},
			onUpdate: ({ editor: e }) => {
				onchange(e.getMarkdown());
				sync(e);
			},
			onSelectionUpdate: ({ editor: e }) => sync(e)
		});
		editor = made;
		return () => made.destroy();
	});

	const TOOLS = [
		{
			key: 'heading',
			label: 'Heading',
			text: 'H',
			run: (e: Editor) => e.chain().focus().toggleHeading({ level: 2 }).run()
		},
		{
			key: 'bold',
			label: 'Bold',
			text: 'B',
			run: (e: Editor) => e.chain().focus().toggleBold().run()
		},
		{
			key: 'italic',
			label: 'Italic',
			text: 'I',
			run: (e: Editor) => e.chain().focus().toggleItalic().run()
		},
		{
			key: 'bullets',
			label: 'List',
			text: '• list',
			run: (e: Editor) => e.chain().focus().toggleBulletList().run()
		},
		{
			key: 'numbers',
			label: 'Numbered list',
			text: '1. list',
			run: (e: Editor) => e.chain().focus().toggleOrderedList().run()
		},
		{
			key: 'quote',
			label: 'Quote',
			text: '“ quote',
			run: (e: Editor) => e.chain().focus().toggleBlockquote().run()
		}
	] as const;
</script>

<div class="tools mono" role="toolbar" aria-label="Text style">
	{#each TOOLS as t (t.key)}
		<button
			type="button"
			aria-label={t.label}
			aria-pressed={on[t.key]}
			class:b={t.key === 'bold'}
			class:i={t.key === 'italic'}
			onclick={() => editor && t.run(editor)}
		>
			{t.text}
		</button>
	{/each}
</div>
<div class="editor" bind:this={host}></div>

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		font-size: 12px;
	}
	.tools button {
		min-width: 34px;
		min-height: 32px;
		padding: 0 10px;
		border: 0;
		border-radius: var(--radius-s);
		background: var(--neutral-tint);
		color: var(--ink);
	}
	.tools button[aria-pressed='true'] {
		background: var(--notes-button);
		color: var(--notes-on);
	}
	.tools .b {
		font-weight: 700;
	}
	.tools .i {
		font-style: italic;
	}
	.editor {
		margin-top: 12px;
	}
	.editor :global(.tiptap) {
		min-height: 260px;
		font-size: 16px;
		line-height: 1.7;
		outline: none;
	}
	.editor :global(.tiptap > * + *) {
		margin-top: 0.7em;
	}
	.editor :global(.tiptap h1),
	.editor :global(.tiptap h2),
	.editor :global(.tiptap h3) {
		font-family: var(--serif);
		font-weight: 600;
		line-height: 1.25;
	}
	.editor :global(.tiptap h1) {
		font-size: 26px;
	}
	.editor :global(.tiptap h2) {
		font-size: 21px;
	}
	.editor :global(.tiptap h3) {
		font-size: 18px;
	}
	.editor :global(.tiptap ul),
	.editor :global(.tiptap ol) {
		padding-left: 22px;
	}
	.editor :global(.tiptap li p) {
		margin: 0;
	}
	.editor :global(.tiptap blockquote) {
		margin: 0;
		padding-left: 14px;
		border-left: 3px solid var(--line);
		color: var(--ink-2);
	}
	.editor :global(.tiptap code) {
		padding: 1px 5px;
		border-radius: 4px;
		background: var(--neutral-tint);
		font-family: var(--mono);
		font-size: 0.88em;
	}
	.editor :global(.tiptap pre) {
		padding: 12px 14px;
		border-radius: var(--radius-s);
		background: var(--neutral-tint);
		overflow-x: auto;
	}
	.editor :global(.tiptap pre code) {
		padding: 0;
		background: none;
	}
	.editor :global(.tiptap a) {
		color: var(--notes-dark);
	}
	.editor :global(.tiptap hr) {
		border: 0;
		border-top: 1px solid var(--line);
	}
	.editor :global(.tiptap p.is-editor-empty:first-child::before) {
		content: attr(data-placeholder);
		float: left;
		height: 0;
		color: var(--muted);
		pointer-events: none;
	}
</style>
