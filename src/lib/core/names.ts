/** Как се нарича имотът пред хората: с входа, когато входовете са повече от един. */
import type { Book, Unit } from './types.ts';

export const unitLabel = (book: Book, u: Unit): string => `${u.number}${book.entrances.length > 1 ? ` (вх. ${book.entrances.find((e) => e.id === u.entranceId)?.name})` : ''}`;
export const unitLabels = (book: Book, ids: string[]): string => ids.map((id) => book.units.find((u) => u.id === id)).filter((u) => !!u).map((u) => unitLabel(book, u)).join(', ');
