// The trackers of the space that is open, with where each one stands now.
// The Custom screen, the alerts on Today and the notifications all ask through here,
// so they ask the same three questions and always agree.

import {
	ALERTS_SQL,
	LOGS_SQL,
	TRACKERS_SQL,
	TRACKER_TABLES,
	trackerViews,
	type AlertRow,
	type LogRow,
	type TrackerRow,
	type TrackerView
} from '#lib/data/trackers.js';
import { liveQuery } from '#lib/db/live.svelte.js';
import { clock } from '#lib/utils/clock.svelte.js';
import { addDays, dayRange } from '#lib/utils/dates.js';

/** How many days of logs are read: three weeks of squares, and a week to spare. */
const DAYS_BACK = 27;

/** Call while a component is being set up. */
export function liveTrackers(): { readonly views: TrackerView[]; readonly ready: boolean } {
	const since = $derived(dayRange(addDays(clock.today, -DAYS_BACK))[0]);
	const rows = liveQuery<TrackerRow>(TRACKERS_SQL, () => [], TRACKER_TABLES);
	const logs = liveQuery<LogRow>(LOGS_SQL, () => [since, since], TRACKER_TABLES);
	const alerts = liveQuery<AlertRow>(ALERTS_SQL, () => [], TRACKER_TABLES);
	// The clock moves about twice a minute, so a bar fills and an alert comes without a reload.
	const views = $derived(trackerViews(rows.rows, logs.rows, alerts.rows, clock.now));
	return {
		get views() {
			return views;
		},
		get ready() {
			return rows.ready && logs.ready && alerts.ready;
		}
	};
}
