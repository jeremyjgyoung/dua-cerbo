import { expect, test, type Page } from '@playwright/test';

// Every test starts in a fresh browser profile, so the app loads its sample data first.
async function open(page: Page, path = '/') {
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
	await open(page, '/tasks/habits');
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

test('the new to-do screen adds a to-do', async ({ page }) => {
	await open(page, '/tasks/new');
	await page.getByLabel('What needs doing?').fill('Water the fern');
	await page.getByLabel('ESTIMATE').selectOption('10');
	await page.getByRole('button', { name: /Add to-do/ }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
	await expect(page.locator('#d-title')).toHaveValue('Water the fern');
});

test('screens for the eye', async ({ page }, info) => {
	await open(page);
	await page.screenshot({ path: info.outputPath('today.png'), fullPage: true });
	await page.goto('/tasks');
	await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('tasks.png'), fullPage: true });
	await page.goto('/tasks/habits');
	await expect(page.getByRole('heading', { level: 1, name: 'Habits' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('habits.png'), fullPage: true });
	await page.goto('/tasks/new');
	await expect(page.getByLabel('What needs doing?')).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('new.png'), fullPage: true });
	await page.goto('/people/sam');
	await expect(page.getByText('Nothing is shared with Sam.')).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('person.png'), fullPage: true });
	await page.goto('/shared');
	await expect(page.getByText('Nothing is shared.', { exact: true })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('shared.png'), fullPage: true });
	await page.setViewportSize({ width: 375, height: 812 });
	await page.goto('/');
	await expect(page.getByRole('navigation', { name: 'Areas' })).toBeVisible({ timeout: 20_000 });
	await page.screenshot({ path: info.outputPath('today-phone.png'), fullPage: true });
	await page.goto('/tasks/habits');
	await expect(page.getByRole('heading', { level: 1, name: 'Habits' })).toBeVisible({
		timeout: 20_000
	});
	await page.screenshot({ path: info.outputPath('habits-phone.png'), fullPage: true });
	expect(true).toBe(true);
});
