/**
 * Нова версия (RG-112). Сървърът пита веднъж на ден и щом някой, който управлява, отвори Domovapp (RG-167), и казва на този, който управлява. Сам не може да инсталира: оставя бележка,
 * а частта с права (server/host.ts) я намира. Тя слага само последното издание на Domovapp, каквото и да пише в бележката.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { Store } from './db.ts';
import { TASK, updating } from './place.ts';
import { getRelease, installerName, newer, type Note, type Release } from './release.ts';
import { say } from './texts.ts';
import type { State } from './upgrade.ts';

/** installed: от инсталатор и може да се обнови оттук; docker и code: казва се как. */
export type Way = 'installed' | 'docker' | 'code';
export interface View {
	version: string;
	way: Way;
	next: { version: string; notes: Note[] } | null;
	/** Кога последно е питано и успяло ли е. */
	checked: string | null;
	offline: boolean;
	auto: boolean;
	/** Обновява се в момента. */
	busy: boolean;
	/** Отворена е „Проба от телефон“, а инсталаторът на Windows я затваря. */
	trial: boolean;
	state: { step: State['step'] | 'asked'; from: string; to: string; at: string; percent?: number; error?: string; down?: boolean } | null;
}

const DAY = 864e5;
/** Толкова се чака, преди да се обнови само: лошо издание се вижда и се спира дотогава. */
const RIPE = 3 * DAY;
const files = { wish: updating.wish, state: updating.state };

export interface Options {
	version: string;
	way: Way;
	store: Store;
	/** Къде са изданията; null: не се пита. */
	url?: string | null;
	trial?: boolean;
	/** За тестовете. */
	files?: typeof files;
	kick?: () => boolean;
	now?: () => number;
}

/** На Mac и Linux бележката се намира сама, на Windows сървърът пуска задачата. */
const kickHere = () => process.platform !== 'win32' || spawnSync('schtasks', ['/run', '/tn', TASK], { windowsHide: true }).status === 0;

export function createUpdates(o: Options) {
	const at = o.files ?? files;
	const now = o.now ?? Date.now;
	const kick = o.kick ?? kickHere;
	let last: Release | null = null;
	let checked: string | null = null;
	let offline = false;
	let tried = 0;
	let running: Promise<void> | null = null;

	const next = () => (last && newer(last.version, o.version) && (o.way !== 'installed' || last.files[installerName() ?? '']) ? last : null);
	const read = (): State | null => {
		try {
			return JSON.parse(readFileSync(at.state, 'utf8')) as State;
		} catch {
			return null;
		}
	};
	const auto = () => o.way === 'installed' && !!o.store.setting<boolean>('updateAuto');

	/** Двама, които питат едновременно, чакат един и същ отговор. */
	const check = (): Promise<void> => (running ??= fetchLast().finally(() => (running = null)));
	async function fetchLast(): Promise<void> {
		if (o.url === null) return;
		tried = now();
		try {
			last = await getRelease(o.url || undefined);
			checked = new Date(now()).toISOString();
			offline = false;
		} catch {
			offline = true;
		}
	}

	function view(): View {
		const n = next();
		let s: View['state'] = null;
		let busy = false;
		if (o.way === 'installed') {
			const wish = existsSync(at.wish) ? statSync(at.wish).mtimeMs : 0;
			const real = read();
			if (real) {
				const { step, from, to, at: when, percent, error, down } = real;
				s = { step, from, to, at: when, percent, error, down };
				// Свалянето пише на всеки 5%; спряло от половин час е прекъснато и може да се пусне пак.
				busy = (step === 'load' || step === 'install' || step === 'back') && now() - Date.parse(when) < 30 * 60_000;
			}
			if (wish && !busy && !(real && Date.parse(real.at) >= wish - 1000)) {
				const late = now() - wish > 2 * 60_000;
				s = { step: late ? 'failed' : 'asked', from: o.version, to: n?.version ?? '', at: new Date(wish).toISOString(), ...(late ? { error: say.update.notStarted } : {}) };
				busy = !late;
			}
			if (s && !busy) {
				// Казва се, докато има значение: успехът — седмица, а неуспехът — докато тази версия още предстои.
				const show = s.step === 'done' ? s.to === o.version && s.from !== s.to && now() - Date.parse(s.at) < 7 * DAY : s.step === 'failed' && s.to !== o.version && (!n || n.version === s.to || !s.to);
				if (!show) s = null;
			}
		}
		return { version: o.version, way: o.way, next: n ? { version: n.version, notes: n.notes.filter((x) => newer(x.version, o.version)) } : null, checked, offline, auto: auto(), busy, trial: !!o.trial, state: s };
	}

	/** Причината, ако не може. */
	function begin(): string | null {
		if (o.way !== 'installed') return say.update.notHere;
		if (view().busy) return null;
		if (!next()) return say.update.none;
		writeFileSync(at.wish, '');
		if (kick()) return null;
		rmSync(at.wish, { force: true });
		return say.update.notStarted;
	}

	return {
		check,
		view,
		begin,
		/** Отворено приложение или „Опитай пак“: най-много веднъж на 15 секунди. */
		async ask() {
			if (running || now() - tried > 15_000) await check();
		},
		setAuto: (on: boolean) => o.store.set('updateAuto', on),
		/** На половин час. lastUse: кога някой последно е записал нещо. Връща версията, ако е пуснато само. */
		async tick(lastUse: number): Promise<string | null> {
			// Малко под часа и деня, за да не се изпуска проверката на половин час.
			if (now() - tried > (offline ? DAY / 25 : DAY * 0.99)) await check();
			const n = next();
			const s = read();
			if (!n || !auto() || new Date(now()).getHours() !== 4 || now() - lastUse < 30 * 60_000) return null;
			if (!(now() - Date.parse(n.at) > RIPE) || (s?.step === 'failed' && s.to === n.version)) return null;
			return !view().busy && begin() === null ? n.version : null;
		},
		/** На Windows бележка, останала от спрян ток, трябва да се пусне пак; на Mac и Linux системата я намира сама. */
		resume() {
			if (o.way === 'installed' && existsSync(at.wish)) kick();
		}
	};
}
export type Updates = ReturnType<typeof createUpdates>;
