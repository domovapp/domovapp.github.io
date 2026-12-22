/** Известия на това устройство (RG-80). Искат https и service worker; на iPhone — икона на началния екран. */
import { api } from '../store/remote.ts';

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
export async function pushOn(key: string): Promise<PushState> {
	if ((await Notification.requestPermission()) !== 'granted') return 'denied';
	const s = await (await ready()).subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
	const j = s.toJSON();
	await api('POST', 'me/push', { sub: { endpoint: j.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth } });
	return 'on';
}
export async function pushOff(): Promise<PushState> {
	const s = await (await ready()).getSubscription();
	if (s) {
		await api('POST', 'me/unpush', { endpoint: s.endpoint });
		await s.unsubscribe();
	}
	return 'off';
}
