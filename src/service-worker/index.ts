// The service worker: it keeps a copy of the app's own files in the browser, so the app
// opens with no connection. Your data is not its concern: that is in the database file,
// which is on this device already.
//
// - The built files have a hash in their names and never change: they come from the copy.
// - A page is asked from the network first, so a new version shows as soon as it is there.
//   With no connection, or a very slow one, the copy of the page is used.
// - A new version of this worker takes over at once and removes the copy of the old one.

import { dev, version } from '$app/environment';
import { assets, immutable } from '$app/manifest';
import { self } from '$app/service-worker';

const CACHE = `dua-cerbo-${version}`;
/** The page that starts the app on every route. */
const SHELL = new URL('./', self.location.href).href;
/** How long a page may take from the network before the copy is used. */
const PAGE_WAIT_MS = 3000;

const here = (path: string) => new URL(path, self.location.href).href;
const kept = new Set([...immutable, ...assets].map((f) => here(f.path)));

/** True for a built file: its name has a hash of what is in it, so a copy is never out of date. */
const isBuilt = (href: string) => href.startsWith(here('_app/immutable/'));

async function install() {
	const cache = await caches.open(CACHE);
	// The files the database worker loads by itself are not in SvelteKit's list.
	// The build writes their paths to a file of its own (see vite.config.ts).
	const more = await fetch(here('_app/more-files.json'), { cache: 'no-store' })
		.then((res) => (res.ok ? (res.json() as Promise<string[]>) : []))
		.catch(() => []);
	for (const path of more) kept.add(here(path));
	await cache.addAll([...kept]);
	// A static host serves the fallback page for every route. Where it has that page under
	// its own name, take it from there: it is the same for every route.
	for (const from of [here('200.html'), SHELL]) {
		const res = await fetch(from, { cache: 'no-store' }).catch(() => null);
		if (res?.ok && res.headers.get('content-type')?.includes('text/html')) {
			await cache.put(SHELL, res);
			return;
		}
	}
	throw new Error('the page of the app could not be copied');
}

async function activate() {
	for (const name of await caches.keys()) {
		if (name.startsWith('dua-cerbo-') && name !== CACHE) await caches.delete(name);
	}
	await self.clients.claim();
}

async function file(request: Request): Promise<Response> {
	const cache = await caches.open(CACHE);
	const copy = await cache.match(request.url);
	if (copy) return copy;
	const res = await fetch(request);
	// A built file that was not copied when the worker was installed is copied now.
	if (res.ok && isBuilt(request.url)) await cache.put(request.url, res.clone());
	return res;
}

async function page(request: Request): Promise<Response> {
	const cache = await caches.open(CACHE);
	const copy = () => cache.match(SHELL);
	const fromNetwork = fetch(request).then((res) => (res.ok ? res : copy().then((c) => c ?? res)));
	const late = new Promise<undefined>((done) => setTimeout(done, PAGE_WAIT_MS));
	try {
		const first = await Promise.race([fromNetwork, late]);
		if (first) return first;
		return (await copy()) ?? (await fromNetwork);
	} catch (err) {
		const kept = await copy();
		if (kept) return kept;
		throw err;
	}
}

// In development the files change all the time, so nothing is kept.
if (!dev) {
	self.addEventListener('install', (event) => {
		event.waitUntil(install().then(() => self.skipWaiting()));
	});
	self.addEventListener('activate', (event) => {
		event.waitUntil(activate());
	});
	self.addEventListener('fetch', (event) => {
		const request = event.request;
		if (request.method !== 'GET') return;
		const url = new URL(request.url);
		if (url.origin !== self.location.origin) return;
		if (kept.has(url.href) || isBuilt(url.href)) event.respondWith(file(request));
		else if (request.mode === 'navigate') event.respondWith(page(request));
	});
}
