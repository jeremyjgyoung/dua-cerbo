import { describe, expect, it } from 'vitest';
import {
	amountText,
	amountsText,
	isStaple,
	nameKey,
	parseAmount,
	parseIngredient,
	parseRecipeText,
	scaleAmount,
	servesOf
} from './ingredients';
import { BUILT_IN_STORES, SECTIONS, fullOrder, sectionFor } from './sections';

describe('an ingredient line', () => {
	it('gives a name, an amount and a unit', () => {
		expect(parseIngredient('500 g red lentils')).toEqual({
			name: 'red lentils',
			amount: 500,
			unit: 'g'
		});
		expect(parseIngredient('500g red lentils')).toEqual({
			name: 'red lentils',
			amount: 500,
			unit: 'g'
		});
		expect(parseIngredient('- 3 lemons')).toEqual({ name: 'lemons', amount: 3, unit: '' });
		expect(parseIngredient('1 bag baby spinach')).toEqual({
			name: 'baby spinach',
			amount: 1,
			unit: 'bag'
		});
		expect(parseIngredient('2 tbsp olive oil')).toEqual({
			name: 'olive oil',
			amount: 2,
			unit: 'tbsp'
		});
		expect(parseIngredient('1 l vegetable stock')).toEqual({
			name: 'vegetable stock',
			amount: 1,
			unit: 'l'
		});
		expect(parseIngredient('3 cloves of garlic, crushed')).toEqual({
			name: 'garlic',
			amount: 3,
			unit: 'clove'
		});
		expect(parseIngredient('1 1/2 cups yogurt')).toEqual({
			name: 'yogurt',
			amount: 1.5,
			unit: 'cup'
		});
		expect(parseIngredient('½ lemon (juice only)')).toEqual({
			name: 'lemon',
			amount: 0.5,
			unit: ''
		});
		expect(parseIngredient('oat milk x2')).toEqual({ name: 'oat milk', amount: 2, unit: '' });
		expect(parseIngredient('Salt and pepper')).toEqual({
			name: 'Salt and pepper',
			amount: null,
			unit: ''
		});
		expect(parseIngredient('   ')).toBeNull();
	});

	it('is shown again as a short amount', () => {
		expect(amountText(500, 'g')).toBe('500 g');
		expect(amountText(3, '')).toBe('3');
		expect(amountText(1.5, 'cup')).toBe('1.5 cup');
		expect(amountText(null, '')).toBe('');
	});

	it('is scaled for more or fewer people', () => {
		expect(scaleAmount(500, 'g', 4, 6)).toBe(750);
		expect(scaleAmount(300, 'g', 4, 3)).toBe(230);
		expect(scaleAmount(1, '', 4, 6)).toBe(2); // one onion for four is two for six
		expect(scaleAmount(6, '', 4, 2)).toBe(3);
		expect(scaleAmount(2, 'tbsp', 4, 6)).toBe(3);
		expect(scaleAmount(null, '', 4, 6)).toBeNull();
		expect(scaleAmount(500, 'g', 4, 4)).toBe(500);
	});

	it('has a name that finds the same thing again', () => {
		expect(nameKey('Lemons')).toBe('lemon');
		expect(nameKey('  Baby   Spinach ')).toBe('baby spinach');
		expect(nameKey('Cherry tomatoes')).toBe('cherry tomato');
		expect(nameKey('Eggs')).toBe('egg');
		expect(nameKey('Peas')).toBe('pea');
		expect(isStaple('Salt and pepper')).toBe(true);
		expect(isStaple('Olive oil')).toBe(true);
		expect(isStaple('Parmesan')).toBe(false);
	});
});

describe('one and many', () => {
	it('have the same name to compare, whatever the ending', () => {
		const same = (a: string, b: string) => expect(nameKey(a)).toBe(nameKey(b));
		same('apple', 'Apples');
		same('orange', 'oranges');
		same('lime', 'limes');
		same('red grape', 'Red grapes');
		same('tomato', 'tomatoes');
		same('peach', 'peaches');
		same('box', 'boxes');
		same('berry', 'berries');
		same('cookie', 'cookies');
		same('pie', 'pies');
		// Words that end in "s" as they are stay as they are.
		expect(nameKey('hummus')).toBe('hummus');
		expect(nameKey('couscous')).toBe('couscous');
		expect(nameKey('asparagus')).toBe('asparagus');
		expect(nameKey('swiss')).toBe('swiss');
		expect(nameKey('gas')).toBe('gas');
		// Only the last word changes.
		expect(nameKey('Peas and carrots')).toBe('peas and carrot');
	});

	it('read an amount on its own, and add up amounts by their unit', () => {
		expect(parseAmount('')).toEqual({ amount: null, unit: '' });
		expect(parseAmount('2')).toEqual({ amount: 2, unit: '' });
		expect(parseAmount('500 g')).toEqual({ amount: 500, unit: 'g' });
		expect(parseAmount('1 1/2 cups')).toEqual({ amount: 1.5, unit: 'cup' });
		expect(parseAmount('lots')).toBeNull();
		expect(parseAmount('2 big ones')).toBeNull();

		expect(
			amountsText([
				{ amount: 1, unit: 'head' },
				{ amount: 3, unit: 'clove' },
				{ amount: 1, unit: 'head' },
				{ amount: null, unit: '' }
			])
		).toBe('2 head + 3 clove');
		expect(amountsText([])).toBe('');
	});
});

