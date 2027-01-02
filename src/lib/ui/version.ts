/** Какво казва сървърът за версиите; същото като View в server/updates.ts. */
export interface View {
	version: string;
	way: 'installed' | 'docker' | 'code';
	next: { version: string; notes: Array<{ version: string; date: string; items: string[] }> } | null;
	checked: string | null;
	offline: boolean;
	auto: boolean;
	busy: boolean;
	/** Отворена е „Проба от телефон“, а обновяването я затваря. */
	trial?: boolean;
	state: { step: 'asked' | 'load' | 'install' | 'back' | 'done' | 'failed'; from: string; to: string; at: string; percent?: number; error?: string; down?: boolean } | null;
	/** Кой може да обнови, ако не е този, който гледа. */
	admins: string[];
}

/** Удебеленото в бележките: „**така**“. Връща парчета, за да не минава чужд HTML. */
export const parts = (text: string): Array<{ text: string; bold: boolean }> =>
	text
		.split('**')
		.map((x, i) => ({ text: x.replace(/`/g, ''), bold: i % 2 === 1 }))
		.filter((x) => x.text);
