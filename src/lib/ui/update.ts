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
		// Докато новата страница не е дошла, тази още работи: увиснало зареждане се пуска пак.
		setInterval(() => location.reload(), 10_000);
	};
	const reg = await navigator.serviceWorker?.getRegistration();
	if (!reg) return reload();
	const sw = navigator.serviceWorker;
	// Презареждане, докато новият още поема, понякога увисва.
	const taken = async () => {
		for (let i = 0; sw.controller?.state !== 'activated' && i < 30; i++) await wait(100);
		reload();
	};
	sw.addEventListener('controllerchange', () => void taken(), { once: true });
	await Promise.race([reg.update().catch(() => {}), wait(15_000)]);
	// Първо тази, която се сваля: чакащата може да е по-старо издание, което телефонът е пропуснал.
	const next = reg.installing ?? reg.waiting;
	if (!next) return reload();

	// Файловете се свалят; на бавен телефон може да отнеме време.
	for (let i = 0; next.state === 'installing' && i < 120; i++) await wait(500);
	// Браузърът понякога пропуска първото „поеми“, докато старият още довършва нещо.
	for (let i = 0; next.state === 'installed' && i < 6; i++) {
		next.postMessage('skip-waiting');
		await wait(1000);
	}
	for (let i = 0; next.state === 'activating' && i < 50; i++) await wait(100);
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
