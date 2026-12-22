import { readFileSync, statSync } from 'node:fs';
import { releases, size } from '#lib/site/changelog.ts';
import { siteOnly } from '#lib/site/pages.ts';
import { site } from '#lib/texts/index.ts';

const fileSize = (path: string) => size(statSync(`static/${path}`).size);

// Чете се при сглобяването: версиите и размерите на файловете не се пишат на ръка.
export const load = () => {
	siteOnly();
	return {
		head: site.download.head,
		releases: releases(readFileSync('CHANGELOG.md', 'utf8')),
		sizes: { empty: fileSize('shablon/domovapp-shablon.xlsx'), filled: fileSize('shablon/domovapp-primer-popalnen.xlsx'), notice: fileSize('brand/obyava-a4.pdf') }
	};
};
