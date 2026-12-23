import { expect, test, type Page } from '@playwright/test';

// Every test starts in a fresh browser profile, so the app loads its sample data first.
// The page's clock starts at noon: the sample data leaves out what would be in the future
// (time tracked this morning, for one), so the tests must not depend on the hour they run at.
async function open(page: Page, path = '/') {
	const noon = new Date();
	noon.setHours(12, 0, 0, 0);
	await page.clock.install({ time: noon });
	await page.goto(path);
	await expect(page.getByRole('navigation', { name: 'Areas' })).toBeVisible({ timeout: 20_000 });
}

const bar = (page: Page) => page.locator('#bar-input');

test('the bar adds the example to-do, and it is still there after a reload', async ({ page }) => {
	await open(page);
	await bar(page).fill('/to-do buy milk #grocery');
	await expect(page.getByText('adding a to-do')).toBeVisible();
	await bar(page).press('Enter');

	const today = page.locator('#tasks');
	await expect(today.getByText('buy milk')).toBeVisible();
	await expect(today.getByText('#grocery')).toBeVisible();
	await expect(page.getByText('added to Tasks: buy milk #grocery')).toBeVisible();

	await page.reload();
	await expect(page.locator('#tasks').getByText('buy milk')).toBeVisible({ timeout: 20_000 });
});

