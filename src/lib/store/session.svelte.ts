/** Кой е влязъл в Domovapp Server. */
import { api, SERVER, type Me } from './remote.ts';
import { role } from './role.svelte.ts';

class Session {
	/** Докато не се знае кой е, не се показва нищо. В Personal няма вход. */
	ready = $state(!SERVER);
	setup = $state(false);
	me = $state.raw<Me | null>(null);
	error = $state('');

	async load(): Promise<void> {
		try {
			this.take(await api<{ setup?: boolean; user?: Me }>('GET', 'session'));
			this.error = '';
		} catch (e) {
			this.error = (e as Error).message;
		}
		this.ready = true;
	}
	take(r: { setup?: boolean; user?: Me }) {
		this.setup = !!r.setup;
		this.me = r.user ?? null;
	}
	async out(): Promise<void> {
		await api('POST', 'logout').catch(() => undefined);
		this.gone();
	}
	gone() {
		role.admin = false;
		this.me = null;
	}
	/** Има ли превключвател „Администратор“: в Personal винаги, на сървъра — само за техническия профил. */
	get mayAdmin() {
		return !SERVER || !!this.me?.admin;
	}
}
export const session = new Session();
