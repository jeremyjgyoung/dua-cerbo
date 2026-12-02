// Small pieces of text that many screens write.

/**
 * A number with its word: "1 item", "3 items". Without a word for more than one,
 * an "s" is added to the word for one.
 */
export const count = (n: number, one: string, many = one + 's'): string =>
	`${n} ${n === 1 ? one : many}`;