test('a to-do with a repeat rule becomes a habit in the strip and in the tracker', async ({
	page
}) => {
	await open(page);
	await bar(page).fill('/to-do floss 2m every day');
	await expect(page.getByText('adding a habit')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.locator('#tasks').getByRole('button', { name: /floss/ })).toBeVisible();

	await page.getByRole('link', { name: /HABITS/ }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Habits' })).toBeVisible();
	await expect(page.getByRole('link', { name: /floss.*every day/ })).toBeVisible();
});

test('a mention is saved and searchable, has a page, and shares nothing', async ({ page }) => {
	await open(page);
	await bar(page).fill('/to-do ask @dana about the lease tomorrow');
	await bar(page).press('Enter');
	await expect(page.getByText('added to Tasks: ask about the lease @dana')).toBeVisible();

	// The bar finds the person, and Enter opens the person's page.
	await bar(page).fill('@da');
	await expect(page.getByText('finding a person')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Person dana, 1 mention' })).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Dana');
	await expect(page.getByText('person · 1 mention · nothing shared')).toBeVisible();
	await expect(page.getByText('Nothing is shared with Dana.')).toBeVisible();
	await expect(page.getByText('Dana cannot see them.')).toBeVisible();

	// The person is in the sidebar, and the Shared screen says everything is private.
	await expect(
		page.getByRole('navigation', { name: 'People' }).getByRole('link', { name: /Dana/ })
	).toBeVisible();
	await page
		.getByRole('navigation', { name: 'People' })
		.getByRole('link', { name: /Shared/ })
		.click();
	await expect(page.getByText('Nothing is shared.', { exact: true })).toBeVisible();
	await page.goBack();

	// From the person's page to the to-do: it shows the mention and the sharing label.
	await bar(page).fill('');
	await page.getByRole('link', { name: /ask about the lease/ }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
	await expect(page.locator('#d-title')).toHaveValue('ask about the lease');
	await expect(page.getByText('Private, only you')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Person dana' }).first()).toBeVisible();
});

test('a person can be renamed', async ({ page }) => {
	await open(page, '/people/sam');
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Sam');
	await page.getByLabel('NAME').fill('Samira');
	await page.getByLabel('NAME').press('Enter');
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Samira');
	await expect(page.getByText('Nothing is shared with Samira.')).toBeVisible();
});

test('ticking a habit fills today in the tracker and raises the streak', async ({ page }) => {
	await open(page, '/trackers/habits');
	const walk = page.getByRole('checkbox', { name: 'Done today: Walk 30 min' });
	await expect(walk).toHaveAttribute('aria-checked', 'false');
	await expect(page.getByText('7 days').first()).toBeVisible();
	await walk.click();
	await expect(walk).toHaveAttribute('aria-checked', 'true');
	await expect(
		page.getByRole('button', { name: /Walk 30 min, .*: done\. Press to change\./ }).last()
	).toBeVisible();
	await expect(page.getByText('8 days').first()).toBeVisible();
});

test('ticking a to-do marks it done and a deep link loads directly', async ({ page }) => {
	await open(page, '/tasks');
	const box = page.getByRole('checkbox', { name: 'Done: Book dentist appointment' });
	await box.click();
	await expect(box).toHaveAttribute('aria-checked', 'true');
	await expect(page.getByText(/2 done today/)).toBeVisible();
});

test('steps sit under a to-do, and the last tick ticks the to-do too', async ({ page }) => {
	await open(page, '/tasks');
	const today = page.locator('section', {
		has: page.getByRole('heading', { name: 'tasks / today' })
	});
	// The sample to-do with steps shows them, with a count.
	await expect(today.getByText('1 of 3')).toBeVisible({ timeout: 20_000 });
	await expect(today.getByRole('link', { name: 'Sketch the tables' })).toBeVisible();

	// Add a step in the panel of the selected to-do.
	await today.getByRole('link', { name: 'Book dentist appointment' }).click();
	await expect(page.locator('#d-title')).toHaveValue('Book dentist appointment');
	await page.getByLabel('Add a step').fill('Find the insurance card');
	await page.getByLabel('Add a step').press('Enter');
	await expect(today.getByRole('link', { name: 'Find the insurance card' })).toBeVisible();
	await expect(today.getByText('0 of 1')).toBeVisible();

	// Ticking its only step ticks the to-do.
	const parent = today.getByRole('checkbox', { name: 'Done: Book dentist appointment' });
	await today.getByRole('checkbox', { name: 'Done: Find the insurance card' }).click();
	await expect(parent).toHaveAttribute('aria-checked', 'true');

	// A step added from the bar opens the to-do again.
	await bar(page).fill('/to-do call the clinic > book dentist');
	await expect(page.getByText('as a step of')).toBeVisible();
	await bar(page).press('Enter');
	await expect(
		page.getByText('added as a step of Book dentist appointment: call the clinic')
	).toBeVisible();
	await expect(parent).toHaveAttribute('aria-checked', 'false');
	await expect(today.getByText('1 of 2')).toBeVisible();

	// The arrow hides the steps.
	await today.getByRole('button', { name: 'Hide the steps of Book dentist appointment' }).click();
	await expect(today.getByRole('link', { name: 'call the clinic' })).toBeHidden();
});

test('a project keeps to-dos in sections, and the bar adds to it', async ({ page }) => {
	await open(page, '/tasks/projects');
	await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible({
		timeout: 20_000
	});
	await expect(page.getByText('Decide 3/3 · Book 0/4 · Before leaving 0/3')).toBeVisible();
	await page.getByRole('link', { name: 'Lisbon trip, January', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Lisbon trip, January' })).toBeVisible();

	// A to-do typed in a section goes into that section.
	const book = page.locator('section', {
		has: page.getByRole('heading', { name: 'lisbon trip / book' })
	});
	await expect(book.getByRole('link', { name: 'Rent a car with roof straps' })).toBeVisible();
	await book.getByLabel('Add a to-do to Book').fill('Reserve a board bag');
	await book.getByLabel('Add a to-do to Book').press('Enter');
	await expect(book.getByRole('link', { name: 'Reserve a board bag' })).toBeVisible();
	await expect(book.getByText('0 of 5')).toBeVisible();

	// It is last in its section. Alt and the up arrow move it one place earlier, and it keeps the cursor.
	const rows = book.locator('[data-todo]');
	await expect(rows.last()).toContainText('Reserve a board bag');
	await book.getByRole('link', { name: 'Reserve a board bag' }).focus();
	await page.keyboard.press('Alt+ArrowUp');
	await expect(rows.last()).not.toContainText('Reserve a board bag');
	await expect(book.getByRole('link', { name: 'Reserve a board bag' })).toBeFocused();
	await page.keyboard.press('Alt+ArrowDown');
	await expect(rows.last()).toContainText('Reserve a board bag');

	// A project with sections still takes a to-do that is in none of them.
	const loose = page.locator('section', {
		has: page.getByRole('heading', { name: 'lisbon trip / no section' })
	});
	await loose.getByLabel('Add a to-do to Lisbon trip, January').fill('Tell the neighbours');
	await loose.getByLabel('Add a to-do to Lisbon trip, January').press('Enter');
	await expect(loose.getByRole('link', { name: 'Tell the neighbours' })).toBeVisible();

	// On a project's screen the bar adds to that project. "+name" picks another one.
	await bar(page).fill('/to-do buy a travel adapter');
	await expect(page.getByText('adding to lisbon trip, january')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByText('added to Lisbon trip, January: buy a travel adapter')).toBeVisible();
	await expect(page.getByRole('link', { name: 'buy a travel adapter' })).toBeVisible();
	await bar(page).fill('/to-do tidy the desk drawer +office');
	await bar(page).press('Enter');
	await expect(page.getByText('added to Move the home office: tidy the desk drawer')).toBeVisible();

	// A new project, with two sections.
	await page.goto('/tasks/projects/new');
	await page.getByLabel('Name of the project').fill('Garden beds for spring');
	await page.getByLabel('Add a section').fill('Plan');
	await page.getByLabel('Add a section').press('Enter');
	await page.getByLabel('Add a section').fill('Build');
	await page.getByRole('button', { name: /Make the project/ }).click();
	await expect(
		page.getByRole('heading', { level: 1, name: 'Garden beds for spring' })
	).toBeVisible();
	await expect(page.getByRole('heading', { name: 'garden beds for spring / build' })).toBeVisible();
});

test('a to-do with steps can become a project', async ({ page }) => {
	await open(page, '/tasks');
	await page
		.locator('section', { has: page.getByRole('heading', { name: 'tasks / today' }) })
		.getByRole('link', { name: 'Draft the task data model' })
		.click();
	await page.getByRole('button', { name: 'Make it a project' }).click();
	await expect(
		page.getByRole('heading', { level: 1, name: 'Draft the task data model' })
	).toBeVisible();
	// Its steps are the project's to-dos now, and a step with steps keeps them.
	const todos = page.locator('section', {
		has: page.getByRole('heading', { name: 'draft the task data model / to-dos' })
	});
	await expect(todos.getByRole('link', { name: 'Sketch the tables' })).toBeVisible();
	await expect(todos.getByRole('link', { name: 'Decide how nesting is stored' })).toBeVisible();
	await expect(todos.getByText('1 of 3')).toBeVisible();
});

test('a checklist is used, changed for this time, and the change can go back to it', async ({
	page
}) => {
	await open(page, '/tasks/checklists');
	await expect(page.getByRole('heading', { level: 1, name: 'Checklists' })).toBeVisible({
		timeout: 20_000
	});
	// The sample surf day is in use. It was packed half way, with one thing added and one left out.
	await page
		.locator('section', { has: page.getByRole('heading', { name: 'checklists / in use now' }) })
		.getByRole('link', { name: /Surf day/ })
		.click();
	await expect(page.getByRole('heading', { level: 1, name: 'Surf day' })).toBeVisible();
	await expect(page.getByText(/5 of 11 done/)).toBeVisible();

	await page.getByRole('checkbox', { name: 'Done: Dry clothes' }).click();
	await expect(page.getByText(/6 of 11 done/)).toBeVisible();
	await page.getByRole('button', { name: 'Leave out Sunscreen' }).click();
	await expect(page.getByText(/6 of 10 done/)).toBeVisible();

	// Each change asks what it means for the checklist.
	const changes = page.locator('section', {
		has: page.getByRole('heading', { name: 'this time / what you changed' })
	});
	await changes.getByRole('button', { name: 'Add to the checklist: Reef booties' }).click();
	await expect(changes.getByText('On the checklist from now on.')).toBeVisible();
	await changes.getByRole('button', { name: 'Only this time: Sunscreen' }).click();
	await expect(changes.getByText('Only this time. The checklist stays as it was.')).toBeVisible();

	await page.getByLabel('Add a thing for this time').fill('Thermos');
	await page.getByLabel('Add a thing for this time').press('Enter');
	await expect(page.getByText(/6 of 11 done/)).toBeVisible();

	// The checklist has the booties now, and not the thermos. A new use starts from there.
	await page.getByRole('link', { name: 'Open the checklist itself' }).click();
	await expect(page.getByLabel('Name of the checklist')).toHaveValue('Surf day');
	await expect(page.getByText('12 things', { exact: true })).toBeVisible();
	// Using it asks for a name and a day, and what to take. One thing is not needed this time.
	const one = page.locator('.col.one');
	await one.getByRole('link', { name: 'Use it', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'checklist / use it' })).toBeVisible();
	await page.getByLabel('A name for this time').fill('Surf at Ericeira');
	await page.getByRole('checkbox', { name: 'Take this time: Wetsuit' }).click();
	await expect(page.getByText('11 of 12 things')).toBeVisible();
	await page.getByRole('button', { name: 'Use it', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Surf at Ericeira' })).toBeVisible();
	await expect(page.getByText(/0 of 11 done/)).toBeVisible();
	// The thing that was unticked is there, left out, and can be put back.
	await page.getByRole('button', { name: 'Put back Wetsuit' }).click();
	await expect(page.getByText(/0 of 12 done/)).toBeVisible();

	// A use is a to-do of its day, with the things as its steps.
	await page.goto('/tasks');
	const today = page.locator('section', {
		has: page.getByRole('heading', { name: 'tasks / today' })
	});
	await expect(today.getByRole('link', { name: 'Surf at Ericeira', exact: true })).toBeVisible({
		timeout: 20_000
	});
	await expect(today.getByText('0 of 12')).toBeVisible();

	// The bar uses a checklist by name, on the day that is typed.
	await bar(page).fill('/checklist leaving the house fri');
	await expect(page.getByText('uses the checklist')).toBeVisible();
	await bar(page).press('Enter');
	await expect(
		page.getByRole('heading', { level: 1, name: 'Leaving the house for a week' })
	).toBeVisible();
	await expect(page.getByText(/0 of 9 done/)).toBeVisible();

	// "name: what this time is for" names the to-do, and "new" always makes a checklist.
	await page.goto('/tasks/checklists');
	await bar(page).fill('/checklist weekend packing: Porto with Sam sat');
	await expect(page.getByText('uses the checklist')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByRole('heading', { level: 1, name: 'Porto with Sam' })).toBeVisible();
	await page.goto('/tasks/checklists');
	await bar(page).fill('/checklist new surf');
	await expect(page.getByText('makes a new checklist:')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByLabel('Name of the checklist')).toHaveValue('surf');
});

test('the library of checklists is searched, pinned, tagged and copied', async ({ page }) => {
	await open(page, '/tasks/checklists');
	const all = page.locator('section', {
		has: page.getByRole('heading', { name: 'checklists / all' })
	});
	const rows = all.locator('.list');
	await expect(rows.first()).toContainText('Surf day', { timeout: 20_000 });
	await expect(all.getByText('1 pinned')).toBeVisible();
	const count = await rows.count();

	// A thing on a list finds the list. So does a tag.
	await page.getByLabel('Find a checklist').fill('passport');
	await expect(rows).toHaveCount(1);
	await expect(rows.first()).toContainText('Long trip packing');
	await page.getByLabel('Find a checklist').fill('');
	await all.getByRole('button', { name: '#travel' }).click();
	await expect(rows).toHaveCount(2);
	await expect(all.getByText(`2 of ${count}`)).toBeVisible();
	await all.getByRole('button', { name: '#travel' }).click();
	await expect(rows).toHaveCount(count);

	// A pinned checklist goes above the ones that are used more, and stays there after a reload.
	await all.getByRole('button', { name: 'Pin Long trip packing to the top' }).click();
	await expect(rows.nth(1)).toContainText('Long trip packing');
	await expect(all.getByText('2 pinned')).toBeVisible();
	await page.reload();
	await expect(rows.nth(1)).toContainText('Long trip packing', { timeout: 20_000 });
	await all.getByRole('button', { name: 'Take the pin off Surf day' }).click();
	await expect(rows.first()).toContainText('Long trip packing');

	// A copy gets the name that is typed, and the same things. Its tags can be changed.
	await rows
		.first()
		.getByRole('link', { name: /^Long trip packing/ })
		.click();
	const one = page.locator('.col.one');
	await one.getByRole('button', { name: 'Copy it' }).click();
	await page.getByLabel('Name of the copy').fill('Ski trip packing');
	await one.getByRole('button', { name: 'Make the copy' }).click();
	await expect(page.getByLabel('Name of the checklist')).toHaveValue('Ski trip packing');
	await page.getByRole('textbox', { name: 'TAGS' }).fill('#travel #snow');
	await page.getByRole('textbox', { name: 'TAGS' }).press('Enter');
	await expect(all.getByRole('button', { name: '#snow' })).toBeVisible();
	await page.getByLabel('Find a checklist').fill('#snow');
	await expect(rows).toHaveCount(1);
	await expect(rows.first()).toContainText('Ski trip packing');

	// A checklist that is not there says so, and does not show another one in its place.
	await page.goto('/tasks/checklists?list=nothing-here');
	await expect(page.getByText('That checklist is gone')).toBeVisible({ timeout: 20_000 });
});

test('the grocery list follows the store, has a basket, and takes a recipe', async ({ page }) => {
	await open(page, '/tasks/grocery');
	await expect(page.getByRole('heading', { level: 1, name: 'Grocery' })).toBeVisible({
		timeout: 20_000
	});
	const list = page.locator('section', {
		has: page.getByRole('heading', { name: /^grocery \/ in / })
	});
	const first = list.locator('.section h3').first();

	// Whole Foods starts with produce. Costco starts with the dry aisles.
	await expect(first).toHaveText('Produce');
	await page.getByRole('button', { name: 'Costco' }).click();
	await expect(page.getByRole('heading', { name: 'grocery / in costco order' })).toBeVisible();
	await expect(first).toHaveText('Household');

	// A section moves, the list follows, and the usual order comes back.
	await page.getByRole('button', { name: 'Move Pantry earlier' }).click();
	await expect(first).toHaveText('Pantry');
	await page.getByRole('button', { name: 'Back to the usual order' }).click();
	await expect(first).toHaveText('Household');

	// The bar adds to a thing that is already on the list.
	await bar(page).fill('/grocery oat milk x2');
	await expect(page.getByText('adding to grocery')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByText('added to Grocery: oat milk 2, in Dairy and eggs')).toBeVisible();
	await expect(list.locator('.row', { hasText: 'Oat milk' }).locator('.qty')).toHaveText('4');

	// One or many is the same thing: "apples" adds to "apple".
	await page.getByLabel('Add to the grocery list').fill('apple x2');
	await page.getByLabel('Add to the grocery list').press('Enter');
	await page.getByLabel('Add to the grocery list').fill('apples x3');
	await page.getByLabel('Add to the grocery list').press('Enter');
	await expect(list.locator('.row', { hasText: 'Apple' })).toHaveCount(1);
	await expect(list.locator('.row', { hasText: 'Apple' }).locator('.qty')).toHaveText('5');

	// A thing can get another name and amount. An amount that cannot be read is said so.
	await list.getByRole('button', { name: 'Change Apple' }).click();
	await page.getByLabel('Amount of Apple').fill('lots');
	await list.getByRole('button', { name: 'Save' }).click();
	await expect(list.getByText('Write the amount as a number')).toBeVisible();
	await page.getByLabel('Amount of Apple').fill('1 bag');
	await list.getByLabel('Name', { exact: true }).fill('Green apples');
	await list.getByRole('button', { name: 'Save' }).click();
	await expect(list.locator('.row', { hasText: 'Green apples' }).locator('.qty')).toHaveText(
		'1 bag'
	);
	await list.getByRole('button', { name: 'Change Green apples' }).click();
	await list.getByRole('button', { name: 'Take it off the list' }).click();
	await expect(list.locator('.row', { hasText: 'Green apples' })).toHaveCount(0);

	// A store of your own can get another name, and be taken away.
	await page.getByLabel('Name of a new store').fill('Corner shop');
	await page.getByLabel('Name of a new store').press('Enter');
	await expect(page.getByRole('button', { name: 'Corner shop' })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await page.getByLabel('Name of this store').fill('Market hall');
	await page.getByLabel('Name of this store').press('Enter');
	await expect(page.getByRole('button', { name: 'Market hall' })).toBeVisible();
	page.once('dialog', (d) => d.accept());
	await page.getByRole('button', { name: 'Take this store away' }).click();
	await expect(page.getByRole('button', { name: 'Market hall' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Costco' }).click();

	// A tick puts a thing in the basket, and the basket can be cleared.
	await list.getByRole('checkbox', { name: 'Got: Oat milk' }).click();
	await expect(list.getByText('in the basket · 3')).toBeVisible();
	await list.getByRole('button', { name: 'Clear the basket' }).click();
	await expect(page.getByText(/0 in the basket/)).toBeVisible();

	// A recipe, for six instead of four. Things most kitchens have start unticked.
	await page.getByRole('link', { name: 'From a recipe' }).click();
	await page
		.getByLabel('The recipe', { exact: true })
		.selectOption({ label: 'Sheet-pan gnocchi with sausage' });
	await expect(page.getByText('written for 4')).toBeVisible();
	await page.getByRole('button', { name: 'One more' }).click();
	await page.getByRole('button', { name: 'One more' }).click();
	await expect(page.getByText('The amounts are changed from 4 to 6.')).toBeVisible();
	await expect(page.locator('.thing', { hasText: 'potato gnocchi' }).locator('.amount')).toHaveText(
		'750 g'
	);
	await page.getByRole('button', { name: /Add 7 to the grocery list/ }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Grocery' })).toBeVisible();
	await expect(page.getByText(/from 3 recipes/)).toBeVisible();
	await expect(list.locator('.row', { hasText: 'Potato gnocchi' })).toBeVisible();

	// Taking the recipe off takes away what only it needed.
	await page
		.getByRole('button', { name: 'Take Sheet-pan gnocchi with sausage off the list' })
		.click();
	await expect(list.locator('.row', { hasText: 'Potato gnocchi' })).toBeHidden();
	await expect(page.getByText(/from 2 recipes/)).toBeVisible();
});

test('a clip to buy keeps its price and link, and is ticked when bought', async ({ page }) => {
	await open(page, '/tasks/buy');
	await expect(page.getByRole('heading', { level: 1, name: 'To buy' })).toBeVisible({
		timeout: 20_000
	});
	const decided = page.locator('section', {
		has: page.getByRole('heading', { name: 'to buy / decided' })
	});
	const thinking = page.locator('section', {
		has: page.getByRole('heading', { name: 'to buy / thinking it over' })
	});
	await expect(decided.getByText('2 · $233')).toBeVisible();

	// The bar clips a thing with its price, its link and a day.
	await bar(page).fill('/buy tent pegs $12 https://example.com/shop/pegs by fri #camping');
	await expect(page.getByText('clipping to buy')).toBeVisible();
	await expect(page.getByText('with its link')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByText('clipped to To buy: tent pegs $12')).toBeVisible();
	await thinking.getByRole('link', { name: 'tent pegs' }).click();
	await expect(page.locator('#b-title')).toHaveValue('tent pegs');
	await expect(page.locator('#b-shop')).toHaveValue('example.com');
	await expect(page.getByRole('link', { name: 'Open the page' })).toHaveAttribute(
		'href',
		'https://example.com/shop/pegs'
	);

	// Decide, then buy.
	await page.getByRole('button', { name: 'I have decided' }).click();
	await expect(decided.getByRole('link', { name: 'tent pegs' })).toBeVisible();
	await expect(decided.getByText('3 · $245')).toBeVisible();
	await decided.getByRole('checkbox', { name: 'Bought: tent pegs' }).click();
	await expect(decided.getByRole('link', { name: 'tent pegs' })).toBeHidden();
	await page.getByRole('button', { name: 'Show them' }).click();
	await expect(
		page
			.locator('section', { has: page.getByRole('heading', { name: 'to buy / bought' }) })
			.getByRole('link', { name: 'tent pegs' })
	).toBeVisible();

	// The quiet screen makes a clip with no link.
	await page.goto('/tasks/buy/new');
	await page.getByLabel('What is it?').fill('Bike lights');
	await page.getByLabel('PRICE').fill('€35');
	await page.getByRole('button', { name: /Clip it/ }).click();
	await expect(page.locator('#b-title')).toHaveValue('Bike lights');
	await expect(page.locator('#b-price')).toHaveValue('€35');

	// A price that cannot be read is said so, and the old one stays. Who it is for can be set.
	await page.locator('#b-price').fill('about forty');
	await page.locator('#b-price').press('Enter');
	await expect(page.getByText('Not a price.')).toBeVisible();
	await page.reload();
	await expect(page.locator('#b-price')).toHaveValue('€35', { timeout: 20_000 });
	await page.locator('#b-for').fill('@sam');
	await page.locator('#b-for').press('Enter');
	await expect(page.getByText('a mention. They cannot see this.')).toBeVisible();

	// The bar reads a date after "by", and search finds a clip by its shop.
	await bar(page).fill('/buy ski gloves $40 https://snowshop.example/gloves by 11 dec #gift');
	await bar(page).press('Enter');
	await expect(page.getByRole('link', { name: 'ski gloves' })).toBeVisible();
	await bar(page).fill('snowshop');
	await expect(page.getByRole('link', { name: /ski gloves/ }).first()).toBeVisible();
	await page.goto('/tags/gift');
	await expect(page.getByRole('link', { name: 'ski gloves' })).toBeVisible({ timeout: 20_000 });
});

test('the timer tracks time on a to-do, stays on every screen, and survives a reload', async ({
	page
}) => {
	await open(page, '/tasks');
	const today = page.locator('section', {
		has: page.getByRole('heading', { name: 'tasks / today' })
	});
	const strip = page.getByRole('region', { name: 'Timer' });
	await expect(strip).toBeHidden();

	// The sample data has time on this to-do already: 50 minutes of a 90 minute estimate.
	const row = today.locator('.row', { hasText: 'Draft the task data model' }).first();
	await expect(row.getByText('50m / 1h30m')).toBeVisible({ timeout: 20_000 });

	// Start from the row. The strip shows the block counting down.
	await today.getByRole('button', { name: 'Start timing Review sync engine pull request' }).click();
	await expect(strip).toBeVisible();
	await expect(strip.getByText('focus · block 1 of 4')).toBeVisible();
	await expect(strip.getByRole('timer')).toHaveText(/^2[45]:\d\d$/);

	// The strip is there on another screen, and after a reload.
	await page.goto('/notes');
	await expect(strip.getByRole('link', { name: 'Review sync engine pull request' })).toBeVisible({
		timeout: 20_000
	});
	await page.reload();
	await expect(strip.getByText('focus · block 1 of 4')).toBeVisible({ timeout: 20_000 });

	// Pause keeps its place. The Time screen has the same timer, with the day's log.
	await strip.getByRole('button', { name: 'Pause' }).click();
	await expect(strip.getByText('paused · focus · block 1 of 4')).toBeVisible();
	await page.goto('/trackers/time');
	await expect(page.getByRole('heading', { level: 1, name: 'Time' })).toBeVisible({
		timeout: 20_000
	});
	await expect(
		page.getByRole('heading', { name: 'Review sync engine pull request' })
	).toBeVisible();
	await expect(
		page
			.locator('section', { has: page.getByRole('heading', { name: 'time / today' }) })
			.getByText('Break', { exact: true })
	).toBeVisible();

	// Go to the break, then stop. Starting another to-do from the bar works too.
	await page.getByRole('button', { name: 'Go to the break' }).click();
	await expect(strip.getByText('break', { exact: true })).toBeVisible();
	await strip.getByRole('button', { name: 'Stop' }).click();
	await expect(strip).toBeHidden();
	await bar(page).fill('/start book dentist');
	await expect(page.getByText('starts the timer on')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByText('the timer is running on: Book dentist appointment')).toBeVisible();

	// Ticking the to-do that is being timed stops the timer.
	await page.getByRole('button', { name: 'Stop and mark done' }).click();
	await expect(strip).toBeHidden();
});

test('a block ends by itself, and tracked time can be found, discarded and taken away', async ({
	page
}) => {
	await open(page, '/trackers/time');
	const strip = page.getByRole('region', { name: 'Timer' });
	const now = page.locator('section', { has: page.getByRole('heading', { name: 'time / now' }) });
	const log = page.locator('section', {
		has: page.getByRole('heading', { name: 'time / today' })
	});
	await expect(page.getByText('1 block done')).toBeVisible({ timeout: 20_000 });

	// Any open to-do can be found by its name, also one with no day this week.
	await page.getByLabel('Find the to-do to time').fill('passport');
	await expect(now.getByRole('button', { name: /Renew passport photos/ })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await now.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(strip.getByText('focus · block 1 of 4')).toBeVisible();
	await expect(page).toHaveTitle(/^2[45]:\d\d · /);

	// Twenty-five minutes on, the block is over: it counts as a block, and the break has begun.
	await page.clock.fastForward('25:02');
	await expect(strip.getByText('break', { exact: true })).toBeVisible();
	await expect(page.getByText('2 blocks done')).toBeVisible();
	await expect(log.getByText('Renew passport photos')).toBeVisible();
	await strip.getByRole('button', { name: 'Skip the break' }).click();
	await expect(strip.getByText('focus · block 2 of 4')).toBeVisible();

	// The second block was started by mistake: it is thrown away, and the first one stays.
	page.once('dialog', (d) => d.accept());
	await now.getByRole('button', { name: 'Stop and discard' }).click();
	await expect(strip).toBeHidden();
	await expect(page).not.toHaveTitle(/^\d+:\d\d · /);
	await expect(log.locator('.log', { hasText: 'Renew passport photos' })).toHaveCount(1);

	// Time that was tracked can be taken away afterwards.
	const landlord = log.locator('.log', { hasText: 'Reply to landlord' });
	await expect(landlord).toHaveCount(1);
	page.once('dialog', (d) => d.accept());
	await landlord.getByRole('button', { name: /^Take away Reply to landlord/ }).click();
	await expect(landlord).toHaveCount(0);

	// The kind of timer chosen here is the one a row starts next time.
	await now.getByRole('button', { name: 'Stopwatch' }).click();
	await now.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(strip.getByText('stopwatch')).toBeVisible();
	await strip.getByRole('button', { name: 'Stop' }).click();
	await page.goto('/tasks');
	await page
		.getByRole('button', { name: 'Start timing Review sync engine pull request' })
		.first()
		.click();
	await expect(strip.getByText('stopwatch')).toBeVisible();
	// The same button pauses it and goes on with it.
	await page
		.getByRole('button', { name: 'Pause the timer on Review sync engine pull request' })
		.first()
		.click();
	await expect(strip.getByText('paused · stopwatch')).toBeVisible();
	await page
		.getByRole('button', { name: 'Go on timing Review sync engine pull request' })
		.first()
		.click();
	await expect(strip.getByText('paused · stopwatch')).toBeHidden();
});

test('the new to-do screen adds a to-do', async ({ page }) => {
	await open(page, '/tasks/new');
	await page.getByLabel('What needs doing?').fill('Water the fern');
	await page.getByLabel('ESTIMATE').selectOption('10');
	await page.getByRole('button', { name: /Add to-do/ }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
	await expect(page.locator('#d-title')).toHaveValue('Water the fern');
});

test('a capture goes to the inbox and is sorted into a to-do', async ({ page }) => {
	await open(page);
	await bar(page).fill('Ask Dana about the lease');
	await bar(page).press('Shift+Enter');
	await expect(page.getByText('saved to the inbox: Ask Dana about the lease')).toBeVisible();

	await page
		.getByRole('navigation', { name: 'Areas' })
		.getByRole('link', { name: /Inbox/ })
		.click();
	const choices = page.getByRole('group', { name: 'What is "Ask Dana about the lease"?' });
	await expect(choices.getByRole('button', { name: /To-do.*suggested/ })).toBeVisible();
	await choices.getByRole('button', { name: /To-do/ }).click();
	await expect(
		page.getByText('"Ask Dana about the lease" is now a to-do for today.')
	).toBeVisible();

	await page
		.getByRole('navigation', { name: 'Areas' })
		.getByRole('link', { name: /Tasks/ })
		.click();
	await expect(page.getByRole('link', { name: 'Ask Dana about the lease' })).toBeVisible();
});

test('a journal entry is saved as you type and marks the day', async ({ page }) => {
	await open(page, '/journal');
	const text = page.getByLabel(/How was today\?/);
	await text.fill('A good day. The tracker works.');
	await text.blur();
	await expect(page.getByText('6 words')).toBeVisible();

	await page.reload();
	await expect(page.getByLabel(/How was today\?/)).toHaveValue('A good day. The tracker works.', {
		timeout: 20_000
	});
	await expect(page.getByRole('link', { name: /has an entry/ }).last()).toBeVisible();
	await expect(page.getByText('6 of the last 7 days have an entry')).toBeVisible();

	// An entry can be deleted. The day is then no longer marked.
	page.once('dialog', (d) => d.accept());
	await page.getByRole('button', { name: 'Delete this entry' }).click();
	await expect(page.getByLabel(/How was today\?/)).toHaveValue('');
	await expect(page.getByText('5 of the last 7 days have an entry')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Delete this entry' })).toBeHidden();
});

test('a note is written, holds a to-do, links to another item, and keeps its text', async ({
	page
}) => {
	await open(page, '/notes/new');
	await page.getByLabel('Title').fill('Trip plan');
	await page.getByRole('textbox', { name: 'Note text' }).click();
	await page.keyboard.type('Leave on Friday. Pack the tent.');
	await page.getByRole('button', { name: 'Create note' }).click();

	await expect(page.getByRole('heading', { level: 1, name: 'Notes' })).toBeVisible();
	await expect(page.locator('#note-title')).toHaveValue('Trip plan');
	const editor = page.getByRole('textbox', { name: 'Note text' });
	await expect(editor).toContainText('Leave on Friday. Pack the tent.');

	// A to-do in the note is a real to-do.
	await page.getByLabel('Add a to-do to this note').fill('Book the train');
	await page.getByLabel('Add a to-do to this note').press('Enter');
	await expect(page.getByRole('checkbox', { name: 'Done: Book the train' })).toBeVisible();

	// Link the note to another item.
	await page.getByLabel('Find an item to link').fill('weekend trip');
	await page.getByRole('button', { name: /Call Sam about the weekend trip/ }).click();
	await expect(page.getByText('LINKS TO')).toBeVisible();

	// More text, then a reload: the text is still there.
	await editor.click();
	await page.keyboard.press('End');
	await page.keyboard.type(' Bring a map.');
	await expect(page.getByText(/9 words/)).toBeVisible();
	await page.waitForTimeout(900);
	await page.reload();
	await expect(page.getByRole('textbox', { name: 'Note text' })).toContainText('Bring a map.', {
		timeout: 20_000
	});

	await page
		.getByRole('navigation', { name: 'Areas' })
		.getByRole('link', { name: /Tasks/ })
		.click();
	await expect(page.getByRole('link', { name: 'Book the train' })).toBeVisible();
});

test('saved items are filtered by type and change status', async ({ page }) => {
	await open(page, '/media');
	await page
		.getByRole('group', { name: 'Type' })
		.getByRole('link', { name: /Videos/ })
		.click();
	await expect(page.locator('.card')).toHaveCount(1);
	await expect(page.locator('#s-title')).toHaveValue('Talk: local-first software');
	await page
		.getByRole('group', { name: 'Status' })
		.getByRole('button', { name: 'Finished' })
		.click();
	await expect(page.locator('.card .status')).toHaveText('finished');
});

test('a tag shows its items by area and can be renamed', async ({ page }) => {
	await open(page, '/tags/sync');
	await expect(page.getByRole('heading', { level: 2, name: 'tag / #sync' })).toBeVisible();
	await expect(page.getByText(/NOTES · 2/)).toBeVisible();
	await page.getByRole('button', { name: 'Rename' }).click();
	await page.getByLabel('New name for #sync').fill('syncing');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page).toHaveURL(/\/tags\/syncing$/);
	await expect(page.getByRole('heading', { level: 2, name: 'tag / #syncing' })).toBeVisible();

	// The sidebar leads to every tag. A tag can be deleted: it comes off its items.
	await page.getByRole('link', { name: /^all \d+ tags$/ }).click();
	await expect(page).toHaveURL(/\/tags$/);
	const all = page.locator('section', { has: page.getByRole('heading', { name: /^tags \/ / }) });
	await expect(all.getByRole('link', { name: /#syncing/ })).toBeVisible();
	await all.getByRole('link', { name: /#syncing/ }).click();
	page.once('dialog', (d) => d.accept());
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page).toHaveURL(/\/tags$/);
	await expect(all.getByRole('link', { name: /#syncing/ })).toHaveCount(0);
});

test('an event is changed and deleted, and search shows every hit', async ({ page }) => {
	await open(page, '/calendar');
	await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible({
		timeout: 20_000
	});

	// A block of the week opens the event beside it.
	await page.getByRole('link', { name: 'Design review' }).click();
	await expect(page.getByRole('heading', { name: 'event / selected' })).toBeVisible();
	await page.getByLabel('Name of the event').fill('Design review, round two');
	await page.getByLabel('Name of the event').press('Enter');
	await expect(page.getByRole('link', { name: 'Design review, round two' })).toBeVisible();
	await page.getByLabel('LENGTH').fill('90');
	await page.getByLabel('LENGTH').press('Tab');
	await expect(page.getByText('min · 1h30m')).toBeVisible();

	// With no time it is an event of the whole day, in the row above the hours.
	await page.getByRole('button', { name: 'Make it all day' }).click();
	await expect(page.locator('.allday').getByRole('link', { name: /Design review/ })).toBeVisible();
	await page.reload();
	await expect(page.getByLabel('Name of the event')).toHaveValue('Design review, round two', {
		timeout: 20_000
	});
	page.once('dialog', (d) => d.accept());
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('link', { name: /Design review/ })).toHaveCount(0);
	await expect(page.getByRole('heading', { name: 'event / selected' })).toBeHidden();

	// The bar shows four hits. Enter shows them all, by area.
	await bar(page).fill('sync');
	await expect(page.getByText(/^4\s+of \d+ found$/)).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByRole('heading', { level: 1, name: 'Search' })).toBeVisible();
	await expect(page.getByText(/^\d+ found for "sync"$/)).toBeVisible();
	await expect(page.getByRole('heading', { name: 'search / notes' })).toBeVisible();
	await expect(page.locator('.hit').nth(4)).toBeVisible();

	// A hit for an event opens the calendar on its week, with the event beside it.
	await bar(page).fill('standup');
	await bar(page).press('Enter');
	await page.locator('.hit', { hasText: 'Standup' }).first().click();
	await expect(page.getByLabel('Name of the event')).toHaveValue('Standup');
});

test('a habit gets another name, and the text of a capture can be put right', async ({ page }) => {
	await open(page, '/trackers/habits');
	await expect(page.getByLabel('Name of the habit')).toBeVisible({ timeout: 20_000 });
	const was = await page.getByLabel('Name of the habit').inputValue();
	await page.getByLabel('Name of the habit').fill('Walk in the park');
	await page.getByLabel('Name of the habit').press('Enter');
	await expect(page.getByRole('checkbox', { name: /Walk in the park/ }).first()).toBeVisible();
	expect(was).not.toBe('Walk in the park');

	await bar(page).fill('cal mom about sunday');
	await bar(page).press('Shift+Enter');
	await page.goto('/inbox');
	const text = page.getByLabel('The text of this capture').first();
	await expect(text).toHaveValue('cal mom about sunday', { timeout: 20_000 });
	await text.fill('call mom about sunday');
	await text.press('Enter');
	await page.reload();
	await expect(page.getByLabel('The text of this capture').first()).toHaveValue(
		'call mom about sunday',
		{ timeout: 20_000 }
	);
});

test('the calendar has a plan and an activity mode', async ({ page }) => {
	await open(page, '/calendar');
	await expect(page.getByText('SHOWING')).toBeVisible();
	await expect(page.getByText('Lunch with Priya').first()).toBeVisible();
	await expect(page.getByRole('link', { name: 'Draft the task data model' })).toBeVisible();

	await page
		.getByRole('navigation', { name: 'Calendar mode' })
		.getByRole('link', { name: /Activity/ })
		.click();
	await expect(page.getByRole('heading', { level: 2, name: 'calendar / activity' })).toBeVisible();
	const marks = page.locator('.mark');
	const all = await marks.count();
	expect(all).toBeGreaterThan(10);
	await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'to-dos' }).click();
	expect(await marks.count()).toBeLessThan(all);
});

test('the export gives a zip of Markdown files and a database file', async ({ page }) => {
	await open(page, '/export');
	const [zip] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Download the Markdown files' }).click()
	]);
	expect(zip.suggestedFilename()).toMatch(/^dua-cerbo-\d{4}-\d{2}-\d{2}\.zip$/);
	await expect(page.getByText(/Markdown files were put in/)).toBeVisible();

	const [file] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Download the database file' }).click()
	]);
	expect(file.suggestedFilename()).toMatch(/\.sqlite$/);
});

test('screens for the eye', async ({ page }, info) => {
	// It opens every screen in turn. That takes about 20 seconds alone and longer beside the
	// other tests, so it gets more time than they do.
	test.setTimeout(120_000);
	await open(page);
	await page.screenshot({ path: info.outputPath('today.png'), fullPage: true });
	await page.goto('/tasks');
	await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('tasks.png'), fullPage: true });
	await page.goto('/trackers/habits');
	await expect(page.getByRole('heading', { level: 1, name: 'Habits' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('habits.png'), fullPage: true });
	await page.goto('/tasks/new');
	await expect(page.getByLabel('What needs doing?')).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('new.png'), fullPage: true });
	await page.goto('/tasks/projects');
	await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('projects.png'), fullPage: true });
	await page.getByRole('link', { name: 'Lisbon trip, January', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'project / about' })).toBeVisible();
	await page.screenshot({ path: info.outputPath('project.png'), fullPage: true });
	await page.goto('/tasks/projects/new');
	await expect(page.getByLabel('Name of the project')).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('project-new.png'), fullPage: true });
	await page.goto('/tasks/checklists');
	await expect(page.getByLabel('Name of the checklist')).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('checklists.png'), fullPage: true });
	await page
		.locator('section', { has: page.getByRole('heading', { name: 'checklists / in use now' }) })
		.getByRole('link', { name: /Surf day/ })
		.click();
	await expect(page.getByRole('heading', { name: 'this time / about' })).toBeVisible();
	await page.screenshot({ path: info.outputPath('checklist-use.png'), fullPage: true });
	await page.goto('/tasks/grocery');
	await expect(page.getByRole('heading', { level: 1, name: 'Grocery' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('grocery.png'), fullPage: true });
	await page.goto('/tasks/buy');
	await expect(page.getByRole('heading', { level: 1, name: 'To buy' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('buy.png'), fullPage: true });
	await page.goto('/tasks/buy/new');
	await expect(page.getByLabel('What is it?')).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('buy-new.png'), fullPage: true });
	await page.goto('/trackers/time');
	await expect(page.getByRole('heading', { level: 1, name: 'Time' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('time.png'), fullPage: true });
	await page.goto('/tasks/grocery/recipe');
	await expect(page.getByLabel('The recipe', { exact: true })).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('grocery-recipe.png'), fullPage: true });
	await page.goto('/people/sam');
	await expect(page.getByText('Nothing is shared with Sam.')).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('person.png'), fullPage: true });
	await page.goto('/shared');
	await expect(page.getByText('Nothing is shared.', { exact: true })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('shared.png'), fullPage: true });
	await page.goto('/inbox');
	await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('inbox.png'), fullPage: true });
	await page.goto('/journal');
	await expect(page.getByRole('heading', { level: 1, name: 'Journal' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('journal.png'), fullPage: true });
	await page.goto('/journal/new');
	await expect(page.getByLabel(/How was today/)).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('journal-new.png'), fullPage: true });
	await page.goto('/notes');
	await expect(page.getByRole('textbox', { name: 'Note text' })).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('notes.png'), fullPage: true });
	await page.goto('/notes/new');
	await expect(page.getByRole('textbox', { name: 'Note text' })).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('notes-new.png'), fullPage: true });
	await page.goto('/media');
	await expect(page.locator('#s-title')).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('media.png'), fullPage: true });
	await page.goto('/tags');
	await expect(page.getByRole('heading', { level: 1, name: 'Tags' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('tags.png'), fullPage: true });
	await page.goto('/calendar');
	await expect(page.getByText('SHOWING')).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('calendar.png'), fullPage: true });
	await page.goto('/calendar/activity');
	await expect(page.locator('.mark').first()).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('activity.png'), fullPage: true });
	await page.goto('/spaces');
	await expect(page.getByRole('heading', { level: 1, name: 'Spaces' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('spaces.png'), fullPage: true });
	await page.goto('/export');
	await expect(page.getByRole('button', { name: 'Download the Markdown files' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('export.png'), fullPage: true });
	await page.setViewportSize({ width: 375, height: 812 });
	await page.goto('/');
	await expect(page.getByRole('navigation', { name: 'Areas' })).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('today-phone.png'), fullPage: true });
	await page.goto('/trackers/habits');
	await expect(page.getByRole('heading', { level: 1, name: 'Habits' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('habits-phone.png'), fullPage: true });
	await page.goto('/tasks/grocery');
	await expect(page.getByRole('heading', { level: 1, name: 'Grocery' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('grocery-phone.png'), fullPage: true });
	expect(true).toBe(true);
});

