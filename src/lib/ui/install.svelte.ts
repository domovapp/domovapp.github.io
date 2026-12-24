/**
 * Domovapp като приложение на устройството, без магазин: Chrome и Edge дават бутон, а iPhone иска три натискания от човека.
 * Събитието идва рано и само веднъж, затова се хваща още при зареждането на приложението.
 */
interface InstallEvent extends Event {
	prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
export type Way = 'button' | 'iphone' | 'android' | 'inapp' | 'insecure' | 'installed' | 'none';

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

export const install = {
	get way(): Way {
		const alone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
		return wayFor(navigator.userAgent, navigator.maxTouchPoints, alone, !!event, isSecureContext);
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
