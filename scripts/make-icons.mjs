#!/usr/bin/env node
/**
 * Прави static/site/icons.svg — иконите на сайта в един файл.
 *
 *     npm pack @phosphor-icons/core && tar xzf phosphor-icons-core-*.tgz
 *     node scripts/make-icons.mjs package/assets/duotone
 *
 * Иконите са от Phosphor (MIT, вж. NOTICE). Имената са в src/lib/site/icons.ts: нова икона се добавя там.
 * Всяка има линия и плътен тон; цветовете идват от страницата през --i-line и --i-tone.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const from = process.argv[2];
const names = [...readFileSync('src/lib/site/icons.ts', 'utf8').matchAll(/'([a-z-]+)'/g)].map((m) => m[1]);
const symbols = names.map((n) => {
	const paths = [...readFileSync(`${from}/${n}-duotone.svg`, 'utf8').matchAll(/<path d="([^"]+)"( opacity="0\.2")?\/>/g)];
	if (!paths.length) throw new Error(`Непознат вид икона: ${n}`);
	// Тонът е отдолу, линията отгоре.
	paths.sort((a, b) => Number(!!b[2]) - Number(!!a[2]));
	return `<symbol id="${n}" viewBox="0 0 256 256">${paths.map(([, d, tone]) => `<path d="${d}" style="fill:var(${tone ? '--i-tone,#85ced1' : '--i-line,#13212b'})"/>`).join('')}</symbol>`;
});
writeFileSync('static/site/icons.svg', `<svg xmlns="http://www.w3.org/2000/svg">\n<!-- Phosphor Icons, MIT, © 2023 Phosphor Icons -->\n${symbols.join('\n')}\n</svg>\n`);
console.log(`${names.length} икони`);
