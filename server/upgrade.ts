/**
 * Обновяване на инсталирания сървър (RG-113, RG-114). Тук е само редът на стъпките, а какво значи „спри“ или „инсталирай“ на
 * Windows, Mac и Linux е в host.ts. Всяка стъпка първо се записва: ако токът спре, се продължава от нея.
 */
import { newer, type Release } from './release.ts';
import { say } from './texts.ts';

const w = say.update;

export interface State {
	/** load: сваля, сървърът работи; install: слага новата; back: връща предишната; done и failed: край. */
	step: 'load' | 'install' | 'back' | 'done' | 'failed';
	from: string;
	to: string;
	at: string;
	/** Колко е свалено, от 0 до 100. */
	percent?: number;
	/** Инсталаторите на новата и на предишната версия. */
	file?: string;
	old?: string;
	/** Копието на базата отпреди обновяването. */
	archive?: string;
	tries?: number;
	error?: string;
	/** Не тръгва нито новата, нито предишната. */
	down?: boolean;
	/** Къде е програмата; на Windows се обновява от копие. */
	app?: string;
}

export interface Machine {
	read(): State | null;
	write(s: State): void;
	/** Последното издание или определено. */
	release(version?: string): Promise<Release>;
	/** Сваля инсталатора на това издание и връща къде е; null: за този компютър няма. */
	load(r: Release, progress: (percent: number) => void): Promise<string | null>;
	/** Хвърля, ако мястото на диска няма да стигне. */
	room(): void;
	stop(): void;
	start(): void;
	/** Копие на цялата база при спрян сървър. */
	archive(): string;
	restore(file: string): void;
	/** Хвърля, ако инсталаторът каже, че не е станало. */
	install(file: string): void;
	/** Само на Windows: слага файловете на предишната версия от копието ѝ и пуска сървъра, без инсталатор. */
	files?(): void;
	/** Версията на файловете на диска. */
	onDisk(): string | null;
	/** Прекъснат от спрян ток инсталатор, чиято версия вече работи: оправя каквото е останало недовършено в системата. */
	settle(): void;
	/** Версията, която отговаря; чака до толкова секунди. want: чака точно нея. */
	alive(seconds: number, want?: string): Promise<string | null>;
	pause(seconds: number): Promise<void>;
	/** Накрая: какво вече не трябва. */
	tidy(s: State): void;
	log(text: string): void;
}

const now = () => new Date().toISOString();
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const unfinished = (s: State | null): s is State => s?.step === 'install' || s?.step === 'back';

/** Докато сървърът работи: има ли по-нова, стига ли мястото, сваля и проверява новата и предишната. Грешка тук не променя нищо. */
export async function prepare(m: Machine, from: string, app?: string): Promise<State> {
	const old = m.read();
	if (unfinished(old)) return old;
	let s: State = { step: 'load', from, to: '', at: now(), percent: 0, app };
	const save = (x: Partial<State>) => m.write((s = { ...s, ...x, at: now() }));
	try {
		save({});
		const next = await m.release();
		save({ to: next.version });
		if (!newer(next.version, from)) {
			save({ step: 'done', to: from, percent: undefined });
			return s;
		}
		m.room();
		const file = await m.load(next, (percent) => save({ percent }));
		if (!file) throw new Error(w.noFile(next.version));
		// Без предишната няма как да се върне назад, затова и тя се взема предварително.
		let back: string | null = null;
		try {
			back = await m.load(await m.release(from), () => {});
		} catch (e) {
			m.log(message(e));
		}
		if (!back) throw new Error(w.noBack(from));
		save({ step: 'install', percent: undefined, file, old: back, tries: 0 });
	} catch (e) {
		m.log(message(e));
		save({ step: 'failed', percent: undefined, error: message(e) });
	}
	return s;
}

