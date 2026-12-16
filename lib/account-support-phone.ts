/** null = não informado; undefined = formato inválido. */
export function normalizeSupportPhone(value: string): string | null | undefined {
  const input = value.trim();
  if (!input) return null;
  if (!/^\+?[0-9 ()-]+$/.test(input)) return undefined;

  const digits = input.replace(/\D/g, '');
  if (input.startsWith('+')) return /^[1-9][0-9]{7,14}$/.test(digits) ? `+${digits}` : undefined;
  if (/^[1-9][0-9]{9,10}$/.test(digits)) return `+55${digits}`;
  if (/^55[1-9][0-9]{9,10}$/.test(digits)) return `+${digits}`;
  return undefined;
}
