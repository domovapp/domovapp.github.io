import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

/** Страниците на сайта. Всичко друго е приложението, което започва от /start. */
export const PAGES = ['/', '/download', '/install', '/setup'] as const;
export type Page = (typeof PAGES)[number];
const LINKS: Record<Page, string> = { '/': resolve('/'), '/download': resolve('/download'), '/install': resolve('/install'), '/setup': resolve('/setup') };
export const link = (page: Page) => LINKS[page];
/** На сървъра няма сайт: адресите му водят в приложението. */
export function siteOnly(): void {
	if (__SERVER__) redirect(307, resolve('/'));
}
export const REPO = 'https://github.com/domovapp/domovapp.github.io';
export const HOME = 'https://domovapp.github.io';
/** Заглавие и описание за търсачките и за споделяне. */
export interface Head {
	title: string;
	description: string;
}
/** Инсталаторът за Windows: винаги от последното издание. Прави го .github/workflows/windows.yml. */
export const EXE = `${REPO}/releases/latest/download/Domovapp-Server-Setup.exe`;
/** Готовият файл за Docker. */
export const YAML = 'https://raw.githubusercontent.com/domovapp/domovapp.github.io/main/compose.yaml';
