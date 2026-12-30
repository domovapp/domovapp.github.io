import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

/** Страниците на сайта. Всичко друго е приложението, което започва от /start. */
export const PAGES = ['/', '/features', '/download', '/demo', '/services'] as const;
export type Page = (typeof PAGES)[number];
const LINKS: Record<Page, string> = { '/': resolve('/'), '/features': resolve('/features'), '/download': resolve('/download'), '/demo': resolve('/demo'), '/services': resolve('/services') };
/** Бяха отделни страници, а сега са части на „Изтегляне“. Адресите остават: има ги в търсачките и в пратени връзки. */
export const MOVED = ['/install', '/setup'] as const;
/** Страница на сайта, а не на приложението. */
export const onSite = (path: string) => PAGES.some((p) => LINKS[p] === path) || MOVED.some((p) => resolve(p) === path);
/** „Помощ от нас“ чака цените и връзката с нас. Преглед преди това: VITE_OFFER=1 npm run build. */
export const OFFER = import.meta.env.VITE_OFFER === '1';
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
	/** Кой е истинският адрес, ако страницата е преместена. */
	at?: Page;
}
const LATEST = `${REPO}/releases/latest/download/`;
export const SUMS = `${LATEST}SHA256SUMS.txt`;
/** Инсталаторите на Server: винаги от последното издание. Прави ги .github/workflows/installers.yml. */
export const SETUP = {
	Windows: `${LATEST}Domovapp-Server-Setup.exe`,
	Mac: `${LATEST}Domovapp-Server-Mac.pkg`,
	Linux: `${LATEST}Domovapp-Server-Linux-x64.deb`,
	arm: `${LATEST}Domovapp-Server-Linux-arm64.deb`
} as const satisfies Record<string, string>;
/** Готовият файл за Docker. */
export const YAML = 'https://raw.githubusercontent.com/domovapp/domovapp.github.io/main/compose.yaml';
