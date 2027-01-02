/** Кой е влязъл в Domovapp Server. */
import { pushOff } from './push.ts';
import { api, ApiError, SERVER, type Me } from './remote.ts';
import { role } from './role.svelte.ts';

class Session {
	/** Докато не се знае кой е, не се показва нищо. В Personal няма вход. */
	ready = $state(!SERVER);
	setup = $state(false);
	/** Може ли сървърът да праща имейли — казва дали да се предлага вход с имейл. */
	mail = $state(false);
	me = $state.raw<Me | null>(null);
	/** Адресът на сървъра отвън; знае го само който управлява. null: отваря се само наблизо. */
	url = $state<string | null>(null);
	error = $state('');
	/** Сървърът не отговаря (спрян е или няма интернет): не значи, че човекът е излязъл (RG-115). */
	down = $state(false);
	/** Отворена е връзка или код, който чака потвърждение: човекът остава на входа, дори да е влязъл. */
	opening = $state(false);

	async load(): Promise<void> {
		try {
			this.take(await api<{ setup?: boolean; user?: Me; mail?: boolean; url?: string | null }>('GET', 'session'));
			this.error = '';
			this.down = false;
		} catch (e) {
			this.error = (e as Error).message;
			// Който вече е вътре, остава вътре; другите чакат сървъра, вместо да им се иска парола.
			this.down = !this.me && e instanceof ApiError && (e.status === 0 || e.status >= 500);
		}
		this.ready = true;
	}
	take(r: { setup?: boolean; user?: Me; mail?: boolean; url?: string | null }) {
		this.setup = !!r.setup;
		if (r.mail !== undefined) this.mail = r.mail;
		if (r.url !== undefined) this.url = r.url;
		this.me = r.user ?? null;
	}
	async out(): Promise<void> {
		// Известията на излезлия профил не бива да идват на това устройство, а следващият ги включва за себе си (RG-177).
		// Излизането не чака нито браузър, нито мрежа, които не отговарят.
		await Promise.race([pushOff().catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
		await api('POST', 'logout').catch(() => undefined);
		// Започнат преглед на файл има имена и телефони: следващият на този компютър не бива да ги види.
		for (const k of Object.keys(sessionStorage)) if (k.startsWith('domovapp-vnasyane-')) sessionStorage.removeItem(k);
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
