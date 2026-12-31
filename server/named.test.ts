import { describe, expect, it, vi } from 'vitest';
import { named } from './named.ts';

/** Отговорите идват поред, а последният се повтаря. Връща и колко секунди е чакано. */
async function run(answers: (boolean | null)[], minutes?: number) {
	let [i, ms] = [0, 0];
	const late = vi.fn();
	const ok = await named('proba.trycloudflare.com', late, { minutes, ask: async () => answers[Math.min(i++, answers.length - 1)], sleep: async (x) => void (ms += x) });
	return { ok, late: late.mock.calls.length, seconds: ms / 1000 };
}

describe('временният адрес се показва, когато вече го има', () => {
	it('обявен веднага: не се чака и не се плаши никой', async () => {
		expect(await run([true])).toEqual({ ok: true, late: 0, seconds: 0 });
		expect(await run([false, false, true])).toEqual({ ok: true, late: 0, seconds: 4 });
	});
	it('Cloudflare бави: казва се веднъж и се чака до края', async () => {
		const r = await run([...Array(150).fill(false), true]);
		expect(r).toMatchObject({ ok: true, late: 1 });
		expect(r.seconds).toBeGreaterThan(10 * 60);
	});
	it('не го обявява изобщо: спира след определеното време', async () => {
		const r = await run([false], 5);
		expect(r).toMatchObject({ ok: false, late: 1 });
		expect(r.seconds).toBeGreaterThanOrEqual(300);
	});
	it('мрежата не дава да се провери: адресът се показва, а не се чака напразно', async () => {
		const r = await run([null]);
		expect(r.ok).toBe(true);
		expect(r.seconds).toBeLessThan(30);
	});
	it('една пропусната проверка не значи, че е готов', async () => {
		expect(await run([null, false, null, false, true])).toMatchObject({ ok: true });
	});
});
