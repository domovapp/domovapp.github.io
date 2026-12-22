import { bg, siteBg } from './bg.ts';

/** Английският ще е `en: Texts`. Така не може да се забрави дума. */
export type Texts = typeof bg;
export const t: Texts = bg;
export type SiteTexts = typeof siteBg;
export const site: SiteTexts = siteBg;
