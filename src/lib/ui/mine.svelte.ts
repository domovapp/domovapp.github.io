import { api } from '../store/remote.ts';
import { session } from '../store/session.svelte.ts';
import { news } from './news.svelte.ts';
import type { View } from './version.ts';

const read = (k: string) => {
	try {
		return localStorage.getItem(k);
	} catch {
		return null;
	}
};
const write = (k: string, v: string) => {
	try {
		localStorage.setItem(k, v);
	} catch {
		// Без запазване пак ще попита при следващото отваряне.
	}
};
/** Какво човекът вече е видял на това устройство. */
const SEEN = { version: 'domovapp-later', second: 'domovapp-later-second', phone: 'domovapp-seen-phone', tries: 'domovapp-seen-tries' };
const MONTH = 30 * 864e5;

/** Профилът на влезлия: какво го чака зад кръгчето горе вдясно (RG-162, RG-166). Едно и също за кръгчето, менюто и съобщенията. */
export const mine = new (class {
	/** Отвореното прозорче. */
	panel = $state<'' | 'password' | 'second'>('');

	/** Излязла е нова версия (RG-112): казва се веднъж за всяка, после остава значката до „Версия“. */
	#laterVersion = $state(read(SEEN.version));
	next = $derived(news.view?.next ?? null);
	failed = $derived(!!session.me?.admin && !!this.next && news.view?.state?.step === 'failed' && news.view.state.to === this.next.version);
	/** Който не може да обнови, я вижда само докато я прочете или отложи. */
	tell = $derived(!!this.next && (!!session.me?.admin || this.next.version !== this.#laterVersion));
	fresh = $derived(!!this.next && this.next.version !== this.#laterVersion);
	laterVersion() {
		this.#laterVersion = this.next?.version ?? '';
		write(SEEN.version, this.#laterVersion);
	}

	/** Който вижда данните на всички, се подканя да включи втора защита. След „По-късно“ остава значката, а месец по-късно се пита пак. */
	#laterSecond = $state(Number(read(SEEN.second) ?? 0));
	unprotected = $derived(!!session.me?.manages && !session.me.second);
	remind = $derived(this.unprotected && Date.now() - this.#laterSecond > MONTH);
	laterSecond() {
		write(SEEN.second, String((this.#laterSecond = Date.now())));
	}

	/** Без адрес с https телефоните не влизат. Казва се, докато човекът отвори „На телефона“, и пак, ако адрес е имало и е спрял. */
	#seenPhone = $state(read(SEEN.phone) === 'none');
	noAddress = $derived(!!session.me?.admin && !session.url?.startsWith('https://') && globalThis.location?.protocol !== 'https:');
	phone = $derived(this.noAddress && !this.#seenPhone);
	sawPhone(at: boolean) {
		if (!session.me?.admin) return;
		if (!this.noAddress) write(SEEN.phone, (this.#seenPhone = false) || 'has');
		else if (at) write(SEEN.phone, (this.#seenPhone = true) && 'none');
	}

	/** Чужди опити за вход (RG-163): от три нагоре, а при вярна парола — и един. */
	#seenTries = $state(read(SEEN.tries) ?? '');
	tries = $state.raw<{ tries: number; code: number; last: string | null }>({ tries: 0, code: 0, last: null });
	strange = $derived(!!this.tries.last && (this.tries.code > 0 || this.tries.tries > 2) && this.tries.last > this.#seenTries);
	known() {
		write(SEEN.tries, (this.#seenTries = this.tries.last ?? ''));
	}
	forget() {
		this.tries = { tries: 0, code: 0, last: null };
	}

	/** Колко неща чакат зад кръгчето и има ли сред тях опасно. */
	waits = $derived([this.phone, this.failed || this.tell, this.strange, this.unprotected].filter(Boolean).length);
	bad = $derived(this.failed || this.strange);

	#asked = 0;
	#opened = 0;
	/** Какво е станало, докато човекът работи: от запазеното на сървъра. */
	look(minutes = 5) {
		if (!session.me?.manages || document.hidden || Date.now() - this.#asked < minutes * 60_000) return;
		this.#asked = Date.now();
		void api<View>('GET', 'update').then((v) => (news.view = v), () => undefined);
		void api<typeof this.tries>('GET', 'alerts').then((x) => (this.tries = x), () => undefined);
	}
	/** Отворено приложение: сървърът сам пита за нова версия (RG-167). Връщането в него след десет минути също е отваряне. */
	open(minutes = 0) {
		if (!session.me?.manages || document.hidden || Date.now() - this.#opened < minutes * 60_000) return;
		this.#opened = Date.now();
		this.look(0);
		void api<View>('POST', 'update/open').then((v) => (news.view = v), () => undefined);
	}
})();
