import { Resolver } from 'node:dns/promises';

/**
 * Обявен ли е вече временният адрес. Който го отвори по-рано, помни „няма такъв адрес“ с минути, а с него и домашният рутер.
 * Затова се пита направо сървърът, който раздава имената на Cloudflare: той не помни нищо и отговорът му не пречи на телефона.
 * true — обявен, false — още не, null — не може да се разбере.
 */
export async function askNamed(host: string): Promise<boolean | null> {
	// „Няма го“ важи само от техния сървър. Ако не се стигне до него, не значи нищо.
	const [mine, r] = [new Resolver({ timeout: 3000, tries: 1 }), new Resolver({ timeout: 3000, tries: 1 })];
	const reached = await mine
		.resolveNs(host.split('.').slice(1).join('.'))
		.then((names) => Promise.all(names.slice(0, 2).map((n) => mine.resolve4(n))))
		.then((ips) => (r.setServers(ips.flat()), true))
		.catch(() => false);
	if (reached) {
		try {
			return (await r.resolve4(host)).length > 0;
		} catch (e) {
			if (['ENOTFOUND', 'ENODATA'].includes((e as NodeJS.ErrnoException).code ?? '')) return false;
		}
	}
	// Мрежа, която не пуска такива въпроси навън: пита се през https.
	return fetch(`https://dns.google/resolve?type=A&name=${host}`, { signal: AbortSignal.timeout(5000) })
		.then((x) => x.json() as Promise<{ Answer?: unknown[] }>)
		.then((x) => !!x.Answer?.length)
		.catch(() => null);
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Чака името да бъде обявено. Обикновено е до секунди, но от декември 2026 г. Cloudflare понякога бави с 2 до 20 минути.
 * late се вика веднъж, ако се проточи. false — не е обявен и след края на чакането.
 */
export async function named(host: string, late: () => void, { minutes = 30, ask = askNamed, sleep = pause, now = Date.now } = {}): Promise<boolean> {
	const from = now();
	// По часовника, а не по броя на паузите: при бавна мрежа и самото питане отнема време.
	const passed = () => (now() - from) / 1000;
	let [told, blind] = [false, 0];
	while (passed() < minutes * 60) {
		const r = await ask(host);
		if (r) return true;
		// Няма как да се провери: адресът се показва, както досега, вместо да се чака напразно.
		blind = r === null ? blind + 1 : 0;
		if (blind >= 10 || (blind >= 3 && passed() > 60)) return true;
		if (passed() >= 20 && !told) {
			told = true;
			late();
		}
		await sleep(passed() < 30 ? 2000 : 5000);
	}
	return false;
}
