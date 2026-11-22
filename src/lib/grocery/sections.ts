// The parts of a food store, the usual walk through two chains, and a guess at where a thing is.
// The orders are starting points: every store differs, so the person can change them.

export const SECTIONS = [
	'Produce',
	'Bakery',
	'Meat and fish',
	'Dairy and eggs',
	'Frozen',
	'Pantry',
	'Drinks',
	'Household',
	'Other'
] as const;
export type Section = (typeof SECTIONS)[number];

export interface BuiltInStore {
	id: string;
	name: string;
	/** One line that says what the order is. */
	line: string;
	order: Section[];
}

export const BUILT_IN_STORES: BuiltInStore[] = [
	{
		id: 'wholefoods',
		name: 'Whole Foods',
		line: 'The usual walk through a Whole Foods: produce at the door, household last.',
		order: [
			'Produce',
			'Bakery',
			'Meat and fish',
			'Dairy and eggs',
			'Frozen',
			'Pantry',
			'Drinks',
			'Household',
			'Other'
		]
	},
	{
		id: 'costco',
		name: 'Costco',
		line: 'The usual walk through a Costco: the dry aisles first, then the coolers and the bakery at the back.',
		order: [
			'Household',
			'Pantry',
			'Drinks',
			'Frozen',
			'Meat and fish',
			'Produce',
			'Dairy and eggs',
			'Bakery',
			'Other'
		]
	},
	{
		id: 'mine',
		name: 'My own order',
		line: 'Your own order, for the shop on the corner or the market.',
		order: [...SECTIONS]
	}
];

/** An order with every section in it once: the given ones first, then any that are missing. */
export function fullOrder(order: readonly string[]): Section[] {
	const known = order.filter((s): s is Section => (SECTIONS as readonly string[]).includes(s));
	const seen = new Set<string>();
	const out: Section[] = [];
	for (const s of [...known, ...SECTIONS]) {
		if (!seen.has(s)) {
			seen.add(s);
			out.push(s);
		}
	}
	return out;
}

// Words that say where a thing is. The first section with a word that is in the name wins,
// so the more exact words come first ("frozen peas" is Frozen, not Produce).
const WORDS: [Section, string[]][] = [
	['Frozen', ['frozen', 'ice cream', 'ice lolly', 'fish finger']],
	[
		'Household',
		[
			'soap',
			'detergent',
			'paper towel',
			'toilet paper',
			'tissue',
			'sponge',
			'bin bag',
			'trash bag',
			'foil',
			'cling film',
			'baking paper',
			'shampoo',
			'toothpaste',
			'toothbrush',
			'deodorant',
			'battery',
			'batteries',
			'candle',
			'cleaner',
			'bleach',
			'laundry',
			'napkin'
		]
	],
	[
		'Drinks',
		[
			'water',
			'juice',
			'soda',
			'cola',
			'beer',
			'wine',
			'coffee',
			'tea',
			'kombucha',
			'lemonade',
			'squash'
		]
	],
	[
		'Dairy and eggs',
		[
			'milk',
			'yogurt',
			'yoghurt',
			'cheese',
			'parmesan',
			'mozzarella',
			'feta',
			'butter',
			'cream',
			'egg',
			'creme fraiche',
			'kefir'
		]
	],
	[
		'Meat and fish',
		[
			'chicken',
			'beef',
			'pork',
			'lamb',
			'sausage',
			'bacon',
			'ham',
			'mince',
			'steak',
			'turkey',
			'salmon',
			'tuna',
			'cod',
			'prawn',
			'shrimp',
			'fish',
			'tofu'
		]
	],
	[
		'Bakery',
		[
			'bread',
			'loaf',
			'sourdough',
			'baguette',
			'roll',
			'bagel',
			'croissant',
			'tortilla',
			'pita',
			'bun'
		]
	],
	[
		'Pantry',
		[
			'gnocchi',
			'pasta',
			'spaghetti',
			'noodle',
			'rice',
			'lentil',
			'bean',
			'chickpea',
			'flour',
			'sugar',
			'salt',
			'pepper',
			'oil',
			'vinegar',
			'stock',
			'broth',
			'cumin',
			'paprika',
			'cinnamon',
			'spice',
			'oregano',
			'chilli flake',
			'tin',
			'can',
			'tomato paste',
			'passata',
			'sauce',
			'honey',
			'jam',
			'peanut butter',
			'cereal',
			'oats',
			'granola',
			'nut',
			'almond',
			'raisin',
			'chocolate',
			'biscuit',
			'cracker',
			'crisp',
			'chip',
			'mustard',
			'mayo',
			'ketchup',
			'soy sauce',
			'coconut milk',
			'yeast',
			'baking powder'
		]
	],
	[
		'Produce',
		[
			'apple',
			'banana',
			'lemon',
			'lime',
			'orange',
			'berry',
			'berries',
			'grape',
			'pear',
			'peach',
			'mango',
			'avocado',
			'tomato',
			'potato',
			'onion',
			'garlic',
			'ginger',
			'carrot',
			'celery',
			'pepper',
			'chilli',
			'cucumber',
			'courgette',
			'zucchini',
			'aubergine',
			'eggplant',
			'broccoli',
			'cauliflower',
			'cabbage',
			'kale',
			'spinach',
			'lettuce',
			'salad',
			'rocket',
			'herb',
			'basil',
			'parsley',
			'coriander',
			'cilantro',
			'mint',
			'thyme',
			'rosemary',
			'mushroom',
			'leek',
			'pea',
			'corn',
			'squash',
			'pumpkin',
			'beetroot',
			'radish',
			'spring onion',
			'scallion',
			'fruit',
			'vegetable'
		]
	]
];

// A few names where one word would send the thing to the wrong place.
const EXACT: Record<string, Section> = {
	'oat milk': 'Dairy and eggs',
	'coconut milk': 'Pantry',
	'peanut butter': 'Pantry',
	'black pepper': 'Pantry',
	'salt and pepper': 'Pantry',
	'ground cumin': 'Pantry',
	'vegetable stock': 'Pantry',
	'chicken stock': 'Pantry',
	'olive oil': 'Pantry',
	'sparkling water': 'Drinks',
	'dish soap': 'Household',
	'tomato paste': 'Pantry',
	'cherry tomatoes': 'Produce',
	'sweet potato': 'Produce',
	'red onion': 'Produce',
	'spring onion': 'Produce',
	eggplant: 'Produce',
	'butternut squash': 'Produce'
};

/** A guess at the section of a thing, from its name. 'Other' when no word is known. */
export function sectionFor(name: string): Section {
	const n = name.toLowerCase().trim();
	if (EXACT[n]) return EXACT[n];
	for (const [key, section] of Object.entries(EXACT)) {
		if (n.includes(key)) return section;
	}
	for (const [section, words] of WORDS) {
		// A word matches at the start of a word, so "peas" is found by "pea" but "speak" is not.
		if (words.some((w) => new RegExp(`(^|[^a-z])${w}`).test(n))) return section;
	}
	return 'Other';
}
