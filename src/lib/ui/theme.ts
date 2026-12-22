/** Темите на сградата (RG-64). Самите цветове са в app.css, а тук са тези, които трябват извън него. */
import type { Theme } from '../core/types.ts';
import { t } from '../texts/index.ts';

/** wall, roof и door са за малката картинка в избора. bar е лентата на телефона. */
export const THEMES: Array<{ id: Theme; wall: string; roof: string; door: string }> = [
	{ id: 'aqua', wall: '#85ced1', roof: '#e3f4f4', door: '#0e6e73' },
	{ id: 'orange', wall: '#f3a877', roof: '#fdeee3', door: '#a9480c' },
	{ id: 'clay', wall: '#cfa48b', roof: '#f5ebe4', door: '#7a4c38' },
	{ id: 'green', wall: '#a5cc8a', roof: '#ebf5e4', door: '#3a6b24' },
	{ id: 'blue', wall: '#94a9ef', roof: '#e8edfd', door: '#2747b8' },
	{ id: 'pink', wall: '#efa3c6', roof: '#fcebf3', door: '#a62a68' }
];
export const themeName = (id?: Theme) => t.look.themes[id ?? 'aqua'] ?? t.look.themes.aqua;

/** Слага темата на цялата страница. Непозната тема (от по-нова версия) е „Аква“. */
export function showTheme(id?: Theme): void {
	const th = THEMES.find((x) => x.id === id) ?? THEMES[0];
	if (th.id === 'aqua') delete document.documentElement.dataset.theme;
	else document.documentElement.dataset.theme = th.id;
	document.querySelector('meta[name="theme-color"]')?.setAttribute('content', th.door);
}
