/**
 * Отваряне на базата в браузъра. Safari понякога губи връзката с нея при смяна на страница: отварянето се проваля
 * или изобщо не отговаря. Опитва се пак, вместо сградата да изглежда изчезнала.
 */
import { t } from '../texts/index.ts';

const TRIES = 3;
const WAIT = 3000;

function once(name: string, upgrade: (db: IDBDatabase) => void): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		let late = false;
		const timer = setTimeout(() => {
			late = true;
			reject(new Error(t.place.silent));
		}, WAIT);
		const req = indexedDB.open(name, 1);
		req.onupgradeneeded = () => upgrade(req.result);
		req.onsuccess = () => {
			clearTimeout(timer);
			// Отговорило е след отказа: вече се ползва друга връзка.
			if (late) req.result.close();
			else resolve(req.result);
		};
		req.onerror = () => {
			clearTimeout(timer);
			reject(req.error);
		};
	});
}
export async function openDb(name: string, upgrade: (db: IDBDatabase) => void): Promise<IDBDatabase> {
	for (let i = 1; ; i++) {
		try {
			return await once(name, upgrade);
		} catch (e) {
			if (i === TRIES) throw e;
			await new Promise((ok) => setTimeout(ok, 150 * i));
		}
	}
}

/** Едно действие в една транзакция. Прекъснато четене се повтаря веднъж; записът — не, за да не стане двоен. */
export async function inStore<T>(open: () => Promise<IDBDatabase>, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const go = async () => {
		const db = await open();
		return new Promise<T>((resolve, reject) => {
			const x = db.transaction(store, mode);
			const req = fn(x.objectStore(store));
			x.oncomplete = () => resolve(req.result);
			// Пълен диск и загубена връзка идват само като „abort“.
			x.onabort = x.onerror = () => reject(x.error ?? new Error(t.place.cut));
		}).finally(() => db.close());
	};
	if (mode !== 'readonly') return go();
	return go().catch(go);
}
