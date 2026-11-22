// Reads ingredient lines, as they are written in a recipe or typed in the bar.
// Pure functions: text in, a name with an amount out.

export interface Ingredient {
	name: string;
	/** null when the line gives no amount, as in "salt and pepper". */
	amount: number | null;
	/** 'g', 'l', 'tbsp', 'bag' and so on. '' for a plain count, as in "3 lemons". */
	unit: string;
}

const UNIT_WORDS: Record<string, string> = {
	g: 'g',
	gram: 'g',
	grams: 'g',
	kg: 'kg',
	ml: 'ml',
	l: 'l',
	litre: 'l',
	litres: 'l',
	liter: 'l',
	liters: 'l',
	tbsp: 'tbsp',
	tablespoon: 'tbsp',
	tablespoons: 'tbsp',
	tsp: 'tsp',
	teaspoon: 'tsp',
	teaspoons: 'tsp',
	cup: 'cup',
	cups: 'cup',
	oz: 'oz',
	lb: 'lb',
	lbs: 'lb',
	clove: 'clove',
	cloves: 'clove',
	bag: 'bag',
	bags: 'bag',
	can: 'can',
	cans: 'can',
	tin: 'tin',
	tins: 'tin',
	jar: 'jar',
	jars: 'jar',
	bunch: 'bunch',
	bunches: 'bunch',
	head: 'head',
	heads: 'head',
	pack: 'pack',
	packs: 'pack',
	packet: 'pack',
	packets: 'pack',
	bottle: 'bottle',
	bottles: 'bottle',
	slice: 'slice',
	slices: 'slice',
	piece: 'piece',
	pieces: 'piece',
	roll: 'roll',
	rolls: 'roll',
	pinch: 'pinch',
	handful: 'handful'
};

const FRACTIONS: Record<string, number> = {
	'½': 0.5,
	'¼': 0.25,
	'¾': 0.75,
	'⅓': 1 / 3,
	'⅔': 2 / 3
};

/** "2", "1.5", "1/2", "1 1/2", "½" at the start of some text, and what is left after it. */
function leadingNumber(text: string): { value: number; rest: string } | null {
	const m =
		/^(\d+)\s+(\d+)\/(\d+)\s*/.exec(text) ?? // 1 1/2
		/^(\d+)\/(\d+)\s*/.exec(text) ?? // 1/2
		/^(\d+(?:[.,]\d+)?)\s*([½¼¾⅓⅔])?\s*/.exec(text) ?? // 2, 1.5, 1½
		/^([½¼¾⅓⅔])\s*/.exec(text);
	if (!m) return null;
	let value: number;
	if (m.length === 4 && m[3] !== undefined) value = Number(m[1]) + Number(m[2]) / Number(m[3]);
	else if (m[0].includes('/')) value = Number(m[1]) / Number(m[2]);
	else if (FRACTIONS[m[1]]) value = FRACTIONS[m[1]];
	else value = Number(m[1].replace(',', '.')) + (m[2] ? FRACTIONS[m[2]] : 0);
	if (!Number.isFinite(value)) return null;
	return { value, rest: text.slice(m[0].length) };
}

/**
 * One ingredient line. It understands "500 g red lentils", "3 lemons", "1 bag baby spinach",
 * "2 tbsp olive oil", "oat milk x2", "salt and pepper" and a leading "-" or "*".
 * Returns null for a line with no name.
 */
export function parseIngredient(line: string): Ingredient | null {
	let text = line
		.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
		.replace(/\s+/g, ' ')
		.trim();
	// What comes after a comma or in brackets is how to cut it, not what to buy.
	text = text
		.replace(/\s*\([^)]*\)/g, '')
		.replace(/,\s.*$/, '')
		.trim();
	if (!text) return null;

	// "oat milk x2", "eggs x 12"
	const times = /^(.*\S)\s+[x×]\s?(\d+)$/i.exec(text);
	if (times) return { name: times[1], amount: Number(times[2]), unit: '' };

	const num = leadingNumber(text);
	if (!num) return { name: text, amount: null, unit: '' };
	let rest = num.rest.trim();
	let unit = '';
	// "500g" has no space before the unit; "500 g" has one. Both leave the unit as the next word.
	const word = /^([a-zA-Z]+)\.?(?:\s+|$)/.exec(rest);
	if (word && UNIT_WORDS[word[1].toLowerCase()]) {
		unit = UNIT_WORDS[word[1].toLowerCase()];
		rest = rest
			.slice(word[0].length)
			.replace(/^of\s+/i, '')
			.trim();
	}
	if (!rest) return null;
	return { name: rest, amount: num.value, unit };
}

/**
 * "500 g", "2", "1 1/2 cup" as an amount. Empty text is no amount.
 * Returns null for text that is not an amount ("lots").
 */
export function parseAmount(text: string): { amount: number | null; unit: string } | null {
	const t = text.replace(/\s+/g, ' ').trim();
	if (!t) return { amount: null, unit: '' };
	const num = leadingNumber(t);
	if (!num || !(num.value > 0)) return null;
	const rest = num.rest.trim().replace(/\.$/, '');
	if (!rest) return { amount: num.value, unit: '' };
	const unit = UNIT_WORDS[rest.toLowerCase()];
	return unit ? { amount: num.value, unit } : null;
}

