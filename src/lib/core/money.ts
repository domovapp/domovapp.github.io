/**
 * Всички суми се пазят в цели евроцентове (number без дробна част).
 * Така сборовете винаги излизат точно и няма „изгубени“ центове от закръгляне.
 */
export type Cents = number;

/** 12.34 € → 1234 */
export function cents(eur: number): Cents {
	return Math.round(eur * 100);
}

/** Чете сума, написана от човек: "12,34", "12.34", "1 234,5 €" → цели центове. */
export function parseEur(text: string): Cents {
	const clean = text.replace(/[\s\u00a0€]/g, '').replace(',', '.');
	if (!/^-?\d+(\.\d{1,2})?$/.test(clean)) {
		throw new Error(`Невалидна сума: "${text}"`);
	}
	return Math.round(Number(clean) * 100);
}

const number = new Intl.NumberFormat('bg-BG', {
	minimumFractionDigits: 2,
	maximumFractionDigits: 2
});

/** 1234 → "12,34 €"; с sign: true положителните получават „+“. Интервалът е неделим: „€“ не слиза сам на нов ред (RG-176). */
export function formatEur(value: Cents, opts: { sign?: boolean } = {}): string {
	const text = number.format(Math.abs(value) / 100);
	const sign = value < 0 ? '−' : opts.sign && value > 0 ? '+' : '';
	return `${sign}${text}\u00a0€`;
}
