/** Телефон за набиране (RG-128, RG-134), и кратките номера: пише се свободно, а за набиране остават само цифрите. */
export function callHref(phone: string | undefined): string | null {
	const raw = (phone ?? '').trim();
	const digits = raw.replace(/\D/g, '');
	if (!/^\+?[\d\s()./-]+$/.test(raw) || digits.length < 3 || digits.length > 15) return null;
	return `tel:${raw.startsWith('+') ? '+' : ''}${digits}`;
}
