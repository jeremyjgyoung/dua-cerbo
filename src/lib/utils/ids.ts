// IDs are made on the device, never by a server, so items can be created offline
// and still have the same ID everywhere after sync.

const HEX: string[] = [];
for (let i = 0; i < 256; i++) HEX.push((i + 0x100).toString(16).slice(1));

let lastNow = -1;
let last: Uint8Array<ArrayBuffer> | null = null;

/**
 * A UUID version 7: the first 48 bits are the time, so IDs sort by when they were made.
 * IDs made within one millisecond count up from the first, so they keep their order too.
 */
export function newId(now: number = Date.now()): string {
	let b: Uint8Array<ArrayBuffer>;
	if (now === lastNow && last) {
		// The same millisecond as the ID before: one more than it, so the two sort as they were made.
		b = last.slice();
		for (let i = 15; i >= 9; i--) {
			b[i] = (b[i] + 1) & 0xff;
			if (b[i] !== 0) break;
		}
	} else {
		b = new Uint8Array(16);
		crypto.getRandomValues(b);
	}
	lastNow = now;
	last = b;
	b[0] = Math.floor(now / 2 ** 40) & 0xff;
	b[1] = Math.floor(now / 2 ** 32) & 0xff;
	b[2] = Math.floor(now / 2 ** 24) & 0xff;
	b[3] = Math.floor(now / 2 ** 16) & 0xff;
	b[4] = Math.floor(now / 2 ** 8) & 0xff;
	b[5] = now & 0xff;
	b[6] = (b[6] & 0x0f) | 0x70;
	b[8] = (b[8] & 0x3f) | 0x80;
	return (
		HEX[b[0]] +
		HEX[b[1]] +
		HEX[b[2]] +
		HEX[b[3]] +
		'-' +
		HEX[b[4]] +
		HEX[b[5]] +
		'-' +
		HEX[b[6]] +
		HEX[b[7]] +
		'-' +
		HEX[b[8]] +
		HEX[b[9]] +
		'-' +
		HEX[b[10]] +
		HEX[b[11]] +
		HEX[b[12]] +
		HEX[b[13]] +
		HEX[b[14]] +
		HEX[b[15]]
	);
}
