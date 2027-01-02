/** Известия на това устройство (RG-80). Искат https и service worker; на iPhone — икона на началния екран. */
import { api } from './remote.ts';

export type PushState = 'on' | 'off' | 'denied' | 'ios' | 'none';
const ready = async () => (await navigator.serviceWorker.ready).pushManager;

export async function pushState(): Promise<PushState> {
	const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
	const installed = matchMedia('(display-mode: standalone)').matches;
	if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios && !installed && isSecureContext ? 'ios' : 'none';
	if (Notification.permission === 'denied') return 'denied';
	if (!(await navigator.serviceWorker.getRegistration())) return 'none';
	// Без разрешение няма и абонамент: не се пита излишно (в WebKit под Linux въпросът увисва).
	if (Notification.permission !== 'granted') return 'off';
	return (await (await ready()).getSubscription()) ? 'on' : 'off';
}

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !a || (a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]));
/** hello: сървърът праща веднага едно известие, за да се види, че работи. */
async function tell(s: PushSubscription, hello = false) {
	const j = s.toJSON();
	await api('POST', 'me/push', { sub: { endpoint: j.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth }, hello });
}
export async function pushOn(key: string): Promise<PushState> {
	if ((await Notification.requestPermission()) !== 'granted') return 'denied';
	const m = await ready();
	// Сървър, сложен наново, има друг ключ: старият абонамент не важи при него.
	const old = await m.getSubscription();
	if (old && !same(old.options?.applicationServerKey, bytes(key))) await old.unsubscribe();
	await tell(await m.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }), true);
	return 'on';
}
/** Включено на устройството, но записано на друг профил или забравено от сървъра: записва се на този, който е влязъл. */
export async function pushBind(): Promise<void> {
	const s = await (await ready()).getSubscription();
	if (s) await tell(s);
}
export async function pushOff(): Promise<PushState> {
	// Без service worker и без разрешение няма и абонамент, а въпросът за него би чакал безкрайно.
	const may = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && Notification.permission === 'granted';
	const s = may && (await navigator.serviceWorker.getRegistration()) ? await (await ready())?.getSubscription() : null;
	if (s) {
		const told = await api('POST', 'me/unpush', { endpoint: s.endpoint }).then(() => null, (e: Error) => e);
		await s.unsubscribe();
		if (told) throw told;
	}
	return 'off';
}
