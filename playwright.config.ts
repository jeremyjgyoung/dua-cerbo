import { defineConfig, devices } from '@playwright/test';

const size = { width: 1440, height: 1500 };

export default defineConfig({
	// The tests run against the built app, the same files a host would serve.
	webServer: { command: 'pnpm build && pnpm preview', port: 4173, reuseExistingServer: true },
	testMatch: '**/*.e2e.{ts,js}',
	fullyParallel: true,
	timeout: 30_000,
	// The service worker is off in the tests, but for the one that opens the app offline:
	// each test has a new browser profile, and would copy every file of the app again.
	use: { baseURL: 'http://localhost:4173', serviceWorkers: 'block' },
	projects: [
		{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: size } },
		// Safari is the weak point for data stored in the browser, so the tests should run there too.
		// Playwright's WebKit does not start on macOS 14, so it is opt-in: WEBKIT=1 pnpm test:e2e
		...(process.env.WEBKIT
			? [{ name: 'webkit', use: { ...devices['Desktop Safari'], viewport: size } }]
			: [])
	]
});
