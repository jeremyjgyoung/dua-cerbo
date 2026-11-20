// The current day and time as reactive values, so "today" changes at midnight
// without a reload.

import { toDay, type Day } from './dates';

let today = $state<Day>(toDay(new Date()));
let now = $state(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;

function tick() {
	now = Date.now();
	const d = toDay(new Date());
	if (d !== today) today = d;
}

export const clock = {
	get today(): Day {
		return today;
	},
	/** Updated about twice a minute. */
	get now(): number {
		return now;
	},
	start() {
		if (timer) return;
		timer = setInterval(tick, 30_000);
		document.addEventListener('visibilitychange', tick);
	},
	stop() {
		if (timer) clearInterval(timer);
		timer = null;
		document.removeEventListener('visibilitychange', tick);
	}
};
