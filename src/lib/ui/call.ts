/** Телефонът за съседите (RG-128): пише се свободно, а за набиране остават само цифрите. */
export function callHref(phone: string | undefined): string | null {
	const raw = (phone ?? '').trim();
	const digits = raw.replace(/\D/g, '');
	if (!/^\+?[\d\s()./-]+$/.test(raw) || digits.length < 5 || digits.length > 15) return null;
	return `tel:${raw.startsWith('+') ? '+' : ''}${digits}`;
}
