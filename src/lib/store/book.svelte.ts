/** Текущата етажна собственост: дневник → книга → изчисления. */
import { unlock } from '../core/fix.ts';
import { summarize } from '../core/ledger.ts';
import { todayIso } from '../core/months.ts';
import { apply, check, portable, replay, type Entry, type Op } from '../core/ops.ts';
import type { Book } from '../core/types.ts';
import { archive } from './archive.svelte.ts';
import { dropUnused } from './files.ts';
import { DEMO } from './demo.ts';
import { log } from './log.ts';
import { attach, detach, extract } from './people.ts';
import { ApiError, remote, SERVER } from './remote.ts';
import { role } from './role.svelte.ts';
import { t } from '../texts/index.ts';
import { ConflictError, getBook, requestPersist, saveBook, setCurrentId, type StoredBook } from './db.ts';

class BookStore {
	rec = $state.raw<StoredBook | null>(null);
	loading = $state(true);
	/** Докато записва, екранът не приема нови натискания (двоен клик). */
	saving = $state(false);

	book = $derived<Book | null>(this.rec ? attach(replay(this.rec.entries), this.rec.people) : null);
	sum = $derived(this.book ? summarize(this.book) : null);
	/** Контрольорът само гледа: действията не му се показват, а сървърът и без това ги отказва (RG-109). */
	canEdit = $derived(this.rec?.role !== 'auditor');
	/** Измисленият вход: нищо от него не се пази (RG-168). */
	demo = $derived(this.rec?.id === DEMO);

	async load(id: string | null): Promise<boolean> {
		this.loading = true;
		let rec = id ? ((await getBook(id)) ?? null) : null;
		// Книги отпреди формат 4: контактите се изнасят от историята.
		if (rec && !rec.people) rec = await saveBook({ ...rec, ...extract(rec.entries) }, rec.rev ?? 0).catch(() => rec);
		this.rec = rec;
		this.loading = false;
		if (this.rec) {
			setCurrentId(this.rec.id);
			if (!SERVER) log('book', `Отворена книга „${this.rec.name}“, ${this.rec.entries.length} записа`);
			archive.load(this.rec);
		}
		return !!this.rec;
	}

	/** Презарежда отворената книга, ако друг раздел я е променил. */
	async refresh(id: string): Promise<void> {
		if (this.rec?.id !== id || this.saving) return;
		const fresh = await getBook(id);
		if (fresh && (fresh.rev ?? 0) > (this.rec?.rev ?? 0)) this.rec = fresh;
	}

	/** Първо записва, после показва. Връща текст на грешката или null. */
	private async save(next: StoredBook): Promise<string | null> {
		this.saving = true;
		try {
			this.rec = await saveBook(next, next.rev ?? 0);
			return null;
		} catch (e) {
			if (e instanceof ConflictError) {
				const fresh = await getBook(next.id).catch(() => undefined);
				if (!fresh) return 'Книгата вече я няма в този браузър (изтрита е в друг раздел).';
				this.rec = fresh;
				log('error', 'Сблъсък: книгата е променена в друг раздел, записът не е направен');
				return 'Книгата беше променена в друг раздел. Показани са новите данни. Проверете и запишете пак.';
			}
			log('error', `Неуспешен запис: ${(e as Error | null)?.name} ${(e as Error | null)?.message}`);
			const full = (e as Error | null)?.name === 'QuotaExceededError';
			return `Не е записано${full ? ': няма място в браузъра' : ''}. Изтеглете архив от „Настройки“ и опитайте пак.`;
		} finally {
			this.saving = false;
		}
	}

	/** Записва една или няколко операции. Връща текст на грешката или null. */
	async run(asked: Array<{ op: Op; text: string }>): Promise<string | null> {
		const items = asked.map((x) => ({ ...x, op: portable(x.op) }));
		if (!this.rec) return 'Няма отворена етажна собственост.';
		if (this.saving) return 'Изчакайте, предишният запис още не е готов.';
		if (SERVER) return this.send(items);
		let book = replay(this.rec.entries);
		const { items: clean, people } = detach(items, this.rec.people);
		const at = new Date().toISOString();
		const by = role.admin ? { by: 'admin' as const } : {};
		const added: Entry[] = [];
		let n = this.rec.entries.length;
		for (const { op, text } of role.admin && book ? unlock(book, clean, at, todayIso()) : clean) {
			const err = check(book, op, todayIso());
			if (err) {
				log('refused', `${text} — отказано: ${err}`);
				return err;
			}
			book = apply(book, op);
			added.push({ n: ++n, at, text, ...by, op });
		}
		const name = book?.settings.name ?? this.rec.name;
		const failed = await this.save({ ...this.rec, name, entries: [...this.rec.entries, ...added], people, updatedAt: at });
		if (!failed) {
			archive.write(this.rec);
			// Изтрит документ: и файлът му изчезва наистина.
			if (added.some((e) => e.op.t === 'del' || (e.op.t === 'put' && (e.op.c === 'docs' || e.op.c === 'issues')))) dropUnused(this.rec.id, replay(this.rec.entries)!).catch(() => undefined);
		}
		return failed;
	}

	/** Domovapp Server: сървърът проверява и записва, а тук само се добавя отговорът му. */
	private async send(items: Array<{ op: Op; text: string }>): Promise<string | null> {
		const rec = this.rec!;
		if (rec.role === 'auditor') return t.sync.readOnly;
		this.saving = true;
		try {
			const next = await remote.send(rec, items, role.admin);
			if (typeof next === 'string') return next;
			this.rec = next;
			return null;
		} catch (e) {
			// Друг човек е записал преди това: показваме неговото.
			if (e instanceof ApiError && e.status === 409) this.rec = (await getBook(rec.id).catch(() => undefined)) ?? rec;
			return (e as Error).message;
		} finally {
			this.saving = false;
		}
	}

	async markBackup() {
		if (!this.rec || SERVER) return;
		await this.save({ ...this.rec, lastBackup: new Date().toISOString(), backupEntries: this.rec.entries.length });
	}

	/** Нужно ли е напомняне за архив (EF-12). */
	needsBackup = $derived.by(() => {
		const r = this.rec;
		if (SERVER || !r || this.demo || r.entries.length <= 1 || archive.state === 'on') return false;
		if (!r.lastBackup) return true;
		const old = Date.now() - new Date(r.lastBackup).getTime() > 7 * 864e5;
		return old && (r.backupEntries ?? 0) < r.entries.length;
	});
}

export const store = new BookStore();

export async function createBook(id: string, name: string, entries: Entry[]): Promise<void> {
	const rec: StoredBook = { id, name, ...extract(entries), updatedAt: new Date().toISOString() };
	await saveBook(rec);
	setCurrentId(id);
	if (!SERVER) log('book', `Създадена книга „${name}“, ${entries.length} записа`);
	requestPersist();
}
