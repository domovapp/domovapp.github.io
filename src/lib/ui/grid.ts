/** Обща таблица: колони, подреждане и файл за Excel. */
import { formatEur } from '../core/money.ts';
import { monthLabel } from '../core/months.ts';
import { dateBg } from './labels.ts';

export type Cell = string | number | null | undefined;
export interface Col {
	label: string;
	/** eur — цели центове; time — дата и час. Без вид — текст. */
	kind?: 'eur' | 'num' | 'date' | 'month' | 'time';
	/** Дълъг текст, който се пренася и насред дума. */
	long?: boolean;
	/** Показва сбор отдолу. */
	sum?: boolean;
}
export interface Row {
	id: string;
	cells: Cell[];
	href?: string;
	/** Сторниран: зачеркнат е и не влиза в сбора. */
	off?: boolean;
	/** В приключен месец. */
	closed?: boolean;
}
export interface Grid {
	cols: Col[];
	rows: Row[];
}

const stamp = (iso: string) => new Date(iso).toLocaleString('bg-BG', { dateStyle: 'short', timeStyle: 'medium' });

export function cellText(v: Cell, kind?: Col['kind']): string {
	if (v === null || v === undefined || v === '') return '';
	if (kind === 'eur') return formatEur(v as number);
	if (kind === 'num') return (v as number).toLocaleString('bg-BG', { maximumFractionDigits: 4 });
	if (kind === 'date') return dateBg(v as string);
	if (kind === 'month') return monthLabel(v as string);
	if (kind === 'time') return stamp(v as string);
	return String(v);
}

const collator = new Intl.Collator('bg', { numeric: true });
/** Празните са винаги последни; „10“ е след „9“. */
export function compareCells(a: Cell, b: Cell, dir: 1 | -1): number {
	const none = (v: Cell) => v === null || v === undefined || v === '';
	if (none(a) || none(b)) return Number(none(a)) - Number(none(b));
	return dir * (typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b)));
}

function csvCell(v: Cell, kind?: Col['kind']): string {
	if (v === null || v === undefined) return '';
	if (kind === 'eur') return ((v as number) / 100).toFixed(2).replace('.', ',');
	if (typeof v === 'number') return String(v).replace('.', ',');
	const text = kind === 'month' ? v : cellText(v, kind);
	// Excel изпълнява текст, който започва така. Апострофът го оставя текст.
	const safe = /^[=+\-@\t]/.test(text) && !/^-?\d+([.,]\d+)?$/.test(text) ? `'${text}` : text;
	return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Отваря се направо в Excel с български настройки: „;“ между колоните и „,“ в числата. */
export const toCsv = (cols: Col[], rows: Cell[][]) => '\uFEFF' + [cols.map((c) => csvCell(c.label)), ...rows.map((r) => r.map((v, i) => csvCell(v, cols[i].kind)))].map((r) => r.join(';')).join('\r\n') + '\r\n';

export function saveText(name: string, text: string, type = 'text/csv'): void {
	const a = document.createElement('a');
	a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
	a.download = name;
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** „12,34“ без знака за евро — за таблици, в които всичко е в евро. Нулата е тире. */
export const plainEur = (v: number) => (v === 0 ? '–' : formatEur(v).replace(/\s?€/, ''));
const SHORT = ['ян.', 'февр.', 'март', 'апр.', 'май', 'юни', 'юли', 'авг.', 'септ.', 'окт.', 'ноем.', 'дек.'];
export const shortMonth = (m: string) => SHORT[Number(m.slice(5)) - 1];
