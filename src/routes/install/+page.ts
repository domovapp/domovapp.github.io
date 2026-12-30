import { siteOnly } from '#lib/site/pages.ts';
import { site } from '#lib/texts/index.ts';

export const load = () => {
	siteOnly();
	return { head: { ...site.install.head, at: '/download' as const } };
};
