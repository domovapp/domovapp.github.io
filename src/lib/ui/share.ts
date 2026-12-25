/** „Сподели“: менюто на телефона или копиране; ако входът има група — и отваря групата. */
import { log } from '../store/log.ts';

export async function shareText(text: string, group?: string): Promise<'shared' | 'copied' | 'group' | 'no'> {
	log('file', 'Споделен текст');
	if (!group && navigator.share) {
		await navigator.share({ text }).catch(() => undefined);
		return 'shared';
	}
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		return 'no';
	}
	if (!group) return 'copied';
	window.open(group, '_blank', 'noopener');
	return 'group';
}

/** Толкова знака приема бутонът на Viber; останалото той отрязва (developers.viber.com, Share Button). */
export const VIBER = 200;
/** Каквото влиза във Viber: целият текст или началото му, прекъснато след дума, с края tail. */
export function viberText(text: string, tail = '…'): string {
	const s = text.trim();
	if (s.length <= VIBER) return s;
	const end = tail.length > 120 ? '…' : tail;
	const head = s.slice(0, VIBER - end.length);
	const cut = Math.max(head.lastIndexOf(' '), head.lastIndexOf('\n'));
	return `${(cut > 60 ? head.slice(0, cut) : head).replace(/[\s,;:.–-]+$/, '')}${end}`;
}
/** Отваря Viber, където човекът избира групата. true: целият текст не се събра и е копиран. */
export async function toViber(text: string, tail?: string): Promise<boolean> {
	log('file', 'Споделен текст във Viber');
	const short = viberText(text, tail);
	const cut = short !== text.trim();
	if (cut) await navigator.clipboard?.writeText(text).catch(() => undefined);
	location.href = `viber://forward?text=${encodeURIComponent(short)}`;
	return cut;
}