const HEADING =
	/^\s*(?:#+\s*)?(ingredients|method|instructions|directions|steps|preparation|notes?)\s*:?\s*$/i;
// "Serves 4", "Servings: 6", "Makes 8", "for 4 people".
const SERVES =
	/\b(?:serves|servings?|makes)\s*:?\s*(\d{1,2})\b|\bfor\s+(\d{1,2})\s*(?:people|persons?|servings?|portions?|guests?)\b/i;
// "Lentil soup, for 6": "for" and a number at the end of a short line, as in a title.
// "Bake for 45 min, then rest for 10" is a sentence of the method, not six words or fewer.
const FOR_AT_END = /\bfor\s+(\d{1,2})\s*$/i;

/** How many people a recipe says it is for, or null when it does not say. */
export function servesOf(text: string): number | null {
	const m = SERVES.exec(text);
	if (m) return Number(m[1] ?? m[2]);
	for (const line of text.split(/\r?\n/)) {
		const end = FOR_AT_END.exec(line);
		if (end && line.trim().split(/\s+/).length <= 6) return Number(end[1]);
	}
	return null;
}
/** A numbered step of the method, such as "1. Fry the carrots": a number, a dot, and then words. */
const METHOD_STEP = /^\s*\d+[.)]\s+\D/;

export interface Recipe {
	/** How many people the amounts are for. 4 when the text does not say. */
	serves: number;
	ingredients: Ingredient[];
}

/**
 * The ingredients in the text of a recipe. With an "Ingredients" heading, the lines under it
 * up to the next heading. Without one, every line that looks like a list line or starts with an amount.
 */
export function parseRecipeText(text: string): Recipe {
	const lines = text.split(/\r?\n/);
	const serves = servesOf(text);
	const start = lines.findIndex((l) => /^\s*(?:#+\s*)?ingredients\s*:?\s*$/i.test(l));
	let wanted: string[];
	if (start >= 0) {
		const after = lines.slice(start + 1);
		const end = after.findIndex((l) => HEADING.test(l) || /^\s*#+\s/.test(l));
		wanted = end >= 0 ? after.slice(0, end) : after;
	} else {
		// No heading: the lines up to a "Method" heading that look like a list line or start with
		// an amount. A numbered step of the method starts with a number too, and is left out.
		const end = lines.findIndex((l) => HEADING.test(l));
		wanted = (end >= 0 ? lines.slice(0, end) : lines).filter(
			(l) => /^\s*(?:[-*•]\s+|\d|[½¼¾⅓⅔])/.test(l) && !METHOD_STEP.test(l)
		);
	}
	const ingredients: Ingredient[] = [];
	for (const l of wanted) {
		if (!l.trim() || servesOf(l) !== null) continue;
		const ing = parseIngredient(l);
		if (ing) ingredients.push(ing);
	}
	return { serves: serves ?? 4, ingredients };
}

/**
 * An amount for another number of people. Grams and millilitres are rounded to 10,
 * spoons and cups to a quarter, and things that are counted are rounded up.
 */
export function scaleAmount(
	amount: number | null,
	unit: string,
	from: number,
	to: number
): number | null {
	if (amount === null || from <= 0 || from === to) return amount;
	const raw = (amount * to) / from;
	if (unit === 'g' || unit === 'ml') return Math.max(10, Math.round(raw / 10) * 10);
	if (['kg', 'l', 'tbsp', 'tsp', 'cup', 'oz', 'lb'].includes(unit))
		return Math.max(0.25, Math.round(raw * 4) / 4);
	return Math.ceil(raw - 1e-9);
}

/** "500 g", "3", "1 bag", "2 tbsp", or '' when there is no amount. */
export function amountText(amount: number | null, unit: string): string {
	if (amount === null) return '';
	const n = Number.isInteger(amount) ? String(amount) : String(Math.round(amount * 100) / 100);
	return unit ? `${n} ${unit}` : n;
}

/**
 * "1 head + 3 clove": the amounts a thing is on the list for, added up for each unit.
 * `parts` are the amounts of its sources (typed by hand, and one for each recipe).
 */
export function amountsText(parts: readonly { amount: number | null; unit: string }[]): string {
	const sums: { unit: string; amount: number }[] = [];
	for (const p of parts) {
		if (p.amount === null) continue;
		const same = sums.find((s) => s.unit === p.unit);
		if (same) same.amount += p.amount;
		else sums.push({ unit: p.unit, amount: p.amount });
	}
	return sums.map((s) => amountText(s.amount, s.unit)).join(' + ');
}

/**
 * The name as it is compared: lower case, one space between words, and the last word in a form
 * that is the same for one and for many: "apples" and "apple", "tomatoes" and "tomato",
 * "berries" and "berry". The form is only for comparing, so it need not be a word.
 */
export function nameKey(name: string): string {
	const n = name.toLowerCase().replace(/\s+/g, ' ').trim();
	const cut = n.lastIndexOf(' ') + 1;
	const word = n.slice(cut);
	let key = word;
	// "pie" and "pies", "berry" and "berries" all end in "y" here.
	if (/[a-z]ies?$/.test(word)) key = word.replace(/ies?$/, 'y');
	else if (word.length < 4) key = word;
	else if (/(?:to|ch|sh|x|ss)es$/.test(word)) key = word.slice(0, -2);
	else if (/s$/.test(word) && !/(?:ss|us|is)$/.test(word)) key = word.slice(0, -1);
	return n.slice(0, cut) + key;
}

/** Things most kitchens have. A recipe import leaves them unticked. */
const STAPLES = [
	'salt',
	'pepper',
	'salt and pepper',
	'water',
	'olive oil',
	'oil',
	'sugar',
	'flour'
];
export const isStaple = (name: string): boolean =>
	STAPLES.includes(nameKey(name)) || STAPLES.includes(name.toLowerCase().trim());
