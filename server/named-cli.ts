/** За scripts/proba.sh: чака временният адрес да бъде обявен и казва, ако Cloudflare се бави. */
import { named } from './named.ts';
import { say } from './texts.ts';

const url = process.argv[2] ?? '';
if (URL.canParse(url) && !(await named(new URL(url).hostname, () => console.log(say.host.lateLine)))) console.log(say.host.neverNamed);
