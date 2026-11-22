import { describe, expect, it } from 'vitest';
import {
	amountText,
	isStaple,
	nameKey,
	parseIngredient,
	parseRecipeText,
	scaleAmount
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

describe('the text of a recipe', () => {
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
