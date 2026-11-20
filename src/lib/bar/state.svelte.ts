// What is typed in the bar, kept outside the component so it survives moving between screens.

export interface BarNote {
	text: string;
	area: string;
}

let text = $state('');
// These sets are replaced as a whole, never changed in place, so plain sets are enough.
/* eslint-disable svelte/prefer-svelte-reactivity */
let ignored = $state.raw<ReadonlySet<string>>(new Set());
let note = $state<BarNote | null>(null);

export const bar = {
	get text() {
		return text;
	},
	set text(v: string) {
		text = v;
		if (v.trim() === '') ignored = new Set();
	},
	/** Words that were read as a day or a time and then turned back into plain text. */
	get ignored() {
		return ignored;
	},
	ignore(word: string) {
		ignored = new Set([...ignored, word.toLowerCase()]);
	},
	/** The message about the last thing that was added. */
	get note() {
		return note;
	},
	set note(v: BarNote | null) {
		note = v;
	},
	focus() {
		const el = document.getElementById('bar-input') as HTMLInputElement | null;
		if (!el) return;
		el.focus();
		el.setSelectionRange(el.value.length, el.value.length);
	}
};