describe('the text of a recipe', () => {
	it('takes "for 4" as servings only when it is about people', () => {
		expect(servesOf('Serves 6')).toBe(6);
		expect(servesOf('Servings: 2')).toBe(2);
		expect(servesOf('Dinner for 4')).toBe(4);
		expect(servesOf('Enough for 8 people')).toBe(8);
		expect(servesOf('Simmer for 20 minutes')).toBeNull();
		expect(servesOf('Bake for 45 min, then rest for 10')).toBeNull();
		const soup = parseRecipeText('500 g lentils\n2 onions\nSimmer for 20 minutes.');
		expect(soup.serves).toBe(4);
	});

	it('leaves the numbered steps of the method out when there is no heading', () => {
		const r = parseRecipeText(
			[
				'Lentil soup, for 6',
				'500 g red lentils',
				'4 carrots',
				'- 1 onion',
				'1. Fry the onion and the carrots.',
				'2) Add the lentils and 1 l of water.',
				'',
				'Method',
				'3 minutes of stirring at the end'
			].join('\n')
		);
		expect(r.serves).toBe(6);
		expect(r.ingredients.map((i) => i.name)).toEqual(['red lentils', 'carrots', 'onion']);
		// A numbered list of ingredients is still read.
		const numbered = parseRecipeText('1. 500 g flour\n2. 2 eggs');
		expect(numbered.ingredients.map((i) => i.name)).toEqual(['flour', 'eggs']);
	});

	it('gives the lines under "Ingredients" and how many it serves', () => {
		const r = parseRecipeText(
			[
				'# Red lentil soup',
				'Serves 6',
				'',
				'## Ingredients',
				'- 500 g red lentils',
				'- 4 carrots',
				'- 1 l vegetable stock',
				'',
				'## Method',
				'1. Fry the carrots for 5 minutes.',
				'2. Add 2 cups of water.'
			].join('\n')
		);
		expect(r.serves).toBe(6);
		expect(r.ingredients.map((i) => i.name)).toEqual(['red lentils', 'carrots', 'vegetable stock']);
	});

	it('reads a plain pasted list, and says 4 when the text does not', () => {
		const r = parseRecipeText('2 lemons\n8 chicken thighs\n500 g greek yogurt\nGarlic');
		expect(r.serves).toBe(4);
		expect(r.ingredients).toEqual([
			{ name: 'lemons', amount: 2, unit: '' },
			{ name: 'chicken thighs', amount: 8, unit: '' },
			{ name: 'greek yogurt', amount: 500, unit: 'g' }
		]);
	});
});

describe('sections', () => {
	it('are guessed from the name of a thing', () => {
		const where = (n: string) => sectionFor(n);
		expect(where('Lemons')).toBe('Produce');
		expect(where('Frozen peas')).toBe('Frozen');
		expect(where('Oat milk')).toBe('Dairy and eggs');
		expect(where('Chicken thighs')).toBe('Meat and fish');
		expect(where('Sourdough loaf')).toBe('Bakery');
		expect(where('Red lentils')).toBe('Pantry');
		expect(where('Vegetable stock')).toBe('Pantry');
		expect(where('Sparkling water')).toBe('Drinks');
		expect(where('Dish soap')).toBe('Household');
		expect(where('Paper towels')).toBe('Household');
		expect(where('Something odd')).toBe('Other');
	});

	it('are all in every store once, and the two chains differ', () => {
		for (const s of BUILT_IN_STORES) {
			expect([...s.order].sort()).toEqual([...SECTIONS].sort());
		}
		expect(BUILT_IN_STORES[0].order[0]).toBe('Produce');
		expect(BUILT_IN_STORES[1].order[0]).toBe('Household');
		expect(fullOrder(['Frozen', 'Nonsense', 'Produce']).slice(0, 3)).toEqual([
			'Frozen',
			'Produce',
			'Bakery'
		]);
	});
});
