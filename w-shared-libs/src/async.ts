/** Run dependent operations in input order, stopping on the first rejection. */
export function forEachSequential<T>(
	items: T[],
	execute: (item: T, index: number) => Promise<void>,
): Promise<void> {
	return items.reduce(
		(pending, item, index) => pending.then(() => execute(item, index)),
		Promise.resolve(),
	);
}
