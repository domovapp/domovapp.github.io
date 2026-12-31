/**
 * Как се наричат имотът и входът пред хората. На екрана накратко: „Ап. 5“, „вх. А“. В документите — разписка, извлечение,
 * месечен отчет и протокол — с цели думи: „Апартамент 5“, „вход А“.
 * „Имот“ остава общата дума, когато се говори за всички видове наведнъж.
 */
import type { Book, Entrance, Unit, UnitKind } from './types.ts';

const SHORT: Record<UnitKind, string> = { apartment: 'Ап.', shop: 'Магазин', office: 'Офис', studio: 'Ателие', garage: 'Гараж', parking: 'Паркинг', storage: 'Мазе', other: 'Имот' };

/** Първата буква главна — за начало на ред. */
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** Първата буква малка — по средата на изречение. */
export const low = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** „Ап. 5“. Ако в номера вече има дума („ап. 5“, „Магазин 2“), тя не се повтаря. */
export const unitName = (u: Pick<Unit, 'kind' | 'number'>): string => (/^(\p{L}{3,}|ап[.\s])/iu.test(u.number) ? cap(u.number) : `${SHORT[u.kind]} ${u.number}`);
/** „вх. А“. */
export const entranceName = (e: Pick<Entrance, 'name'> | undefined): string => (!e ? '' : /^вх/iu.test(e.name) ? low(e.name) : `вх. ${e.name}`);

/** Входовете, подредени по сгради: добавен по-късно вход стои до другите в своя блок. */
export const entrancesOf = (book: Pick<Book, 'buildings' | 'entrances'>): Entrance[] => {
	const at = (e: Entrance) => book.buildings.findIndex((b) => b.id === e.buildingId);
	return [...book.entrances].sort((a, b) => at(a) - at(b));
};

/** „Ап. 5“ или „Ап. 5 (вх. А)“, когато входовете са повече от един. */
export const unitLabel = (book: Pick<Book, 'entrances'>, u: Unit): string => `${unitName(u)}${book.entrances.length > 1 ? ` (${entranceName(book.entrances.find((e) => e.id === u.entranceId))})` : ''}`;
/** За документ: „Апартамент 5“. */
export const unitFull = (u: Pick<Unit, 'kind' | 'number'>): string => unitName(u).replace(/^ап(\.\s*|\s+)/iu, 'Апартамент ');
/** За документ: „вход А“. */
export const entranceFull = (e: Pick<Entrance, 'name'> | undefined): string => entranceName(e).replace(/^вх\.\s*/u, 'вход ');
/** За документ: „Апартамент 5“ или „Апартамент 5 (вход А)“. */
export const unitDoc = (book: Pick<Book, 'entrances'>, u: Unit): string => `${unitFull(u)}${book.entrances.length > 1 ? ` (${entranceFull(book.entrances.find((e) => e.id === u.entranceId))})` : ''}`;
/** Няколко имота по средата на изречение: „ап. 5, гараж Г1“. */
export const unitLabels = (book: Book, ids: string[]): string => ids.map((id) => book.units.find((u) => u.id === id)).filter((u) => !!u).map((u) => low(unitLabel(book, u))).join(', ');

/** „МП“ за „Мария Петрова“: за кръгчето горе вдясно. От имейл или едно име — една буква. */
export const initials = (name: string): string => {
	const w = name.split(/[\s-]+/).map((x) => /\p{L}/u.exec(x)?.[0] ?? '').filter(Boolean);
	return ((w[0] ?? '') + (w.length > 1 ? w[w.length - 1] : '')).toUpperCase() || '·';
};

/** Името и адресът на един ред. Името често е самият адрес, тогава не се повтаря. */
export const houseLine = (st: { name: string; address?: string }): string => {
	const plain = (x: string) => x.toLowerCase().replace(/[\s.,]+/g, ' ').trim();
	return !st.address ? st.name : plain(st.address).includes(plain(st.name)) ? st.address : `${st.name}, ${st.address}`;
};
