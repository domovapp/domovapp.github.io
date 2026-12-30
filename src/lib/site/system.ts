import type { IconName } from './icons.ts';

/** Системите, между които се избира на „Начало“ и „Изтегляне“. Името на телефона е в текстовете. */
export const SYSTEMS = [
	{ id: 'Windows', icon: 'desktop' },
	{ id: 'Mac', icon: 'laptop' },
	{ id: 'Linux', icon: 'terminal-window' },
	{ id: 'NAS', icon: 'hard-drives' },
	{ id: 'phone', icon: 'device-mobile' }
] as const satisfies ReadonlyArray<{ id: string; icon: IconName }>;
export type System = (typeof SYSTEMS)[number]['id'];

/** Системата на човека, който гледа. NAS не се познава от браузъра. */
export function mySystem(a = navigator.userAgent, touch = navigator.maxTouchPoints): System {
	if (/Android|iPhone|iPad/.test(a) || (/Mac/.test(a) && touch > 1)) return 'phone';
	if (/Mac/.test(a)) return 'Mac';
	return /Linux|X11|CrOS/.test(a) ? 'Linux' : 'Windows';
}

/** Какво се инсталира, във втората част на „Изтегляне“. */
export type Kind = 'personal' | 'server' | 'docker' | 'phone';
/** Първият избор за системата: NAS е с Docker, телефонът е отделно. */
export const kindFor = (s: System): Kind => (s === 'NAS' ? 'docker' : s === 'phone' ? 'phone' : 'server');
