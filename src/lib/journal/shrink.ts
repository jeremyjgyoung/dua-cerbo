// Makes a picture small enough to keep: its long edge at most 1600 pixels, as a JPEG.
// A phone's photo of 4 MB becomes about a tenth of that, and still fills the screen.
// Runs in the browser only: it draws the picture on a canvas.

import type { NewPhoto } from '#lib/data/photos.js';

const MAX_EDGE = 1600;
const QUALITY = 0.85;

/** Returns null for a file that is no picture the browser can read. */
export async function shrink(file: Blob): Promise<NewPhoto | null> {
	let picture: ImageBitmap;
	try {
		// A phone stores a photo lying on its side with a note on how to turn it: follow the note.
		picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		return null;
	}
	const scale = Math.min(1, MAX_EDGE / Math.max(picture.width, picture.height));
	const width = Math.max(1, Math.round(picture.width * scale));
	const height = Math.max(1, Math.round(picture.height * scale));
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d');
	if (!ctx) {
		picture.close();
		return null;
	}
	// A JPEG has no see-through parts: what was see-through is white, not black.
	ctx.fillStyle = '#fff';
	ctx.fillRect(0, 0, width, height);
	ctx.drawImage(picture, 0, 0, width, height);
	picture.close();
	const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', QUALITY));
	if (!blob) return null;
	return { mime: 'image/jpeg', width, height, bytes: new Uint8Array(await blob.arrayBuffer()) };
}
