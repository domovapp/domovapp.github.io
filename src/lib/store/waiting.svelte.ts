/** Какво чака домоуправителя на сървъра: искания от съседи и сметки от пощата. Другото се вижда от самата книга (RG-162). */
import { api, SERVER } from './remote.ts';

class Waiting {
	asks = $state(0);
	bills = $state(0);
	private id = '';
	private at = 0;

	async load(id: string | undefined): Promise<void> {
		if (!SERVER || !id) return;
		if (id !== this.id) {
			this.asks = this.bills = 0;
			this.at = 0;
		}
		if (Date.now() - this.at < 2000) return;
		this.id = id;
		this.at = Date.now();
		const r = await api<{ asks: number; bills: number }>('GET', `books/${encodeURIComponent(id)}/waiting`).catch(() => null);
		if (!r || id !== this.id) return;
		this.asks = r.asks;
		this.bills = r.bills;
	}
}
export const waitingFor = new Waiting();
