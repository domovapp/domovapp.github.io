import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { OFFER, siteOnly } from '#lib/site/pages.ts';
import { site } from '#lib/texts/index.ts';

export const load = () => {
	siteOnly();
	if (!OFFER) redirect(307, resolve('/'));
	return { head: site.offer.head };
};