/** Спира, прави копие, слага новата и проверява. Не тръгне ли, връща предишната заедно с данните. */
export async function apply(m: Machine): Promise<State | null> {
	const first = m.read();
	if (!unfinished(first)) return first;
	let s: State = first;
	const save = (x: Partial<State>) => {
		m.write((s = { ...s, ...x, at: now() }));
		m.log(`${s.step} ${s.from} → ${s.to}${s.error ? `: ${s.error}` : ''}`);
	};
	/**
	 * Отговаря и след десетина секунди още отговаря: версия, която пада скоро след пускането, не минава. Новата се чака по-кратко,
	 * защото дотогава сградата е без сървър, а инсталаторът вече я е чакал една минута.
	 */
	const steady = async (want: string) => (await m.alive(want === s.to ? 60 : 180, want)) === want && (await m.pause(10), await m.alive(10, want)) === want;
	const settle = () => {
		try {
			m.settle();
		} catch (e) {
			m.log(message(e));
		}
	};
	const end = (x: Partial<State>) => {
		save(x);
		m.tidy(s);
		return s;
	};

	let refused = false;
	if (s.step === 'install') {
		// tries > 0: предишният опит е прекъснат, например от спрян ток. Първо гледаме какво работи.
		const running = s.tries ? await m.alive(60) : s.from;
		if (running === s.to) {
			settle();
			if (await steady(s.to)) return end({ step: 'done', error: undefined });
		}
		let error = w.interrupted;
		if ((s.tries ?? 0) < 2) {
			// Щом предишната работи, след старото копие може да е записано още нещо: копието се прави наново.
			save({ tries: (s.tries ?? 0) + 1, ...(running === s.from ? { archive: undefined } : {}) });
			try {
				m.stop();
				if (!s.archive) save({ archive: m.archive() });
			} catch (e) {
				// Без копие не се пипа нищо.
				m.log(message(e));
				let up = false;
				try {
					m.start();
					up = (await m.alive(180, s.from)) === s.from;
				} catch (x) {
					m.log(message(x));
				}
				return end({ step: 'failed', error: w.noArchive, down: up ? undefined : true });
			}
			try {
				m.install(s.file!);
				if (await steady(s.to)) return end({ step: 'done', error: undefined });
				error = w.silent(s.to);
			} catch (e) {
				m.log(message(e));
				// На Mac инсталаторът се оплаква и когато е сложил файловете, но сървърът не е тръгнал.
				refused = m.onDisk() === s.from;
				error = refused ? w.refused : w.silent(s.to);
			}
		}
		save({ step: 'back', error, tries: 0 });
	}

	// Прекъснато връщане: след включването на компютъра предишната може вече да работи.
	let wait = first.step === 'back' ? 60 : 5;
	let ok = false;
	// Откаже ли и старият инсталатор, файловете се връщат от копието: прекъснат инсталатор може вече да ги е изтрил.
	const old = () => m.install(s.old!);
	const ways = m.files ? [old, () => m.files!(), old] : [old, old];
	// Прекъснатите от спрян ток опити не се броят за неуспех, но и те имат край.
	for (let failed = 0; failed < ways.length && (s.tries ?? 0) < 10; failed++) {
		// Щом предишната работи, хората записват в нея: нито базата, нито файловете се пипат повече.
		if ((await m.alive(wait)) === s.from) {
			if (first.step === 'back') settle();
			if ((ok = await steady(s.from))) break;
		}
		wait = 5;
		save({ tries: (s.tries ?? 0) + 1 });
		try {
			m.stop();
			if (s.archive) m.restore(s.archive);
			// Инсталаторът е отказал и файловете са същите: стига да се пусне пак.
			if (refused) {
				refused = false;
				try {
					m.start();
					ok = await steady(s.from);
				} catch (e) {
					m.log(message(e));
				}
				if (ok) break;
				m.stop();
			}
			ways[failed]();
			if ((ok = await steady(s.from))) break;
		} catch (e) {
			m.log(message(e));
		}
	}
	return end({ step: 'failed', down: ok ? undefined : true });
}
