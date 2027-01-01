/**
 * Domovapp като приложение на устройството, без магазин: Chrome и Edge дават бутон, а iPhone иска три натискания от човека.
 * Събитието идва рано и само веднъж, затова се хваща още при зареждането на приложението.
 */
interface InstallEvent extends Event {
	prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
export type Way = 'button' | 'iphone' | 'android' | 'inapp' | 'insecure' | 'installed' | 'none';

const LATER = 'domovapp.install';
let event = $state.raw<InstallEvent | null>(null);
let installed = $state(false);
if (typeof window !== 'undefined') {
	addEventListener('beforeinstallprompt', (e) => {
		e.preventDefault();
		event = e as InstallEvent;
	});
	addEventListener('appinstalled', () => {
		event = null;
		installed = true;
	});
}

/** Как се инсталира точно тук. a и touch са за тестовете; safe: страницата е от https. */
export function wayFor(a: string, touch: number, standalone: boolean, canPrompt: boolean, safe = true): Way {
	if (standalone) return 'installed';
	if (canPrompt) return 'button';
	const ios = /iPhone|iPad|iPod/.test(a) || (/Macintosh/.test(a) && touch > 1);
	const android = /Android/.test(a);
	// Viber, Facebook и подобни отварят връзките в свой прозорец; оттам не може.
	if ((ios || android) && /FBAN|FBAV|FB_IAB|Instagram|Viber|Line\/|; wv\)/.test(a)) return 'inapp';
	// Chrome на Android не инсталира от адрес без https, затова менюто му няма такава команда.
	return ios ? 'iphone' : android ? (safe ? 'android' : 'insecure') : 'none';
}

/** Иконата на съседа на iPhone отваря неговия профил: манифестът е от сървъра и идва с входа. Връща обичайния. */
export function ownIcon(): () => void {
	const l = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
	if (!l) return () => undefined;
	const usual = l.href;
	l.crossOrigin = 'use-credentials';
	l.href = '/api/manifest';
	return () => {
		l.crossOrigin = null;
		l.href = usual;
	};
}
export const install = {
	get way(): Way {
		const alone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
		return wayFor(navigator.userAgent, navigator.maxTouchPoints, alone, !!event, isSecureContext);
	},
	/** Отворено от иконата на iPhone: чужд адрес излиза там в отделен прозорец, а входът в Safari не важи. */
	get iosApp(): boolean {
		return this.way === 'installed' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
	},
	/** Отказано е с „По-късно“ преди по-малко от месец. */
	get rested(): boolean {
		try {
			return Date.now() - Number(localStorage.getItem(LATER) ?? 0) < 30 * 864e5;
		} catch {
			// Без място или частен режим: просто се предлага.
			return false;
		}
	},
	/** Предлага ли се сега инсталиране на телефон: тогава другите въпроси чакат. */
	get offered(): boolean {
		const w = this.way;
		return (w === 'iphone' || w === 'android' || (w === 'button' && /Android/.test(navigator.userAgent))) && !this.rested;
	},
	later() {
		try {
			localStorage.setItem(LATER, String(Date.now()));
		} catch {
			// виж горе
		}
	},
	/** Току-що инсталирано от бутона. */
	get done(): boolean {
		return installed;
	},
	async ask(): Promise<boolean> {
		const e = event;
		if (!e) return false;
		// Браузърът позволява въпроса само веднъж.
		event = null;
		return (await e.prompt()).outcome === 'accepted';
	}
};

/** Числото върху иконата на инсталираното приложение (RG-162). Където го няма или не е разрешено, не става нищо. */
export function iconBadge(n: number): void {
	const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
	void (n ? nav.setAppBadge?.(n) : nav.clearAppBadge?.())?.catch(() => undefined);
}
