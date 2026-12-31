import { mount, unmount } from 'svelte';
import AskText from './AskText.svelte';

/**
 * Пита за кратък текст: причина, дата. null — отказ. Браузъри, вградени в други програми, нямат това
 * прозорче и prompt() там гърми; тогава въпросът излиза на самата страница.
 */
export async function askText(question: string, value = ''): Promise<string | null> {
	try {
		return prompt(question, value);
	} catch {
		return new Promise((done) => {
			const box = mount(AskText, {
				target: document.body,
				props: {
					question,
					value,
					onanswer: (text: string | null) => {
						void unmount(box);
						done(text);
					}
				}
			});
		});
	}
}
