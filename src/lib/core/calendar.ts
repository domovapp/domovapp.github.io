/**
 * Събитие за календара (RG-137): файл .ics за Apple и другите и връзка за Google.
 * Часът е българският и се записва в UTC, за да е верен и на телефон с друга часова зона.
 */
export interface CalEvent {
	/** Същият номер значи същото събитие: повторното добавяне го обновява, вместо да го повтори. */
	uid: string;
	title: string;
	/** ГГГГ-ММ-ДД. */
	day: string;
	/** ЧЧ:ММ; без час е за целия ден. */
	at?: string;
	minutes?: number;
	place?: string;
	text?: string;
}
const ZONE = 'Europe/Sofia';

/** Българският ден и час като момент. */
export function sofia(day: string, at: string): Date {
	const guess = new Date(`${day}T${at}:00Z`);
	const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(guess).map((p) => [p.type, p.value]));
	const shown = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
	return new Date(guess.getTime() - (shown - guess.getTime()));
}
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
const flat = (day: string) => day.replaceAll('-', '');
const next = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
const span = (e: CalEvent): [string, string] => {
	if (!e.at) return [flat(e.day), flat(next(e.day))];
	const from = sofia(e.day, e.at);
	return [utc(from), utc(new Date(from.getTime() + (e.minutes ?? 60) * 60_000))];
};

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
/** Редът е до 75 байта; кирилицата е по два и буква не се разкъсва. */
function fold(line: string): string {
	const out: string[] = [];
	let part = '';
	let size = 0;
	for (const c of line) {
		const n = new TextEncoder().encode(c).length;
		if (size + n > 73) {
			out.push(part);
			part = '';
			size = 1;
		}
		part += c;
		size += n;
	}
	return [...out, part].join('\r\n ');
}

export function ics(e: CalEvent, stamp = new Date()): string {
	const [from, to] = span(e);
	const day = e.at ? '' : ';VALUE=DATE';
	return [
		'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Domovapp//BG', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
		`UID:${e.uid}@domovapp`, `DTSTAMP:${utc(stamp)}`, `DTSTART${day}:${from}`, `DTEND${day}:${to}`, `SUMMARY:${esc(e.title)}`,
		...(e.place ? [`LOCATION:${esc(e.place)}`] : []),
		...(e.text ? [`DESCRIPTION:${esc(e.text)}`] : []),
		...(e.at ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(e.title)}`, 'TRIGGER:-PT2H', 'END:VALARM'] : []),
		'END:VEVENT', 'END:VCALENDAR'
	].map(fold).join('\r\n') + '\r\n';
}
export function googleLink(e: CalEvent): string {
	const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: span(e).join('/'), ctz: ZONE });
	if (e.place) q.set('location', e.place);
	if (e.text) q.set('details', e.text.slice(0, 1000));
	return `https://calendar.google.com/calendar/render?${q}`;
}
