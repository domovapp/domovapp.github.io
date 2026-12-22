import { SERVER } from '#lib/store/remote.ts';
import { site } from '#lib/texts/index.ts';

export const load = () => ({ head: SERVER ? undefined : site.home.head });
