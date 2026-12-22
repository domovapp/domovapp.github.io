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
