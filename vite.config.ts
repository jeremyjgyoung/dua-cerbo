import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-static';
import type { Adapter } from '@sveltejs/kit';
import { sveltekit } from '@sveltejs/kit/vite';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * The static adapter, with one step before it: the service worker is told about the built
 * files that SvelteKit does not list for it. Those are the files the database worker loads
 * by itself, the SQLite engine among them. Without them the app would not open offline.
 * Their paths are written to `_app/more-files.json`, which the service worker reads.
 */
function staticSite(): Adapter {
	const base = adapter({ fallback: '200.html' });
	return {
		...base,
		async adapt(builder) {
			const dir = builder.getClientDirectory();
			const worker = join(dir, 'service-worker.js');
			if (existsSync(worker)) {
				const listed = readFileSync(worker, 'utf8');
				const built = join(dir, builder.getAppPath(), 'immutable');
				const more = readdirSync(built, { recursive: true, withFileTypes: true })
					.filter((f) => f.isFile())
					.map((f) => relative(dir, join(f.parentPath, f.name)).split(sep).join('/'))
					.filter((path) => !listed.includes(path))
					.sort();
				writeFileSync(join(dir, builder.getAppPath(), 'more-files.json'), JSON.stringify(more));
			}
			await base.adapt(builder);
		}
	};
}

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Client-only app: every route is served by one fallback page.
			adapter: staticSite(),
			// The same page starts the app on every route, so its links to the built files are
			// whole paths. The service worker keeps one copy of that page for all routes.
			paths: { relative: false }
		})
	],
	// SQLite runs in a module worker and finds its .wasm file next to its own module.
	worker: { format: 'es' },
	optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
