/**
 * Работа без интернет: приложението се пази в браузъра при първото отваряне.
 * Данните на етажната собственост не минават оттук — те са в IndexedDB.
 * Новата версия чака, докато старата е отворена, за да не се смесват файлове от двете.
 */
import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';
import { self } from '$app/service-worker';

const CACHE = `domovapp-${version}`;
/** Адресът на приложението, напр. /domovapp/ или /. */
const BASE = new URL(self.registration.scope).pathname;
const at = (path: string) => BASE + path.replace(/^\.?\//, '');

/** Големите файлове за сайта (снимки, обява за печат) не са нужни без интернет. */
const heavy = /brand\/(photo-|screen-|obyava|og\.|social|readme)|sitemap\.xml$|\.nojekyll$/;
const FILES = new Set([...immutable, ...assets, ...prerendered].map((f) => at(f.path)).filter((p) => !heavy.test(p)));

self.addEventListener('install', (e) => {
	e.waitUntil(caches.open(CACHE).then((c) => c.addAll([...FILES])));
});

self.addEventListener('activate', (e) => {
	e.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k.startsWith('domovapp-') && k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

self.addEventListener('message', (e) => {
	if (e.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
	const url = new URL(e.request.url);
	if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(BASE)) return;
	// Всички екрани са готови страници, затова стига точното име на файла (без ?id=…).
	if (FILES.has(url.pathname)) e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(url.pathname)) ?? fetch(e.request)));
});

/** Известие от Domovapp Server (RG-80). Без текст телефонът би показал свое, затова винаги има заглавие. */
self.addEventListener('push', (e) => {
	let m: { title?: string; body?: string; url?: string; tag?: string } = {};
	try {
		m = e.data?.json() ?? {};
	} catch {
		// Повредено известие: показва се само името.
	}
	e.waitUntil(self.registration.showNotification(m.title || 'Domovapp', { body: m.body, tag: m.tag, icon: at('brand/icon-192.png'), badge: at('brand/icon-192.png'), data: { url: m.url } }));
});

self.addEventListener('notificationclick', (e) => {
	e.notification.close();
	// Само страници на приложението: пътят идва от известието.
	const path = String((e.notification.data as { url?: string } | null)?.url ?? '');
	const url = new URL(path.startsWith('/') && !path.startsWith('//') ? at(path) : BASE, location.origin).href;
	e.waitUntil(
		self.clients.matchAll({ type: 'window' }).then(async (all) => {
			const open = all[0];
			if (!open) return void (await self.clients.openWindow(url));
			await open.navigate(url).catch(() => undefined);
			await open.focus();
		})
	);
});
