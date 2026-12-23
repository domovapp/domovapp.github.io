/**
 * Как се наричат имотът и входът пред хората, навсякъде еднакво: „Ап. 5“, „Гараж Г1“, „вх. А“.
 * „Имот“ остава общата дума, когато се говори за всички видове наведнъж.
 */
import type { Book, Entrance, Unit, UnitKind } from './types.ts';

const SHORT: Record<UnitKind, string> = { apartment: 'Ап.', shop: 'Магазин', office: 'Офис', studio: 'Ателие', garage: 'Гараж', parking: 'Паркомясто', storage: 'Мазе', other: 'Имот' };

/** Първата буква главна — за начало на ред. */
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** Първата буква малка — по средата на изречение. */
export const low = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** „Ап. 5“. Ако в номера вече има дума („ап. 5“, „Магазин 2“), тя не се повтаря. */
export const unitName = (u: Pick<Unit, 'kind' | 'number'>): string => (/^(\p{L}{3,}|ап[.\s])/iu.test(u.number) ? cap(u.number) : `${SHORT[u.kind]} ${u.number}`);
/** „вх. А“. */
export const entranceName = (e: Pick<Entrance, 'name'> | undefined): string => (!e ? '' : /^вх/iu.test(e.name) ? low(e.name) : `вх. ${e.name}`);

/** „Ап. 5“ или „Ап. 5 (вх. А)“, когато входовете са повече от един. */
export const unitLabel = (book: Pick<Book, 'entrances'>, u: Unit): string => `${unitName(u)}${book.entrances.length > 1 ? ` (${entranceName(book.entrances.find((e) => e.id === u.entranceId))})` : ''}`;
/** Няколко имота по средата на изречение: „ап. 5, гараж Г1“. */
export const unitLabels = (book: Book, ids: string[]): string => ids.map((id) => book.units.find((u) => u.id === id)).filter((u) => !!u).map((u) => low(unitLabel(book, u))).join(', ');
