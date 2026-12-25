/**
 * Пускане на приложението (RG-122): „/start“ отваря направо сградата, а „/start?all“ е списъкът с всички.
 * Към списъка водят само връзките, които човекът сам натиска, и отказите: така нищо не се върти.
 */
export const ALL = '?all';

/** Коя сграда да се отвори сама. null — списъкът. */
export function toOpen(books: Array<{ id: string }>, current: string | null): string | null {
	if (current) return books.some((b) => b.id === current) ? current : null;
	return books.length === 1 ? books[0].id : null;
}

/** Защо сградата не се отвори: казва се веднъж в списъка. */
let why = '';
export const refused = (text: string) => void (why = text);
export function takeRefused(): string {
	const w = why;
	why = '';
	return w;
}
