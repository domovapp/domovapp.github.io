/** Адресът, който съседите отварят: този, с който е настроен сървърът, а без него — отвореният в момента. */
import { session } from '../store/session.svelte.ts';

export const outside = () => (session.url ?? location.origin).replace(/\/$/, '');
/** Работи само на този компютър или в домашната мрежа. */
export const isLocal = (url: string) => /^https?:\/\/(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|[^/.]+\.local\b)/.test(url);
