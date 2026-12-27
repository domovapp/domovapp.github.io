/** Отговорите, които съседът получава от сървъра, направени тук за демото (RG-168): същото ядро, без сървър. */
import { fileKey } from '../core/files.ts';
import { addMonths, isMonth, monthOf, todayIso } from '../core/months.ts';
import { apply, check, newId, replay, type Op } from '../core/ops.ts';
import { voteId } from '../core/polls.ts';
import { monthReport } from '../core/report.ts';
import { residentView, type AskData } from '../core/resident.ts';
import { summaryTable } from '../core/table.ts';
import { unitAt } from '../core/timeline.ts';
import type { Book, Choice, FileRef, Issue } from '../core/types.ts';
import { demo, DEMO, type Demo } from '../store/demo.ts';
import { attach, detach } from '../store/people.ts';
import { t } from '../texts/index.ts';
import { FILES, SEATS } from './house.ts';

/** Чий екран се гледа: номерът на апартамента е в адреса. */
function seat(book: Book) {
	const no = new URLSearchParams(location.search).get('demo');
	const u = book.units.find((x) => x.number === no) ?? book.units.find((x) => x.number === SEATS.owes)!;
	const units = book.units.filter((x) => x.owner === u.owner).map((x) => x.id);
	return { units, owned: u.number === SEATS.tenant ? [] : units, me: `demo-${u.number}` };
}
const open = (d: Demo) => attach(replay(d.rec.entries), d.rec.people)!;
function view(d: Demo) {
	const book = open(d);
	const s = seat(book);
	return { ...residentView(book, s.units, todayIso(), s.owned, s.me), owned: s.owned, asks: d.asks.filter((a) => s.units.includes(a.unit)) };
}
function write(d: Demo, op: Op, text: string) {
	const book = replay(d.rec.entries);
	const err = check(book, op, todayIso());
	if (err) throw new Error(err);
	apply(book, op);
	const { items, people } = detach([{ op, text }], d.rec.people);
	const at = new Date().toISOString();
	d.rec = { ...d.rec, people, updatedAt: at, rev: (d.rec.rev ?? 0) + 1, entries: [...d.rec.entries, { n: d.rec.entries.length + 1, at, text, op: items[0].op }] };
}

export async function answer(method: string, path: string, body?: unknown): Promise<unknown> {
	const d = await demo();
	const [where, q = ''] = path.split('?');
	const b = (body ?? {}) as Record<string, unknown>;
	const today = todayIso();
	switch (`${method} ${where}`) {
		case 'GET home':
			return { books: [{ id: DEMO, name: d.rec.name }], noticed: true, mail: false, email: null, phone: null, push: '', mailWorks: false };
		case `GET home/${DEMO}`:
			return view(d);
		case `GET home/${DEMO}/report`: {
			const book = open(d);
			const m = new URLSearchParams(q).get('m') ?? '';
			return monthReport(book, isMonth(m) && m >= book.settings.startMonth && m <= monthOf(today) ? m : addMonths(monthOf(today), -1));
		}
		case `GET home/${DEMO}/year`:
			return summaryTable(open(d), Number(new URLSearchParams(q).get('y')) || Number(today.slice(0, 4)));
		case `POST home/${DEMO}/vote`: {
			const [pollId, unitId] = [String(b.poll), String(b.unit)];
			write(d, { t: 'put', c: 'votes', r: { id: voteId(pollId, unitId), pollId, unitId, choice: b.choice as Choice, date: today } }, t.demo.voted);
			return view(d);
		}
		case `POST home/${DEMO}/issue`: {
			const s = seat(open(d));
			const r: Issue = { id: newId('i'), date: today, title: String(b.title ?? ''), text: String(b.text ?? '') || undefined, unitId: s.units.includes(String(b.unit)) ? String(b.unit) : s.units[0], from: s.me, files: (b.files ?? []) as FileRef[], state: 'new', steps: [] };
			write(d, { t: 'put', c: 'issues', r }, t.demo.issue(r.title));
			return view(d);
		}
		case `POST home/${DEMO}/details`: {
			const unit = open(d).units.find((u) => u.id === b.unit)!;
			const now = unitAt(unit, monthOf(today));
			const data: AskData = {};
			for (const k of ['residents', 'kidsUnder6', 'pets'] as const) if (b[k] !== undefined && Number(b[k]) !== now[k]) data[k] = Number(b[k]);
			for (const k of ['phone', 'email', 'note'] as const) if (b[k]) data[k] = String(b[k]);
			d.asks = [{ id: Date.now(), unit: unit.id, data, state: 'wait', at: new Date().toISOString() }, ...d.asks.filter((a) => a.unit !== unit.id)];
			return view(d);
		}
		default:
			throw new Error(t.login.offline);
	}
}

/** Файловете на демото: готовите идват от сайта, а добавените са в паметта. */
export const demoFiles = {
	async get(key: string): Promise<Blob | undefined> {
		const mine = (await demo()).files.get(key);
		if (mine) return mine;
		const f = Object.values(FILES).find((x) => fileKey(x) === key);
		if (!f) return undefined;
		const { asset } = await import('$app/paths');
		const r = await fetch(asset(f.at)).catch(() => null);
		return r?.ok ? r.blob() : undefined;
	},
	put: async (key: string, blob: Blob) => void (await demo()).files.set(key, blob),
	keys: async () => [...Object.values(FILES).map(fileKey), ...(await demo()).files.keys()],
	drop: async (key: string) => void (await demo()).files.delete(key)
};
