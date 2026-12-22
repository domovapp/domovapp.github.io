/** Допитвания (RG-74, RG-75): кой гласува и какъв е резултатът. */
import type { Book, Choice, Poll, Unit, UnitKind } from './types.ts';

const VOTING: UnitKind[] = ['apartment', 'shop', 'office', 'studio'];
export const CHOICES: Choice[] = ['yes', 'no', 'abstain'];

export const voteId = (pollId: string, unitId: string) => `${pollId}|${unitId}`;
/** Имотите с право на глас: един глас на имот. */
export const voters = (book: Book, p: Pick<Poll, 'onlyKinds'>): Unit[] => book.units.filter((u) => (p.onlyKinds?.length ? p.onlyKinds : VOTING).includes(u.kind));

export type PollState = 'open' | 'ended' | 'stopped';
export const pollState = (p: Poll, today: string): PollState => (p.stopped ? 'stopped' : today > p.until ? 'ended' : 'open');

export interface Tally {
	/** Имоти с право на глас, гласували и по отговори. */
	total: number;
	voted: number;
	count: Record<Choice, number>;
	/** Идеални части в проценти — само ако са въведени за всички. */
	ideal?: Record<Choice, number> & { voted: number; total: number };
	byUnit: Map<string, { choice: Choice; paper?: boolean; date: string }>;
	missing: Unit[];
	/** Повечето от изразилите мнение; неутралните не накланят. */
	outcome: 'yes' | 'no' | 'tie' | 'none';
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export function tally(book: Book, p: Poll): Tally {
	const units = voters(book, p);
	const byUnit = new Map(book.votes.filter((v) => v.pollId === p.id).map((v) => [v.unitId, { choice: v.choice, paper: v.paper, date: v.date }]));
	const count: Record<Choice, number> = { yes: 0, no: 0, abstain: 0 };
	const parts: Record<Choice, number> = { yes: 0, no: 0, abstain: 0 };
	let voted = 0;
	for (const u of units) {
		const v = byUnit.get(u.id);
		if (!v) continue;
		voted++;
		count[v.choice]++;
		parts[v.choice] += u.idealPart ?? 0;
	}
	const known = units.length > 0 && units.every((u) => u.idealPart);
	return {
		total: units.length,
		voted,
		count,
		ideal: known ? { yes: round(parts.yes), no: round(parts.no), abstain: round(parts.abstain), voted: round(parts.yes + parts.no + parts.abstain), total: round(units.reduce((s, u) => s + u.idealPart!, 0)) } : undefined,
		byUnit,
		missing: units.filter((u) => !byUnit.has(u.id)),
		outcome: !count.yes && !count.no ? 'none' : count.yes > count.no ? 'yes' : count.yes < count.no ? 'no' : 'tie'
	};
}

export const nextRuling = (book: Book): number => book.rulings.reduce((m, r) => Math.max(m, r.no), 0) + 1;