test('a new space starts empty, keeps what is added to it, and leaves the first one as it was', async ({
	page
}) => {
	await open(page);
	const today = page.locator('#tasks');
	const space = (name: string) =>
		page.getByRole('button', { name: `Space: ${name}. Open another space` });
	await bar(page).fill('/to-do water the ferns');
	await bar(page).press('Enter');
	await expect(today.getByText('water the ferns')).toBeVisible();

	// The sidebar names the space that is open, and leads to a new one.
	await space('Personal').click();
	await page.getByRole('link', { name: 'New space' }).click();
	await expect(page.getByText('1 space · Personal is open')).toBeVisible();
	await page.getByLabel('Name', { exact: true }).fill('Work');
	await page.getByRole('button', { name: 'Add and open' }).click();

	// Work is open, on Today, and nothing of Personal is in it.
	await expect(space('Work')).toBeVisible();
	await expect(page.getByText('Nothing is planned for today.')).toBeVisible();
	await expect(today.getByText('water the ferns')).toHaveCount(0);
	await bar(page).fill('/to-do send the invoice @dana');
	await bar(page).press('Enter');
	await expect(today.getByText('send the invoice')).toBeVisible();

	// The space that was open is still open after a reload.
	await page.reload();
	await expect(space('Work')).toBeVisible({ timeout: 20_000 });
	await expect(page.locator('#tasks').getByText('send the invoice')).toBeVisible();

	// What is shared is listed for each space.
	await page.goto('/shared');
	await expect(page.getByText('Nothing is shared in Work.')).toBeVisible({ timeout: 20_000 });
	await expect(page.getByRole('link', { name: 'Person dana, 1 mention' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Open Personal' })).toBeVisible();

	// Back in Personal, everything is as it was, and Work's to-do is not there.
	await space('Work').click();
	await page.getByRole('button', { name: /^Personal/ }).click();
	await expect(space('Personal')).toBeVisible();
	await expect(page.getByText('Nothing is shared in Personal.')).toBeVisible();
	await page
		.getByRole('navigation', { name: 'Areas' })
		.getByRole('link', { name: /Today/ })
		.click();
	await expect(today.getByText('water the ferns')).toBeVisible();
	await expect(today.getByText('send the invoice')).toHaveCount(0);

	// A space is deleted with what is in it, and the last one cannot be deleted.
	await page.goto('/spaces');
	await expect(page.getByText('2 spaces · Personal is open')).toBeVisible({ timeout: 20_000 });
	page.once('dialog', (dialog) => void dialog.accept());
	await page.getByRole('button', { name: 'Delete Work' }).click();
	await expect(page.getByText('1 space · Personal is open')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Delete Personal' })).toBeDisabled();
});

test('habits and the timer are under Trackers, and an old link still opens them', async ({
	page
}) => {
	await open(page, '/tasks/habits');
	await expect(page).toHaveURL(/\/trackers\/habits$/);
	await expect(page.getByRole('heading', { level: 1, name: 'Habits' })).toBeVisible();
	const areas = page.getByRole('navigation', { name: 'Areas' });
	await expect(areas.getByRole('link', { name: 'Habits' })).toHaveAttribute('aria-current', 'page');

	// The three kinds of tracker are tabs of one area.
	const tabs = page.getByRole('navigation', { name: 'Trackers screens' });
	await tabs.getByRole('link', { name: 'Time' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Time' })).toBeVisible();
	await expect(page).toHaveURL(/\/trackers\/time$/);
	await tabs.getByRole('link', { name: 'Custom' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Custom trackers' })).toBeVisible();

	// Trackers has no screen of its own: its link opens the first kind.
	await areas.getByRole('link', { name: 'Trackers' }).click();
	await expect(page).toHaveURL(/\/trackers\/habits$/);
});

test('a custom tracker counts from the last log, and the bar logs and adds', async ({ page }) => {
	await open(page, '/trackers/custom');
	await expect(page.getByRole('heading', { level: 1, name: 'Custom trackers' })).toBeVisible();
	// At noon: the ferns are a day late, the monstera is due today, the next nap alert is at 12:05.
	await expect(page.getByText('4 trackers · 2 need you now · next alert 12:05')).toBeVisible();
	const ferns = page.locator('.line', { hasText: 'Water the ferns' });
	await expect(ferns.getByText('4 days')).toBeVisible();
	await expect(ferns.getByText('1 day late')).toBeVisible();

	// One press logs it. The wait starts again from now.
	await page.getByRole('button', { name: 'Watered: Water the ferns' }).click();
	await expect(ferns.getByText('0 days')).toBeVisible();
	await expect(ferns.getByText('1 day late')).toHaveCount(0);
	await expect(page.getByText('4 trackers · 1 needs you now · next alert 12:05')).toBeVisible();

	// A span starts and ends. The bar finds the tracker from a few words.
	await bar(page).fill('/log nap');
	await expect(page.getByText('logging')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByText('started Naps')).toBeVisible();
	await expect(page.getByRole('button', { name: 'End nap: Naps' })).toBeVisible();
	await bar(page).fill('/log nap');
	await bar(page).press('Enter');
	await expect(page.getByText('ended Naps')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Start nap: Naps' })).toBeVisible();

	// "/track" adds a tracker with its first alert.
	await bar(page).fill('/track feeds after 3h #baby');
	await expect(page.getByText('alert after 3h')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByText('added to Trackers: feeds, alert after 3h')).toBeVisible();
	const feeds = page.locator('.line', { hasText: 'feeds' });
	await expect(feeds.getByText('not logged yet')).toBeVisible();

	// It is all still there after a reload.
	await page.reload();
	await expect(page.getByText('5 trackers · 1 needs you now')).toBeVisible({ timeout: 20_000 });
});

test('alerts that are due are at the top of Today, and "later" puts one off', async ({ page }) => {
	await open(page);
	const now = page.locator('#alerts section', { hasText: 'alerts / now' });
	await expect(now.getByRole('link', { name: 'Water the ferns' })).toBeVisible();
	await expect(now.getByText('1 day late · every 3 days')).toBeVisible();
	await expect(now.getByText('due today · every 7 days')).toBeVisible();
	const next = page.locator('#alerts section', { hasText: 'alerts / next' });
	await expect(next.getByRole('link', { name: 'Naps' })).toBeVisible();
	await expect(next.getByText('12:05').first()).toBeVisible();

	await now.getByRole('button', { name: 'Later: Water the monstera' }).click();
	await expect(now.getByRole('link', { name: 'Water the monstera' })).toHaveCount(0);
	await now.getByRole('button', { name: 'Watered: Water the ferns' }).click();
	await expect(now).toHaveCount(0);
});

test('the new tracker screen starts from a kind of tracker and says when it alerts', async ({
	page
}) => {
	await open(page, '/trackers/custom/new');
	await page.getByRole('button', { name: 'Watering' }).click();
	await expect(page.getByLabel('What do you track?')).toHaveValue('Water the plants');
	await expect(page.getByLabel('BUTTON SAYS')).toHaveValue('Watered');
	await page.getByLabel('What do you track?').fill('Water the basil');

	// Text that is no length of time is said to be wrong, and nothing can be added.
	await page.getByLabel('ALERT ME AFTER').fill('soon');
	await expect(page.getByText('"soon" is not a length of time.')).toBeVisible();
	await expect(page.getByRole('button', { name: /Add tracker/ })).toBeDisabled();
	await page.getByLabel('ALERT ME AFTER').fill('2 days');
	await expect(page.getByText('It alerts 2 days after the last time, at 09:00.')).toBeVisible();

	await page.getByRole('button', { name: /Add tracker/ }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Custom trackers' })).toBeVisible();
	await expect(page.getByLabel('Name of the tracker')).toHaveValue('Water the basil');
	await expect(page.getByRole('button', { name: 'Watered: Water the basil' })).toBeVisible();

	// The word on the button can be changed, and an empty one brings the plain words back.
	await page.getByLabel('BUTTON').fill('Gave water');
	await page.getByLabel('BUTTON').blur();
	await expect(page.getByRole('button', { name: 'Gave water: Water the basil' })).toBeVisible();
	await page.getByLabel('BUTTON').fill('');
	await page.getByLabel('BUTTON').blur();
	await expect(page.getByRole('button', { name: 'Log it: Water the basil' })).toBeVisible();
	await expect(page.getByText('2 days after the last time, at 09:00.')).toBeVisible();

	// Its alerts can be changed, and an alert can be added.
	await page.getByRole('link', { name: 'Change the alerts' }).click();
	await expect(page.getByText('alerts / water the basil')).toBeVisible();
	await page.getByLabel('How long after').fill('4 days');
	await page.getByLabel('How long after').blur();
	await page.getByRole('link', { name: 'Done' }).click();
	await expect(page.getByText('4 days after the last time, at 09:00.')).toBeVisible();
});

test('what is said is kept in the inbox with its recording, and can be thrown away', async ({
	page
}) => {
	// A made-up microphone and made-up speech recognition, so the test does not depend on the
	// machine's sound or on a speech service. The recorder is the browser's own.
	await page.addInitScript(() => {
		navigator.mediaDevices.getUserMedia = () => {
			const ctx = new AudioContext();
			const tone = ctx.createOscillator();
			const out = ctx.createMediaStreamDestination();
			tone.connect(out);
			tone.start();
			return Promise.resolve(out.stream);
		};
		type Result = { results: (Array<{ transcript: string }> & { isFinal: boolean })[] };
		class Recognition {
			onresult: ((e: Result) => void) | null = null;
			onerror: (() => void) | null = null;
			onend: (() => void) | null = null;
			start() {
				// One sentence: first as a guess, then for sure.
				const say = (transcript: string, isFinal: boolean) =>
					this.onresult?.({ results: [Object.assign([{ transcript }], { isFinal })] });
				setTimeout(() => say('ask mira', false), 50);
				setTimeout(() => say('ask Mira about the cabin', true), 200);
			}
			stop() {
				setTimeout(() => this.onend?.(), 10);
			}
			abort() {}
		}
		Object.assign(window, { SpeechRecognition: Recognition, webkitSpeechRecognition: Recognition });
	});
	await open(page, '/inbox');
	const heard = page.getByRole('region', { name: 'Search and add' }).getByRole('paragraph');

	// A click starts it and leaves it open. Esc throws it away.
	await page.getByRole('button', { name: 'Talk' }).click();
	await expect(page.getByText(/^listening \d:\d\d$/)).toBeVisible();
	await expect(heard).toHaveText('ask Mira about the cabin');
	await page.keyboard.press('Escape');
	await expect(page.getByText('thrown away: nothing was kept')).toBeVisible();
	await expect(page.locator('.capture')).toHaveCount(3);

	// A second click keeps it, with nothing to confirm.
	await page.getByRole('button', { name: 'Talk' }).click();
	await expect(heard).toHaveText('ask Mira about the cabin');
	await page.waitForTimeout(600);
	await page.getByRole('button', { name: 'Keep' }).click();
	await expect(page.getByText('kept in the inbox: Ask Mira about the cabin')).toBeVisible();

	const row = page.locator('.capture').first();
	await expect(row.getByLabel('The text of this capture')).toHaveValue('Ask Mira about the cabin');
	await expect(
		row.getByRole('button', { name: 'Hear the recording of "Ask Mira about the cabin"' })
	).toBeVisible();
	await expect(row.getByText(/heard · \d+ seconds?/)).toBeVisible();

	// It is sorted as any capture is.
	await row.getByRole('button', { name: /To-do/ }).click();
	await expect(
		page.getByText('"Ask Mira about the cabin" is now a to-do for today.')
	).toBeVisible();
	await expect(page.locator('.capture')).toHaveCount(3);
});

// A made-up microphone, and speech recognition that hears the given sentences, one for each
// time the microphone is opened.
async function hears(page: Page, sentences: string[]) {
	await page.addInitScript((said: string[]) => {
		navigator.mediaDevices.getUserMedia = () => {
			const ctx = new AudioContext();
			const tone = ctx.createOscillator();
			const out = ctx.createMediaStreamDestination();
			tone.connect(out);
			tone.start();
			return Promise.resolve(out.stream);
		};
		type Result = { results: (Array<{ transcript: string }> & { isFinal: boolean })[] };
		let turn = 0;
		class Recognition {
			onresult: ((e: Result) => void) | null = null;
			onerror: (() => void) | null = null;
			onend: (() => void) | null = null;
			start() {
				const transcript = said[Math.min(turn++, said.length - 1)];
				setTimeout(
					() => this.onresult?.({ results: [Object.assign([{ transcript }], { isFinal: true })] }),
					50
				);
			}
			stop() {
				setTimeout(() => this.onend?.(), 10);
			}
			abort() {}
		}
		Object.assign(window, { SpeechRecognition: Recognition, webkitSpeechRecognition: Recognition });
	}, sentences);
}

test('a kind that is said does what the same words typed would do', async ({ page }) => {
	await hears(page, [
		'Slash note Make sure to eat the leftovers hashtag food',
		'to do call the bank tomorrow at 9:30 a.m. hashtag money',
		'slash log the cat sat on the mat'
	]);
	await open(page, '/inbox');
	const heard = page.getByRole('region', { name: 'Search and add' }).getByRole('paragraph');
	const say = async (words: string) => {
		await page.getByRole('button', { name: 'Talk' }).click();
		await expect(heard).toHaveText(words);
		await page.waitForTimeout(400);
	};

	// "slash note" and "hashtag food": a note with a tag. The line below says so before it is kept.
	await say('Slash note Make sure to eat the leftovers hashtag food');
	await expect(page.getByText('let go, or press Keep, and it adds a')).toBeVisible();
	await page.getByRole('button', { name: 'Keep' }).click();
	await expect(
		page.getByText('added to Notes: Make sure to eat the leftovers #food')
	).toBeVisible();
	await expect(page.locator('.capture')).toHaveCount(3);

	// "to do" with no slash, and a day and a time as they are said.
	await say('to do call the bank tomorrow at 9:30 a.m. hashtag money');
	await page.getByRole('button', { name: 'Keep' }).click();
	await expect(page.getByText('added to Tasks: Call the bank #money')).toBeVisible();
	await expect(page.locator('.capture')).toHaveCount(3);

	// A command that cannot be done is not lost: it waits in the inbox with its recording.
	await say('slash log the cat sat on the mat');
	await page.getByRole('button', { name: 'Keep' }).click();
	await expect(page.getByText(/^kept in the inbox, because no tracker matches/)).toBeVisible();
	const row = page.locator('.capture').first();
	await expect(row.getByLabel('The text of this capture')).toHaveValue('The cat sat on the mat');
	await expect(row.getByText(/heard · \d+ seconds?/)).toBeVisible();

	await page.goto('/notes');
	await expect(page.getByText('Make sure to eat the leftovers').first()).toBeVisible({
		timeout: 20_000
	});
	await page.goto('/tasks');
	await expect(page.getByText('Call the bank').first()).toBeVisible({ timeout: 20_000 });
	await expect(page.getByText('09:30').first()).toBeVisible();
});

test('a capture with a tag in its words keeps the tag when it is sorted', async ({ page }) => {
	await hears(page, ['pick up the leftovers hashtag food']);
	await open(page, '/inbox');
	await page.getByRole('button', { name: 'Talk' }).click();
	await page.waitForTimeout(400);
	await page.getByRole('button', { name: 'Keep' }).click();
	await expect(page.getByText('kept in the inbox: Pick up the leftovers #food')).toBeVisible();
	await page.locator('.capture').first().getByRole('button', { name: /To-do/ }).click();
	await page.goto('/tags/food');
	await expect(page.getByText('Pick up the leftovers').first()).toBeVisible({ timeout: 20_000 });
});

test('two things added at once with the same new tag are both kept', async ({ page }) => {
	await open(page);
	// Both are sent before the first is saved: the second must not fail on the tag the first made.
	await page.evaluate(() => {
		const input = document.getElementById('bar-input') as HTMLInputElement;
		for (const text of ['/to-do oil the hinges #shed', '/to-do sweep the floor #shed']) {
			input.value = text;
			input.dispatchEvent(new Event('input', { bubbles: true }));
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		}
	});
	const today = page.locator('#tasks');
	await expect(today.getByText('oil the hinges')).toBeVisible();
	await expect(today.getByText('sweep the floor')).toBeVisible();
	await page.goto('/tags/shed');
	await expect(page.getByText('oil the hinges').first()).toBeVisible({ timeout: 20_000 });
	await expect(page.getByText('sweep the floor').first()).toBeVisible();
});

test('every screen names itself in the tab', async ({ page }) => {
	await open(page, '/journal');
	await expect(page).toHaveTitle('Journal · Dua Cerbo');
	// Today had no title of its own, so the tab kept the title of the screen before it.
	await page
		.getByRole('navigation', { name: 'Areas' })
		.getByRole('link', { name: /Today/ })
		.click();
	await expect(page).toHaveTitle('Today · Dua Cerbo');
	await page
		.getByRole('navigation', { name: 'Areas' })
		.getByRole('link', { name: /Tasks/ })
		.first()
		.click();
	await expect(page).toHaveTitle('Tasks · Dua Cerbo');
	await page.goto('/trackers/custom');
	await expect(page).toHaveTitle('Custom trackers · Dua Cerbo');
});

test('the bar opens a space, an item moves to another space, and a deleted space comes back', async ({
	page
}) => {
	await open(page);
	await bar(page).fill('/space new Work');
	await expect(page.getByText('making a space')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByText('made the space Work, and opened it')).toBeVisible();
	await bar(page).fill('/to-do write the roadmap');
	await bar(page).press('Enter');
	await expect(page.locator('#tasks').getByText('write the roadmap')).toBeVisible();

	// The to-do moves to the first space, and is gone from this one.
	await page.goto('/tasks');
	await page.getByText('write the roadmap').first().click();
	await page.getByLabel('Move to another space').selectOption({ label: 'Personal' });
	await expect(page.getByText('moved to the space Personal: write the roadmap')).toBeVisible();
	await expect(page.getByText('write the roadmap', { exact: true })).toHaveCount(0);

	await bar(page).fill('/space pers');
	await expect(page.getByText('opens the space')).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByText('opened the space Personal')).toBeVisible();
	await expect(page.getByText('write the roadmap').first()).toBeVisible();

	// A deleted space is listed, and comes back with what it holds.
	await page.goto('/spaces');
	page.once('dialog', (dialog) => void dialog.accept());
	await page.getByRole('button', { name: 'Delete Work' }).click();
	await expect(page.getByRole('button', { name: 'Restore Work' })).toBeVisible();
	await page.getByRole('button', { name: 'Restore Work' }).click();
	await expect(page.getByText('Work is back, with nothing in it.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Open Work' })).toBeVisible();
});

test('the timer runs on no to-do, and its time is put on one afterwards', async ({ page }) => {
	await open(page, '/trackers/time');
	await page.getByRole('button', { name: 'Start with no to-do' }).click();
	await expect(page.getByRole('heading', { name: 'No to-do yet' })).toBeVisible();
	await page.clock.runFor(5 * 60_000);
	await page.getByRole('main').getByRole('button', { name: 'Stop', exact: true }).click();

	const put = page.getByLabel(/^Put the time from .* on a to-do$/);
	await expect(put).toBeVisible();
	const first = await put.locator('option').nth(1).textContent();
	await put.selectOption({ index: 1 });
	await expect(put).toHaveCount(0);
	await expect(page.locator('.log .what').filter({ hasText: first!.trim() }).first()).toBeVisible();

	// "/start" with no words does the same from the bar.
	await bar(page).fill('/start');
	await expect(page.getByText('no to-do yet').first()).toBeVisible();
	await bar(page).press('Enter');
	await expect(page.getByText('the timer is running, on no to-do yet')).toBeVisible();
});

test("a habit's rule is changed from today on", async ({ page }) => {
	await open(page, '/trackers/habits');
	await page
		.getByRole('link', { name: /every day/ })
		.first()
		.click();
	const how = page.getByLabel('How often it repeats');
	await expect(how).toHaveValue('daily');
	await how.selectOption('weekdays');
	await expect(page.getByText('The days before keep the rule they had.')).toBeVisible();
	await how.selectOption('days');
	await page
		.getByRole('group', { name: 'The days it is due on' })
		.getByRole('button', { name: 'Friday' })
		.click();
	await expect(page.getByRole('button', { name: 'Friday' })).toHaveAttribute(
		'aria-pressed',
		'false'
	);
});

test('a person is deleted, and their mentions go with them', async ({ page }) => {
	await open(page, '/people/sam');
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Sam');
	page.once('dialog', (dialog) => {
		expect(dialog.message()).toContain('Delete Sam from your people?');
		void dialog.accept();
	});
	await page.getByRole('button', { name: 'Delete this person' }).click();
	await expect(page).toHaveURL(/\/shared$/);
	await page.goto('/people/sam');
	await expect(page.getByText('There is no person with this name.')).toBeVisible({
		timeout: 20_000
	});
});

test('a grocery thing has tags, from the bar and from its row', async ({ page }) => {
	await open(page, '/tasks/grocery');
	await bar(page).fill('/grocery oat milk x2 #costco');
	await bar(page).press('Enter');
	await expect(page.getByText(/added to Grocery: oat milk .* #costco/i)).toBeVisible();
	const row = page.locator('.row', { hasText: 'Oat milk' });
	await expect(row.getByText('#costco')).toBeVisible();
	await row.getByRole('button', { name: 'Change Oat milk' }).click();
	await page.getByLabel('Tags of Oat milk').fill('#costco #weekly');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(row.getByText('#costco #weekly')).toBeVisible();
});

test('a day of the journal holds photos, which open large, stay after a reload and can be removed', async ({
	page
}) => {
	await open(page, '/journal?day=2026-01-05');
	// A day with no entry: the photo makes one.
	const png = Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
		'base64'
	);
	await page
		.locator('.photos input[type=file]')
		.setInputFiles([{ name: 'beach.png', mimeType: 'image/png', buffer: png }]);
	const photo = page.getByRole('img', { name: /^Photo 1 of / });
	await expect(photo).toBeVisible();
	// Under the entry, and as the line of the day in the list of newest entries.
	await expect(page.getByText('1 photo', { exact: true })).toHaveCount(2);

	await page.getByRole('button', { name: 'Open photo 1' }).click();
	await expect(page.getByRole('dialog', { name: 'Photo 1, large' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);

	await page.reload();
	await expect(page.getByRole('img', { name: /^Photo 1 of / })).toBeVisible({ timeout: 20_000 });
	// The day is marked as written in the month, though it has no text.
	await expect(page.getByRole('link', { name: /5 January, has an entry/ })).toBeVisible();

	// A file that is no picture is refused, in words.
	await page
		.locator('.photos input[type=file]')
		.setInputFiles([{ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('no') }]);
	await expect(page.getByText('One file could not be read as a picture')).toBeVisible();

	page.once('dialog', (dialog) => void dialog.accept());
	await page.getByRole('button', { name: 'Remove photo 1' }).click();
	await expect(page.getByRole('img', { name: /^Photo 1 of / })).toHaveCount(0);
});

test.describe('with the service worker', () => {
	test.use({ serviceWorkers: 'allow' });

	test('the app can be installed, and opens with no connection', async ({ page, context }) => {
		await open(page);
		// What a browser needs to offer "Install": a manifest with a name, a start page and icons.
		const manifest = await page.evaluate(async () => {
			const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!;
			return (await (await fetch(link.href)).json()) as {
				name: string;
				display: string;
				icons: { src: string; sizes: string }[];
			};
		});
		expect(manifest).toMatchObject({ name: 'Dua Cerbo', display: 'standalone' });
		expect(manifest.icons.map((i) => i.sizes)).toEqual(
			expect.arrayContaining(['192x192', '512x512'])
		);
		for (const icon of manifest.icons) expect((await page.request.get(icon.src)).ok()).toBe(true);

		await bar(page).fill('/to-do water the plants');
		await bar(page).press('Enter');
		await expect(page.locator('#tasks').getByText('water the plants')).toBeVisible();

		// The sidebar says so once the browser holds a copy of every file.
		await expect(page.getByText('opens with no connection')).toBeVisible({ timeout: 20_000 });

		await context.setOffline(true);
		await page.reload();
		await expect(page.getByRole('navigation', { name: 'Areas' })).toBeVisible({ timeout: 20_000 });
		await expect(page.locator('#tasks').getByText('water the plants')).toBeVisible({
			timeout: 20_000
		});
		// A screen that was never opened while there was a connection, opened by its address.
		await page.goto('/tasks/grocery');
		await expect(page.getByRole('heading', { level: 1, name: 'Grocery' })).toBeVisible({
			timeout: 20_000
		});
		await bar(page).fill('/grocery oat milk');
		await bar(page).press('Enter');
		await expect(page.locator('.row', { hasText: 'Oat milk' })).toBeVisible();
	});
});
