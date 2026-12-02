<script lang="ts">
	// Shows a notification on this device when a tracker's alert comes due.
	// It has no markup. It works only while the app is open in a tab: an alert while the app is
	// closed needs a server, and that needs an account.
	import { goto } from '$app/navigation';
	import { MIN } from '#lib/data/tracker-words.js';
	import { alertMessage } from '#lib/data/trackers.js';
	import { trackerHref } from '#lib/design/links.js';
	import { liveTrackers } from '#lib/trackers/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';

	/** Which alert was last shown for each tracker, so a reload does not show it again. */
	const KEY = 'dua-cerbo.alerts';
	const live = liveTrackers();

	$effect(() => {
		// The clock moves about twice a minute. Each time, the alerts are looked at again.
		const now = clock.now;
		if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
		let seen: Record<string, string> = {};
		try {
			seen = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
		} catch {
			// Text that cannot be read is the same as nothing shown yet.
		}
		let changed = false;
		for (const v of live.views) {
			const next = v.status.next;
			if (!next || !v.status.due || v.row.notify !== 1) continue;
			// "Again every 15 minutes": each round is shown once.
			const again = next.alert.again_min;
			const round = again ? Math.floor((now - next.at) / (again * MIN)) : 0;
			const key = `${next.alert.id}:${next.at}:${round}`;
			if (seen[v.row.id] === key) continue;
			seen[v.row.id] = key;
			changed = true;
			const note = new Notification(v.row.title, { body: alertMessage(v), tag: v.row.id });
			note.onclick = () => {
				window.focus();
				void goto(trackerHref(v.row.id));
			};
		}
		if (changed) localStorage.setItem(KEY, JSON.stringify(seen));
	});
</script>
