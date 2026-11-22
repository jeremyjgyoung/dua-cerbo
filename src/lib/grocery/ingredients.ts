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

const HEADING =
	/^\s*(?:#+\s*)?(ingredients|method|instructions|directions|steps|preparation|notes?)\s*:?\s*$/i;
const SERVES = /\b(?:serves|servings?|for)\s*:?\s*(\d{1,2})\b/i;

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
	const serves = SERVES.exec(text);
	const start = lines.findIndex((l) => /^\s*(?:#+\s*)?ingredients\s*:?\s*$/i.test(l));
	let wanted: string[];
	if (start >= 0) {
		const after = lines.slice(start + 1);
		const end = after.findIndex((l) => HEADING.test(l) || /^\s*#+\s/.test(l));
		wanted = end >= 0 ? after.slice(0, end) : after;
	} else {
		wanted = lines.filter((l) => /^\s*(?:[-*•]\s+|\d|[½¼¾⅓⅔])/.test(l) && !SERVES.test(l));
	}
	const ingredients: Ingredient[] = [];
	for (const l of wanted) {
		if (!l.trim() || SERVES.test(l)) continue;
		const ing = parseIngredient(l);
		if (ing) ingredients.push(ing);
	}
	return { serves: serves ? Number(serves[1]) : 4, ingredients };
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

/** The name as it is compared: lower case, one space between words, no plural "s" on the last word. */
export function nameKey(name: string): string {
	const n = name.toLowerCase().replace(/\s+/g, ' ').trim();
	return n.replace(/(?<=[a-z]{3})(?:es|s)$/, (end) =>
		end === 'es' && /(?:to|ch|sh|x)es$/.test(n) ? '' : end === 's' ? '' : end
	);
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
