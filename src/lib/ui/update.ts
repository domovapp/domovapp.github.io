import { asset } from '$app/paths';
import { version } from '$app/env';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Минава на новата версия: новият service worker поема и страницата се презарежда. Каквото и да се обърка по пътя (спрял
 * интернет, спрян сървър, браузър, който бави смяната), страницата се презарежда и бутонът не остава без отговор.
 */
export async function applyUpdate(): Promise<void> {
	let gone = false;
	const reload = () => {
		if (gone) return;
		gone = true;
		location.reload();
	};
	const reg = await navigator.serviceWorker?.getRegistration();
	if (!reg) return reload();
	navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
	await Promise.race([reg.update().catch(() => {}), wait(15_000)]);
	const next = reg.waiting ?? reg.installing;
	if (!next) return reload();

	// Файловете се свалят; на бавен телефон може да отнеме време.
	for (let i = 0; next.state === 'installing' && i < 120; i++) await wait(500);
	// Браузърът понякога пропуска първото „поеми“, докато старият още довършва нещо.
	for (let i = 0; next.state === 'installed' && i < 6; i++) {
		next.postMessage('skip-waiting');
		await wait(1000);
	}
	// activated: друг раздел вече го е пуснал; redundant: файловете не са се свалили докрай.
	if (next.state === 'installed') await dropSaved();
	reload();
}

/**
 * Запазеното от старата версия се маха и страницата идва от сървъра. Самият service worker остава, защото с него си отива и
 * абонаментът за известия. Без връзка не се пипа нищо.
 */
async function dropSaved(): Promise<void> {
	// HEAD минава покрай запазеното и пита самия сървър.
	const online = await fetch(asset('manifest.webmanifest'), { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(8000) }).then((r) => r.ok, () => false);
	if (online) await caches.delete(`domovapp-${version}`).catch(() => false);
}

const KEY = 'domovapp-old';
/** Старото приложение не може да прочете книгата: минава на новото само, но веднъж, за да не се върти. */
export function forceUpdate(): void {
	try {
		if (Date.now() - Number(sessionStorage.getItem(KEY)) < 5 * 60_000) return;
		sessionStorage.setItem(KEY, String(Date.now()));
	} catch {
		return;
	}
	void applyUpdate();
}
