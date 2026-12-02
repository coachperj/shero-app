export const TZ = 'Asia/Manila';

export const peso = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
    .format(Number(n ?? 0));

export function manilaToday(): string {
  const parts = new Intl.DateTimeFormat('en', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const d = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${d.year}-${d.month}-${d.day}`;
}

export function time12(t?: string | null) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

export const BELTS = [
  'White belt', '8th grade yellow', '7th grade yellow', '6th grade blue', '5th grade blue',
  '4th grade red', '3rd grade red', '2nd grade brown', '1st grade brown',
  ...Array.from({ length: 4 }, (_, i) => `${i + 1}${['st', 'nd', 'rd', 'th'][i]} Poom black belt`),
  ...Array.from({ length: 9 }, (_, i) => `${i + 1}${['st', 'nd', 'rd'][i] || 'th'} Dan black belt`),
];

export const beltColor = (b?: string | null) =>
  (String(b ?? '').toLowerCase().match(/white|yellow|blue|red|brown|black/)?.[0]) ?? 'white';
