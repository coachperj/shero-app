// Sends SHERO emails (through the no-reply Google Workspace account, or Resend if set up) and push notifications.
// Staff can send any email or push; everyone else can only trigger fixed messages about their own order,
// registration, or a new item for staff to review.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';
import nodemailer from 'npm:nodemailer@6.9.16';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const RESEND = Deno.env.get('RESEND_API_KEY');
const GMAIL_USER = Deno.env.get('GMAIL_USER');
const GMAIL_PASS = Deno.env.get('GMAIL_APP_PASSWORD');
const FROM = Deno.env.get('EMAIL_FROM') ?? `SHERO <${GMAIL_USER ?? 'no-reply@shero.com.ph'}>`;
const REPLY_TO = Deno.env.get('EMAIL_REPLY_TO') ?? 'info@shero.com.ph';
// Every email SHERO sends is also BCC'd here, so the studio keeps a copy (once per send, not per batch).
const ARCHIVE = (Deno.env.get('EMAIL_ARCHIVE') ?? 'info@shero.com.ph').toLowerCase();
const gmail = GMAIL_USER && GMAIL_PASS ? nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: GMAIL_USER, pass: GMAIL_PASS.replace(/\s/g, '') } }) : null;
const APP = Deno.env.get('APP_URL') ?? 'https://app.shero.com.ph';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-key' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const peso = (n: number) => '₱' + Number(n).toLocaleString('en-PH', { maximumFractionDigits: 2 });
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

type Cta = { label: string; url: string };
// Simple formatting typed in the app: **bold**, *italic*, __underline__, lines starting "- " (bullets) or "1. " (numbered).
const inline = (s: string) => s
  .replace(/(https?:\/\/[^\s<]+)/g, u => `<a href="${u}" style="color:#7b3f7a;text-decoration:underline">${u.replace(/_/g, '&#95;').replace(/\*/g, '&#42;')}</a>`)
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/__(.+?)__/g, '<u>$1</u>').replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<i>$2</i>');
function rich(text: string) {
  const out: string[] = []; let para: string[] = []; let list: { tag: 'ul' | 'ol'; items: string[] } | null = null;
  const flushP = () => { if (para.length) out.push(`<p style="margin:0 0 16px">${para.map(inline).join('<br>')}</p>`); para = []; };
  const flushL = () => { if (list) out.push(`<${list.tag} style="margin:0 0 16px;padding-left:22px">${list.items.map(i => `<li style="margin:0 0 6px">${inline(i)}</li>`).join('')}</${list.tag}>`); list = null; };
  for (const raw of esc(text).split('\n')) {
    const b = raw.match(/^\s*[-•]\s+(.*)$/), n = raw.match(/^\s*\d+[.)]\s+(.*)$/);
    if (b || n) { flushP(); const tag = b ? 'ul' : 'ol'; if (list && list.tag !== tag) flushL(); (list ??= { tag, items: [] }).items.push((b ?? n)![1]); }
    else if (!raw.trim()) { flushP(); flushL(); }
    else { flushL(); para.push(raw); }
  }
  flushP(); flushL();
  return out.join('');
}
// A photo uploaded in the app (public "merch" bucket). Only plain file paths are accepted.
const photoUrl = (p: unknown) => typeof p === 'string' && /^[\w./-]{1,200}$/.test(p) && !p.includes('..') ? `${Deno.env.get('SUPABASE_URL')}/storage/v1/object/public/merch/${p}` : undefined;
const plain = (t: string) => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1').replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1$2');
type Item = { img?: string; title: string; sub?: string; price: string };
type Look = { items?: Item[]; perks?: string[]; qr?: boolean; image?: string; eyebrow?: string; banner?: { emoji: string; kicker: string; title: string; accent?: string; sub?: string }; rows?: [string, string][]; total?: [string, string]; preheader?: string };
// SHERO email: plum header with logo and a small label, optional celebration banner, headline, message,
// optional details table, button, and a proper footer. Table layout and inline styles so every mail app shows it the same.
function branded(heading: string, text: string, cta?: Cta, hero?: string, look: Look = {}) {
  const body = rich(text);
  const banner = look.banner ?? (hero ? { emoji: hero, kicker: '', title: '' } : undefined);
  const rows = look.rows?.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;border:1px solid #ece4ee;border-radius:12px;border-collapse:separate;overflow:hidden">
${look.rows.map(([k, v], i) => `<tr><td style="padding:12px 16px;font-size:14px;color:#6b6170;${i ? 'border-top:1px solid #f1ebf2;' : ''}">${esc(k)}</td><td align="right" style="padding:12px 16px;font-size:14px;color:#231c25;font-weight:600;${i ? 'border-top:1px solid #f1ebf2;' : ''}">${esc(v)}</td></tr>`).join('')}
${look.total ? `<tr><td style="padding:14px 16px;font-size:14px;font-weight:700;color:#3f2141;background:#f7f2f8;border-top:1px solid #ece4ee">${esc(look.total[0])}</td><td align="right" style="padding:14px 16px;font-size:17px;font-weight:800;color:#3f2141;background:#f7f2f8;border-top:1px solid #ece4ee">${esc(look.total[1])}</td></tr>` : ''}
</table>` : '';
  const items = look.items?.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px">${look.items.map(i => `<tr><td width="84" style="padding:8px 14px 8px 0;vertical-align:middle">${i.img ? `<img src="${i.img}" alt="" width="76" height="76" style="display:block;width:76px;height:76px;object-fit:cover;border-radius:12px;border:1px solid #ece4ee;background:#fff">` : ''}</td>
<td style="padding:8px 0;vertical-align:middle;font-size:14px;line-height:1.4;color:#231c25"><b>${esc(i.title)}</b>${i.sub ? `<div style="font-size:13px;color:#6b6170">${esc(i.sub)}</div>` : ''}</td><td align="right" style="padding:8px 0;vertical-align:middle;font-size:14px;font-weight:700;color:#3f2141;white-space:nowrap">${esc(i.price)}</td></tr>`).join('')}</table>` : '';
  const perks = look.perks?.length ? `<div style="background:#e9f6ee;border:1px solid #cfe9da;border-radius:12px;padding:14px 16px;margin:0 0 18px">${look.perks.map(x => `<div style="font-size:14px;line-height:1.6;color:#1f5e3b;font-weight:600">&#10003;&nbsp; ${inline(esc(x))}</div>`).join('')}</div>` : '';
  const pre = look.preheader ?? plain(text).replace(/\s+/g, ' ').slice(0, 110);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(heading)}</title></head>
<body style="margin:0;padding:0;background:#f3eff4;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#231c25;-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(pre)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3eff4;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 2px 6px rgba(63,33,65,.06)">
<tr><td style="background:#3f2141;padding:24px 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><img src="${APP}/logo-white.png" alt="SHERO" height="28" style="display:block;height:28px;border:0;color:#ffffff;font-size:20px;font-weight:800;letter-spacing:2px"></td>
${look.eyebrow ? `<td align="right" style="color:#d9c3da;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase">${esc(look.eyebrow)}</td>` : ''}</tr></table></td></tr>
${banner ? `<tr><td align="center" style="background:#2a0c21;background-image:radial-gradient(120% 140% at 80% 0%,#4f1a3f 0%,#2a0c21 60%,#1a0714 100%);padding:40px 28px 42px;color:#ffffff;font-family:Poppins,'Arial Black','Helvetica Neue',Arial,sans-serif">
${banner.kicker ? `<div style="font-size:11px;font-weight:700;letter-spacing:6px;text-transform:uppercase;color:#ffffff;opacity:.9">${esc(banner.kicker)}</div>` : ''}
${banner.title ? `<div style="margin-top:8px;font-size:40px;line-height:1;font-weight:900;font-style:italic;text-transform:uppercase;letter-spacing:-1px">${esc(banner.title)}${banner.accent ? ` <span style="color:#d0727e">${esc(banner.accent)}</span>` : ''}</div>` : ''}
${banner.sub ? `<div style="margin-top:14px;font-size:20px;font-weight:800;font-style:italic;text-transform:uppercase">${esc(banner.sub)}</div>` : ''}</td></tr>` : ''}
${look.image ? `<tr><td style="padding:0"><img src="${look.image}" alt="" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>` : ''}
<tr><td style="padding:34px 32px 10px"><h1 style="margin:0 0 18px;font-size:23px;line-height:1.3;font-weight:800;color:#3f2141">${esc(heading)}</h1>
<div style="font-size:15px;line-height:1.65;color:#3a3140">${body}</div>${perks}${items}${rows}${look.qr && QR.length ? `<div style="background:#f7f2f8;border-radius:12px;padding:16px 18px;margin:0 0 22px"><b style="color:#3f2141;font-size:14px">Scan to pay</b>${qrBlock()}</div>` : ''}
${cta ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 26px"><tr><td style="background:#3f2141;border-radius:10px"><a href="${cta.url}" style="display:inline-block;padding:14px 26px;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px">${esc(cta.label)} &rarr;</a></td></tr></table>` : ''}
</td></tr>
<tr><td style="padding:0 32px"><div style="border-top:1px solid #efe8f0"></div></td></tr>
<tr><td style="padding:22px 32px 28px;font-size:12px;line-height:1.6;color:#8a7f8d">
<b style="color:#3f2141;font-size:13px">SHERO Taekwondo</b><br>BGC, Taguig · <a href="mailto:info@shero.com.ph" style="color:#7b3f7a;text-decoration:none">info@shero.com.ph</a><br>
<a href="${APP}" style="color:#7b3f7a;text-decoration:none;font-weight:600">Open the SHERO app</a> · Questions? Just reply to this email.</td></tr>
</table>
<div style="max-width:600px;padding:16px 12px 0;font-size:11px;line-height:1.5;color:#a397a6;text-align:center">You're receiving this because you're part of the SHERO family.</div>
</td></tr></table></body></html>`;
}

// Shop order lines with their product photo (photos in the app's /merch folder, or uploaded to storage).
type OrderLine = { qty: number; name: string; price: number; sku?: string; photo?: string | null; free_shipping?: boolean; was?: number | null; personal_name?: string | null };
const itemImg = (p?: string | null) => !p ? undefined : p.startsWith('/merch/') && !p.includes('..') ? APP + p : photoUrl(p);
async function orderLook(o: { items: OrderLine[]; fulfillment?: string | null; total_php: number; address?: string | null }) {
  const lines = (o.items ?? []) as OrderLine[];
  const missing = lines.filter(i => !i.photo && i.sku && i.sku !== 'DELIVERY').map(i => i.sku!);
  const { data: inv } = missing.length ? await db.from('merch_inventory').select('sku,photo_path').in('sku', missing) : { data: [] };
  const items: Item[] = lines.filter(i => i.sku !== 'DELIVERY').map(i => ({ img: itemImg(i.photo ?? inv?.find(x => x.sku === i.sku)?.photo_path), title: i.name, sub: `Qty ${i.qty}${i.was && Number(i.was) > Number(i.price) ? ` · was ${peso(Number(i.was))}` : ''}`, price: peso(i.qty * i.price) }));
  const fee = lines.find(i => i.sku === 'DELIVERY');
  const delivery = String(o.fulfillment ?? '').startsWith('Delivery');
  const saved = lines.reduce((n, i) => n + (i.was && Number(i.was) > Number(i.price) ? (Number(i.was) - Number(i.price)) * i.qty : 0), 0);
  const { data: ad } = await db.from('app_settings').select('value').eq('key', 'studio_address').maybeSingle();
  const studio = ad?.value || 'BGC, Taguig';
  const perks: string[] = [];
  if (saved > 0) perks.push(`You saved **${peso(saved)}** on this order`);
  if (delivery && !fee) perks.push('**FREE shipping**: we deliver it to your door at no extra cost');
  if (!delivery) perks.push(`Free pickup at **SHERO Taekwondo**, ${studio}`);
  if (lines.some(i => i.personal_name)) perks.push('Personalised with your name');
  const rows: [string, string][] = [['Subtotal', peso(lines.filter(i => i.sku !== 'DELIVERY').reduce((n, i) => n + i.qty * i.price, 0))],
    [delivery ? 'Shipping' : 'Pickup', fee ? peso(fee.price) : 'FREE']];
  if (delivery) rows.push(['Delivery time', '5–15 days']);
  if (delivery && o.address) rows.push(['Deliver to', String(o.address).slice(0, 120)]);
  return { items, perks, rows, total: ['Total', peso(o.total_php)] as [string, string], studio, delivery };
}

// SHERO's payment QR codes (Admin, then Settings), shown in invoices and payment emails. Loaded once per request.
let QR: { label: string; path: string }[] = [];
async function loadQr() {
  const { data } = await db.from('app_settings').select('value').eq('key', 'payment_qr').maybeSingle();
  try { QR = (JSON.parse(data?.value ?? '[]') as { label: string; path: string }[]).filter(q => photoUrl(q.path)); } catch { QR = []; }
}
const qrBlock = () => QR.length ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:14px 0 4px"><tr>${QR.map(q => `<td align="center" valign="top" style="padding:0 14px 0 0"><img src="${photoUrl(q.path)}" alt="${esc(q.label)} QR code" width="170" style="display:block;width:170px;max-width:170px;height:auto;border:1px solid #ece4ee;border-radius:10px;background:#fff"><div style="font-size:13px;font-weight:700;color:#3f2141;margin-top:6px">${esc(q.label)}</div></td>`).join('')}</tr></table><div style="font-size:12px;color:#6b6170">Save or screenshot the QR, then open it in your GCash or bank app.</div>` : '';

// Short, customer-friendly invoice subject: "Your SHERO invoice for December 2026: ₱1,655.27" (invoice number stays in the body).
const invMonth = (c: { due_date: string }) => new Date(String(c.due_date).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const invSubject = (c: { due_date: string; balance_php: number }) => `Your SHERO invoice for ${invMonth(c)}: ${peso(c.balance_php)}`;

// A formal invoice: number, dates, bill-to, line item, totals, how to pay.
type Inv = { id: string; legacy_id?: string | null; description: string; due_date: string; amount_php: number; paid_php: number; balance_php: number; created_at?: string; notes?: string | null; discount_pct?: number | null; net_php?: number | null; issued_on?: string | null };
const REMIND = 'Friendly reminder: this invoice is still unpaid. If you already paid, please upload your payment screenshot in the SHERO app so we can match it.';
const reminderHtml = (html: string) => html.replace('<tr><td style="padding:24px 28px 8px">', '<tr><td style="padding:20px 28px 0"><div style="background:#fff6e0;border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.5;color:#5a4200"><b>Friendly reminder:</b> this invoice is still unpaid. If you already paid, please upload your payment screenshot in the SHERO app so we can match it.</div></td></tr>\n<tr><td style="padding:24px 28px 8px">');
function invoiceHtml(c: Inv, student: string, billTo: string, payText: string) {
  const no = 'SHR-' + String(c.due_date).slice(0, 7).replace('-', '') + '-' + String(c.id).replace(/-/g, '').slice(0, 6).toUpperCase();
  const issued = c.issued_on ? String(c.issued_on).slice(0, 10) : manila();
  const fmt = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const paid = Number(c.paid_php) > 0, due = Number(c.balance_php) > 0;
  const pct = Number(c.discount_pct ?? 0), disc = pct > 0, net = Number(c.net_php ?? c.amount_php);
  const row = (l: string, v: string, b = false) => `<tr><td style="padding:6px 0;color:#6b6170;font-size:14px">${l}</td><td align="right" style="padding:6px 0;font-size:${b ? 17 : 14}px;${b ? 'font-weight:700;color:#3f2141' : 'color:#231c25'}">${v}</td></tr>`;
  const cell = 'padding:12px 0;border-bottom:1px solid #eee7ef;font-size:14px';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f1f5;font-family:Inter,Segoe UI,Arial,sans-serif;color:#231c25">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#3f2141;padding:22px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><img src="${APP}/logo-white.png" alt="SHERO" height="30" style="display:block;height:30px"></td>
<td align="right" style="color:#fff;font-size:20px;font-weight:700;letter-spacing:3px">INVOICE</td></tr></table></td></tr>
<tr><td style="padding:24px 28px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top" style="font-size:13px;line-height:1.6;color:#6b6170"><b style="color:#231c25;font-size:14px">SHERO Taekwondo</b><br>BGC, Taguig<br>info@shero.com.ph</td>
<td valign="top" align="right" style="font-size:13px;line-height:1.6;color:#6b6170">Invoice no. <b style="color:#231c25">${no}</b><br>Issued ${fmt(issued)}<br>Due <b style="color:#231c25">${fmt(c.due_date)}</b></td></tr></table></td></tr>
<tr><td style="padding:12px 28px 0"><div style="font-size:11px;letter-spacing:1.5px;color:#8a7f8d;font-weight:700">BILL TO</div>
<div style="font-size:15px;font-weight:600;margin-top:4px">${esc(student)}</div><div style="font-size:13px;color:#6b6170">${esc(billTo)}</div></td></tr>
<tr><td style="padding:20px 28px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:8px 0;border-bottom:2px solid #3f2141;font-size:11px;letter-spacing:1.5px;color:#8a7f8d;font-weight:700">DESCRIPTION</td><td align="right" style="padding:8px 0;border-bottom:2px solid #3f2141;font-size:11px;letter-spacing:1.5px;color:#8a7f8d;font-weight:700">AMOUNT</td></tr>
<tr><td style="${cell}">${esc(c.description)}${disc ? `<div style="font-size:12px;color:#d0727e;font-weight:700;margin-top:2px">${pct}% discount</div>` : ''}</td><td align="right" style="${cell}">${disc ? `<s style="color:#8a7f8d">${peso(c.amount_php)}</s><br><b>${peso(net)}</b>` : peso(c.amount_php)}</td></tr></table></td></tr>
${c.notes ? `<tr><td style="padding:12px 28px 0"><div style="border-left:3px solid #d0727e;padding:4px 0 4px 12px;font-size:13px;line-height:1.6;color:#3a3140"><b style="color:#3f2141">Note:</b> ${esc(c.notes).replace(/\n/g, '<br>')}</div></td></tr>` : ''}
<tr><td style="padding:10px 28px 0"><table role="presentation" width="55%" align="right" cellpadding="0" cellspacing="0">
${row('Subtotal', peso(c.amount_php))}${disc ? row(`Discount (${pct}%)`, '− ' + peso(Number(c.amount_php) - net)) : ''}${paid ? row('Paid', '− ' + peso(c.paid_php)) : ''}
<tr><td colspan="2" style="border-top:1px solid #eee7ef;height:4px"></td></tr>${row(due ? 'Balance due' : 'Balance', peso(c.balance_php), true)}</table></td></tr>
<tr><td style="padding:20px 28px 0"><div style="background:#f7f2f8;border-radius:12px;padding:16px 18px;font-size:13px;line-height:1.6;color:#3a3140">
<b style="color:#3f2141">${due ? 'How to pay' : 'Paid in full. Thank you!'}</b><br>${due ? esc(payText || 'Open Payments in the SHERO app, scan the QR code, and upload your payment screenshot.').replace(/\n/g, '<br>') + `<br>Please include <b>${no}</b> in your payment reference.` + qrBlock() : ''}</div></td></tr>
${due ? `<tr><td style="padding:20px 28px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#3f2141;border-radius:10px"><a href="${APP}/member/payments" style="display:inline-block;padding:12px 22px;color:#fff;text-decoration:none;font-weight:600;font-size:15px">Pay in the app</a></td></tr></table></td></tr>` : ''}
<tr><td style="padding:24px 28px 26px;font-size:12px;color:#8a7f8d;line-height:1.5"><div style="border-top:1px solid #eee7ef;padding-top:16px">Thank you for training with SHERO. Questions about this invoice? Just reply to this email.</div></td></tr>
</table></td></tr></table></body></html>`;
  const text = `SHERO Taekwondo · INVOICE ${no}\nIssued: ${fmt(issued)}\nDue: ${fmt(c.due_date)}\n\nBill to: ${student} (${billTo})\n\n${c.description}: ${disc ? `${peso(net)} (was ${peso(c.amount_php)}, ${pct}% off)` : peso(c.amount_php)}\n${c.notes ? `Note: ${c.notes}\n` : ''}${paid ? `Paid: ${peso(c.paid_php)}\n` : ''}Balance due: ${peso(c.balance_php)}\n\nHow to pay: ${payText || 'Open Payments in the SHERO app, scan the QR code, and upload your payment screenshot.'}\nPlease include ${no} in your payment reference.\n\nPay in the app: ${APP}/member/payments\n\nThank you,\nSHERO`;
  return { no, html, text };
}

// A studio rental invoice: one line per date (time, hours, amount), what is paid, and the balance.
type Rent = { id: string; date: string; start_time: string; end_time: string; client_name: string; activity?: string | null; rate_per_hour_php?: number | null; total_php?: number | null; paid_php?: number | null; requested_by?: string | null };
function rentalInvoiceHtml(rs: Rent[], billTo: string, payText: string) {
  const first = rs[0];
  const no = 'SHR-R' + String(first.date).slice(0, 7).replace('-', '') + '-' + String(first.id).replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase();
  const fmt = (d: string) => new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const t12 = (x: string) => { const [h, m] = String(x).slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  const hrs = (r: Rent) => { const [a, b] = [r.start_time, r.end_time].map(x => { const [h, m] = String(x).slice(0, 5).split(':').map(Number); return h + (m || 0) / 60; }); return Math.max(0, b - a); };
  const total = rs.reduce((n, r) => n + Number(r.total_php ?? 0), 0), paid = rs.reduce((n, r) => n + Number(r.paid_php ?? 0), 0), bal = total - paid;
  const due = rs.map(r => r.date).sort()[0];
  const cell = 'padding:10px 0;border-bottom:1px solid #eee7ef;font-size:14px';
  const row = (l: string, v: string, b = false) => `<tr><td style="padding:6px 0;color:#6b6170;font-size:14px">${l}</td><td align="right" style="padding:6px 0;font-size:${b ? 17 : 14}px;${b ? 'font-weight:700;color:#3f2141' : 'color:#231c25'}">${v}</td></tr>`;
  const lines = rs.map(r => `<tr><td style="${cell}">${fmt(r.date)}<div style="font-size:12px;color:#6b6170">${t12(r.start_time)} to ${t12(r.end_time)} \u00b7 ${hrs(r)} hr${hrs(r) === 1 ? '' : 's'}${r.rate_per_hour_php ? ' \u00d7 ' + peso(r.rate_per_hour_php) : ''}</div></td><td align="right" style="${cell}">${peso(Number(r.total_php ?? 0))}${Number(r.paid_php ?? 0) >= Number(r.total_php ?? 0) && Number(r.total_php ?? 0) > 0 ? '<div style="font-size:12px;color:#1f7a4a">Paid</div>' : ''}</td></tr>`).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f4f1f5;font-family:Inter,Segoe UI,Arial,sans-serif;color:#231c25">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#3f2141;padding:22px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><img src="${APP}/logo-white.png" alt="SHERO" height="30" style="display:block;height:30px"></td>
<td align="right" style="color:#fff;font-size:20px;font-weight:700;letter-spacing:3px">INVOICE</td></tr></table></td></tr>
<tr><td style="padding:24px 28px 8px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="top" style="font-size:13px;line-height:1.6;color:#6b6170"><b style="color:#231c25;font-size:14px">SHERO Taekwondo</b><br>BGC, Taguig<br>info@shero.com.ph</td>
<td valign="top" align="right" style="font-size:13px;line-height:1.6;color:#6b6170">Invoice no. <b style="color:#231c25">${no}</b><br>Issued ${fmt(manila())}<br>Due <b style="color:#231c25">${fmt(due)}</b></td></tr></table></td></tr>
<tr><td style="padding:12px 28px 0"><div style="font-size:11px;letter-spacing:1.5px;color:#8a7f8d;font-weight:700">BILL TO</div>
<div style="font-size:15px;font-weight:600;margin-top:4px">${esc(first.client_name ?? '')}</div><div style="font-size:13px;color:#6b6170">${esc(billTo)}</div></td></tr>
<tr><td style="padding:20px 28px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td style="padding:8px 0;border-bottom:2px solid #3f2141;font-size:11px;letter-spacing:1.5px;color:#8a7f8d;font-weight:700">STUDIO RENTAL${first.activity ? ' \u00b7 ' + esc(String(first.activity).toUpperCase()) : ''}</td><td align="right" style="padding:8px 0;border-bottom:2px solid #3f2141;font-size:11px;letter-spacing:1.5px;color:#8a7f8d;font-weight:700">AMOUNT</td></tr>
${lines}</table></td></tr>
<tr><td style="padding:10px 28px 0"><table role="presentation" width="55%" align="right" cellpadding="0" cellspacing="0">
${row('Subtotal', peso(total))}${paid > 0 ? row('Paid', '\u2212 ' + peso(paid)) : ''}
<tr><td colspan="2" style="border-top:1px solid #eee7ef;height:4px"></td></tr>${row(bal > 0 ? 'Balance due' : 'Balance', peso(bal), true)}</table></td></tr>
<tr><td style="padding:20px 28px 0"><div style="background:#f7f2f8;border-radius:12px;padding:16px 18px;font-size:13px;line-height:1.6;color:#3a3140">
<b style="color:#3f2141">${bal > 0 ? 'How to pay' : 'Paid in full. Thank you!'}</b><br>${bal > 0 ? esc(payText || 'Scan the QR code below and reply to this email with your payment screenshot.').replace(/\n/g, '<br>') + `<br>Please include <b>${no}</b> in your payment reference.` + qrBlock() : ''}</div></td></tr>
<tr><td style="padding:24px 28px 26px;font-size:12px;color:#8a7f8d;line-height:1.5"><div style="border-top:1px solid #eee7ef;padding-top:16px">Thank you for booking the SHERO studio. Questions about this invoice? Just reply to this email.</div></td></tr>
</table></td></tr></table></body></html>`;
  const text = `SHERO Taekwondo \u00b7 INVOICE ${no}\nStudio rental for ${first.client_name}\n\n${rs.map(r => `${fmt(r.date)} ${t12(r.start_time)}-${t12(r.end_time)}: ${peso(Number(r.total_php ?? 0))}`).join('\n')}\n\nTotal: ${peso(total)}\n${paid > 0 ? `Paid: ${peso(paid)}\n` : ''}Balance due: ${peso(bal)}\n\nHow to pay: ${payText || 'Scan the QR code and reply with your payment screenshot.'}\nPlease include ${no} in your payment reference.\n\nThank you,\nSHERO`;
  return { no, html, text, bal, subject: `Your SHERO studio rental invoice: ${peso(bal)}` };
}

// Who an email went to, for the subject of the studio's copy: the member's name when the address belongs to a student's family or a coach.
async function nameFor(email: string) {
  const e = email.toLowerCase().replace(/[^\w.@+-]/g, '');
  if (!e) return email;
  const { data: st } = await db.from('students').select('name').or(`guardian_emails.cs.{${e}},student_emails.cs.{${e}}`).eq('active', true).limit(3);
  if (st?.length) return st.map(x => x.name).join(', ');
  const { data: co } = await db.from('coaches').select('name').ilike('email', e).limit(1);
  return co?.[0]?.name ? 'Coach ' + co[0].name : email;
}

async function sendEmail(to: string[], subject: string, text: string, bcc = false, opts: { heading?: string; cta?: Cta; hero?: string; html?: string; look?: Look; replyTo?: string; who?: string } = {}) {
  const RT = opts.replyTo ?? REPLY_TO;
  if (!gmail && !RESEND) return { ok: false, reason: 'no-email-sender' };
  const html = opts.html ?? branded(opts.heading ?? subject, text, opts.cta, opts.hero, opts.look);
  const send = async (rcpt: string[], hidden: boolean, subj: string) => {
    if (gmail) { await gmail.sendMail({ from: FROM, replyTo: RT, ...(hidden ? { to: GMAIL_USER, bcc: rcpt } : { to: rcpt }), subject: subj, text: plain(text), html }); return; }
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, reply_to: RT, ...(hidden ? { to: [FROM.match(/<(.+)>/)?.[1] ?? FROM], bcc: rcpt } : { to: rcpt }), subject: subj, text: plain(text), html }),
    });
    if (!r.ok) throw new Error(await r.text());
  };
  let sent = 0;
  for (let i = 0; i < to.length; i += 49) {
    const chunk = to.slice(i, i + 49);
    try { await send(chunk, bcc, subject); } catch (e) { return { ok: false, reason: String(e instanceof Error ? e.message : e), sent }; }
    sent += chunk.length;
  }
  // The studio keeps its own copy, with who it went to in the subject (e.g. "Welcome to the SHERO app · JUAN DELA CRUZ").
  if (ARCHIVE && sent && !to.some(e => e.toLowerCase() === ARCHIVE)) {
    try {
      const who = opts.who ?? (to.length > 1 ? `${to.length} recipients` : await nameFor(to[0]));
      await send([ARCHIVE], false, `${subject} · ${who}`);
    } catch { /* the family's email went out; a missing studio copy is not an error */ }
  }
  return { ok: true, sent };
}

// Push keys are made once and kept in a table only this function can read.
async function vapid() {
  const { data } = await db.from('server_secrets').select('value').eq('key', 'vapid').maybeSingle();
  if (data) return JSON.parse(data.value) as { publicKey: string; privateKey: string };
  const keys = webpush.generateVAPIDKeys();
  await db.from('server_secrets').insert({ key: 'vapid', value: JSON.stringify(keys) });
  return keys;
}
async function push(emails: string[], title: string, body: string, url = '/') {
  if (!emails.length) return { pushed: 0 };
  // Every push also lands in the in-app inbox (the bell), so it is there even with phone notifications off.
  const inbox = [...new Set(emails.map(e => e.toLowerCase()))].map(email => ({ email, title, body, url }));
  for (let i = 0; i < inbox.length; i += 500) await db.from('notifications').insert(inbox.slice(i, i + 500));
  const k = await vapid();
  webpush.setVapidDetails('mailto:' + (FROM.match(/<(.+)>/)?.[1] ?? 'no-reply@shero.com.ph'), k.publicKey, k.privateKey);
  const { data: subs } = await db.from('push_subscriptions').select('*').in('email', emails.map(e => e.toLowerCase()));
  let pushed = 0;
  for (const s of subs ?? []) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify({ title, body, url })); pushed++; }
    catch (e) { if ([404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint); }
  }
  return { pushed };
}
async function roleEmails(roles: string[]) {
  const { data } = await db.from('portal_access').select('email').in('role', roles).eq('active', true);
  return [...new Set((data ?? []).map(r => r.email.toLowerCase()))];
}

// Sends a message once: returns false if this key was already sent.
async function once(key: string) {
  const { error } = await db.from('notification_log').insert({ key });
  return !error;
}
const manila = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

// Billing plans set to "Email invoice automatically": on the due date, create that month's charge
// (same key as Finance's Generate button, so it is never billed twice) and email the invoice.
// Runs whatever the family auto-email switch says, because each plan opts in on its own.
async function autoInvoices(today: string) {
  const out = { created: 0, sent: 0, failed: [] as string[] };
  const month = today.slice(0, 7);
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const { data: plans } = await db.from('billing_plans').select('*').eq('active', true).eq('auto_invoice', true).lte('first_due', today);
  for (const p of plans ?? []) {
    const due = month === String(p.first_due).slice(0, 7) ? String(p.first_due)
      : `${month}-${String(Math.min(Number(p.renewal_day || String(p.first_due).slice(8)), lastDay)).padStart(2, '0')}`;
    if (due > today || (p.last_due && due > p.last_due)) continue;
    const { data: s } = await db.from('students').select('id,name,active,guardian_emails,student_emails').eq('id', p.student_id).maybeSingle();
    if (!s?.active) continue;
    const key = `monthly-${p.student_id}-${month}`;
    let { data: c } = await db.from('charge_balances').select('*').eq('legacy_id', key).maybeSingle();
    if (!c) {
      const { error } = await db.from('student_charges').insert({ legacy_id: key, student_id: p.student_id, billing_plan_id: p.id, description: `${p.description} · ${month}`, due_date: due, amount_php: p.amount_php });
      if (error) { out.failed.push(`${key}: ${error.message}`); continue; }
      out.created++;
      ({ data: c } = await db.from('charge_balances').select('*').eq('legacy_id', key).maybeSingle());
    }
    if (!c || c.invoice_sent_at || Number(c.balance_php) <= 0) continue;
    const to = String(p.invoice_email || [...(s.guardian_emails ?? []), ...(s.student_emails ?? [])][0] || '').toLowerCase();
    if (!to) { out.failed.push(`${key}: no email`); continue; }
    const { data: pi } = await db.from('app_settings').select('value').eq('key', 'payment_instructions').maybeSingle();
    const inv = invoiceHtml(c, s.name, to, pi?.value ?? '');
    const r = await sendEmail([to], invSubject(c), inv.text, false, { html: inv.html });
    if (!r.ok) { out.failed.push(`${key}: ${r.reason}`); continue; }
    await db.from('student_charges').update({ invoice_sent_at: new Date().toISOString(), invoice_sent_to: to }).eq('id', c.id);
    await push([to], 'New SHERO invoice', `${c.description} · ${peso(c.balance_php)} due ${c.due_date}`, '/member/payments');
    out.sent++;
  }
  if (out.failed.length) await push(await roleEmails(['finance']), 'Automatic invoice not sent', out.failed.join('; ').slice(0, 300), '/finance/charges');
  return out;
}

// Invoices that were emailed: a thank-you once they are fully paid, and while unpaid a reminder every 2 days
// (day 2, 4, 6 ... after the invoice went out, up to 30 days; then Finance is told to follow up in person).
async function chaseInvoices(today: string) {
  const out = { thanked: 0, reminded: 0 };
  const { data: list } = await db.from('charge_balances').select('*').not('invoice_sent_at', 'is', null);
  const { data: pi } = await db.from('app_settings').select('value').eq('key', 'payment_instructions').maybeSingle();
  const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(iso));
  const between = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  for (const c of list ?? []) {
    const to = String(c.invoice_sent_to ?? '').split(/[,\s]+/).map(e => e.toLowerCase()).filter(e => /@/.test(e) && !e.endsWith('.local'));
    if (!to.length) continue;
    const { data: s } = await db.from('students').select('name,active').eq('id', c.student_id).maybeSingle();
    const inv = invoiceHtml(c, s?.name ?? 'Student', to[0], pi?.value ?? '');
    if (Number(c.balance_php) <= 0) {
      if (!await once(`paid:${c.id}`)) continue;
      await sendEmail(to, `Thank you! Your SHERO invoice for ${invMonth(c)} is paid`, inv.text, false, { html: inv.html });
      await push(to, 'Payment received. Thank you!', `${c.description} is paid in full.`, '/member/payments'); out.thanked++;
      continue;
    }
    if (s && !s.active) continue;
    const n = between(day(c.invoice_sent_at), today);
    if (n === 32 && await once(`chase-end:${c.id}`)) await push(await roleEmails(['finance']), 'Invoice still unpaid after 30 days', `${s?.name ?? ''} · ${c.description} · ${peso(c.balance_php)}`, '/finance/charges');
    if (n < 2 || n > 30 || n % 2 || !await once(`chase:${c.id}:${today}`)) continue;
    const r = await sendEmail(to, `Reminder: ${invSubject(c)} is still unpaid`, 'Friendly reminder: this invoice is still unpaid. If you already paid, please upload your payment screenshot in the SHERO app so we can match it.\n\n' + inv.text, false,
      { html: reminderHtml(inv.html) });
    if (r.ok) { await push(to, 'Invoice reminder', `${c.description} · ${peso(c.balance_php)} unpaid`, '/member/payments'); out.reminded++; }
  }
  return out;
}

// Every morning: automatic invoices, birthdays, SHERO anniversaries, and sessions left in a package.
async function daily() {
  await loadQr();
  const invoices = await autoInvoices(manila());
  const chase = await chaseInvoices(manila());
  // Families only get automatic emails once SHERO switches them on (Admin → Access).
  // off: nothing. test: only the test students (ids starting with test-). on: everyone.
  const { data: flag } = await db.from('app_settings').select('value').eq('key', 'auto_emails').maybeSingle();
  const mode = flag?.value ?? 'off';
  if (mode !== 'on' && mode !== 'test') return { ok: true, invoices, chase, skipped: 'automatic messages are off' };
  const today = manila(); const md = today.slice(5); const year = Number(today.slice(0, 4));
  const { data: all } = await db.from('students').select('id,name,birth_date,guardian_emails,student_emails').eq('active', true);
  const students = (all ?? []).filter(s => mode === 'on' || String(s.id).startsWith('test-'));
  const famOf = (s: { guardian_emails?: string[]; student_emails?: string[] }) => [...new Set([...(s.guardian_emails ?? []), ...(s.student_emails ?? [])].map((e: string) => e.toLowerCase()))];
  const everyone = mode === 'on' ? await roleEmails(['member', 'coach', 'admin']) : [...new Set(students.flatMap(famOf))];
  const addDays = (d: string, n: number) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const [{ data: roster }, { data: plans }, { data: pkgs }] = await Promise.all([
    db.from('student_roster').select('student_id,start_date'),
    db.from('billing_plans').select('id,student_id,package_id,description,first_due,last_due,active,auto_invoice'),
    db.from('packages').select('id,name,sessions_included'),
  ]);
  const out = { birthdays: 0, anniversaries: 0, sessions: 0, due: 0 };
  for (const s of students) {
    const to = [...new Set([...(s.guardian_emails ?? []), ...(s.student_emails ?? [])].map((e: string) => e.toLowerCase()))];
    if (!to.length) continue;
    const first = String(s.name).split(' ')[0];
    if (s.birth_date && String(s.birth_date).slice(5) === md && await once(`bday:${s.id}:${year}`)) {
      await sendEmail(to, `Happy birthday, ${first}!`, `Everyone at SHERO is wishing you the happiest birthday!\n\nWe're so proud of how hard you train, on the mat and off it. Enjoy your special day, and we can't wait to see you at your next class.\n\nWith love,\nYour SHERO coaches`, false,
        { heading: `Have an amazing day, ${first}!`, cta: { label: 'See your birthday card', url: `${APP}/member/feed` }, look: { eyebrow: 'Birthday', banner: { emoji: '', kicker: 'Taekwondo', title: 'Happy', accent: 'birthday', sub: s.name }, preheader: `Happy birthday from everyone at SHERO, ${first}!` } });
      await push(to, `Happy birthday, ${first}!`, 'From all of us at SHERO.', '/member/feed'); out.birthdays++;
      // A greeting card in the Feed, tagging the birthday student, for a week.
      await db.from('family_announcements').insert({ title: `Happy birthday, ${first}!`, message: `Today we celebrate ${s.name}! Wishing you a year full of strong kicks, new belts and lots of fun on the mat. Leave a greeting below.`,
        audience: 'Everyone', card: 'birthday', tagged_student_id: s.id, tagged_name: s.name, start_date: today, end_date: addDays(today, 6), pinned: false, active: true, comments_enabled: true, created_by: 'SHERO' });
      await push(everyone.filter(e => !to.includes(e)), `It's ${first}'s birthday!`, 'Say happy birthday in the Feed.', '/member/feed');
    }
    const starts = [...(roster ?? []).filter(r => r.student_id === s.id).map(r => r.start_date), ...(plans ?? []).filter(p => p.student_id === s.id && !p.auto_invoice).map(p => p.first_due)].filter(Boolean).sort();
    const since = starts[0] as string | undefined;
    if (since && since.slice(5) === md && year > Number(since.slice(0, 4)) && await once(`anniv:${s.id}:${year}`)) {
      const n = year - Number(since.slice(0, 4));
      await sendEmail(to, `Happy ${n}-year SHERO anniversary, ${first}!`, `${n} year${n > 1 ? 's' : ''} ago today, ${first} stepped onto the SHERO mat for the first time.\n\nThank you for being part of our community. Here's to many more kicks, belts and medals together!\n\nThe SHERO team`, false,
        { heading: `Thank you for ${n} year${n > 1 ? 's' : ''}, ${first}!`, look: { eyebrow: 'Anniversary', banner: { emoji: '🥋', kicker: 'SHERO anniversary', title: `${n} year${n > 1 ? 's' : ''} strong` } } });
      await push(to, `Happy SHERO anniversary, ${first}!`, `${n} year${n > 1 ? 's' : ''} of training with us.`, '/member/home'); out.anniversaries++;
    }
  }
  // Sessions left in the plan's current period (classes attended plus classes booked on the package).
  for (const p of (plans ?? []).filter(p => p.active && (!p.first_due || p.first_due <= today) && students.some(x => x.id === p.student_id))) {
    if (!(pkgs ?? []).find(k => k.id === p.package_id)?.sessions_included) continue;
    const { data: u } = await db.rpc('plan_usage', { p_plan: p.id, p_date: today });
    const use = (u ?? [])[0] as { period_start: string; included: number; used: number } | undefined;
    if (!use || use.used === 0) continue; // nothing used yet in this period, e.g. an old pass
    const inc = use.included, left = inc - use.used, from = use.period_start;
    if (![3, 1, 0].includes(left) || !await once(`sess:${p.id}:${from}:${left}`)) continue;
    const s = students.find(x => x.id === p.student_id); if (!s) continue;
    const to = [...new Set([...(s.guardian_emails ?? []), ...(s.student_emails ?? [])].map((e: string) => e.toLowerCase()))];
    if (!to.length) continue;
    const first = String(s.name).split(' ')[0];
    const what = left === 0 ? `${first} has used all ${inc} sessions` : `${first} has ${left} session${left > 1 ? 's' : ''} left`;
    await sendEmail(to, `${what} · ${p.description}`, `Hi! A quick update on ${first}'s package.\n\n${left === 0 ? 'All sessions in this period have been used. Renew now so training continues without a break.' : 'Plan ahead and renew so training continues without a break.'}\n\nSee you on the mat,\nSHERO`, false,
      { heading: left === 0 ? 'Time to renew' : `${left} session${left > 1 ? 's' : ''} left`, cta: { label: 'Renew in the app', url: `${APP}/member/profiles` },
        look: { eyebrow: 'Package update', rows: [['Student', s.name], ['Package', p.description], ['Sessions included', String(inc)], ['Used', String(use.used)]], total: ['Sessions left', String(Math.max(left, 0))] } });
    await push(to, left === 0 ? 'Package used up' : `${left} session${left > 1 ? 's' : ''} left`, `${what} in ${p.description}.`, '/member/profiles'); out.sessions++;
  }
  // Payment reminders: 3 days before the due date and on the day.
  const { data: open } = await db.from('charge_balances').select('id,student_id,description,due_date,balance_php').gt('balance_php', 0).in('due_date', [today, addDays(today, 3)]);
  for (const c of open ?? []) {
    const s = students.find(x => x.id === c.student_id); if (!s) continue;
    const to = famOf(s); if (!to.length || !await once(`due:${c.id}:${c.due_date}:${c.due_date === today ? 0 : 3}`)) continue;
    await push(to, c.due_date === today ? 'Payment due today' : 'Payment due in 3 days', `${s.name} · ${c.description} · ${peso(c.balance_php)}`, '/member/payments'); out.due++;
  }
  return { ok: true, mode, invoices, chase, ...out };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const b = await req.json();
    await loadQr();
    if (b.kind === 'daily') {
      const { data: k } = await db.from('server_secrets').select('value').eq('key', 'cron').maybeSingle();
      if (!k || req.headers.get('x-cron-key') !== k.value) return json({ ok: false }, 403);
      return json(await daily());
    }
    if (b.kind === 'push-key') return json({ publicKey: (await vapid()).publicKey });

    const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
    const { data: u } = token.split('.').length === 3 ? await db.auth.getUser(token) : { data: { user: null } };
    const email = u.user?.email?.toLowerCase() ?? '';
    const { data: acc } = email ? await db.from('portal_access').select('role').eq('email', email).eq('active', true) : { data: [] };
    const roles = (acc ?? []).map(r => r.role);
    const staff = roles.includes('admin') || roles.includes('finance');

    switch (b.kind) {
      case 'test': { // staff: check that sending works, to their own email
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        return json(await sendEmail([email], 'SHERO app test email', 'This is a test from the SHERO app. Emails are working, and this is how they look.', false, { heading: 'Emails are working!', cta: { label: 'Open the SHERO app', url: APP }, look: { eyebrow: 'Test' } }));
      }
      case 'email': { // staff: invoices, blasts, anything
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const to = (b.to as string[]).filter(x => /@/.test(x));
        return json(await sendEmail(to, String(b.subject), String(b.text), to.length > 1 && b.bcc !== false,
          { heading: b.heading ? String(b.heading) : undefined, cta: b.ctaLabel && b.ctaUrl ? { label: String(b.ctaLabel), url: String(b.ctaUrl) } : undefined, look: { eyebrow: 'News', image: photoUrl(b.photo) } }));
      }
      case 'preview': { // staff: how an email blast will look, without sending
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        return json({ ok: true, html: branded(String(b.heading || b.subject || ''), String(b.text ?? ''), b.ctaLabel && b.ctaUrl ? { label: String(b.ctaLabel), url: String(b.ctaUrl) } : undefined, undefined, { eyebrow: 'News', image: photoUrl(b.photo) }) });
      }
      case 'post-email': { // staff: email a Feed post to everyone it is for
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const { data: post } = await db.from('family_announcements').select('*').eq('id', b.id).single();
        if (!post) return json({ ok: false, reason: 'not-found' }, 404);
        const fam = post.audience !== 'Coaches', coach = post.audience !== 'Members';
        const to = new Set<string>();
        if (fam) {
          const { data: st } = await db.from('students').select('guardian_emails,student_emails').eq('active', true);
          for (const s of st ?? []) for (const e of [...(s.guardian_emails ?? []), ...(s.student_emails ?? [])]) to.add(String(e).toLowerCase());
          for (const e of await roleEmails(['member'])) to.add(e);
        }
        if (coach) {
          const { data: co } = await db.from('coaches').select('email').eq('active', true);
          for (const c of co ?? []) if (c.email) to.add(String(c.email).toLowerCase());
          for (const e of await roleEmails(['coach'])) to.add(e);
        }
        const list = [...to].filter(e => /@/.test(e));
        const url = post.link_url && /^https?:\/\//.test(post.link_url) ? post.link_url : `${APP}/${fam ? 'member' : 'coach'}/feed`;
        return json(await sendEmail(list, String(post.title), String(post.message), list.length > 1,
          { heading: String(post.title), cta: { label: post.link_url ? 'Open link' : 'See it in the app', url }, look: { eyebrow: 'News', image: photoUrl(post.photo_path) } }));
      }
      case 'push': { // staff: announcements, schedule changes
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const to = [...(b.emails ?? []), ...(b.roles ? await roleEmails(b.roles) : [])];
        return json(await push(to, String(b.title), String(b.body), b.url));
      }
      case 'invoice-view': { // family or staff: show an invoice in the app
        const { data: c } = await db.from('charge_balances').select('*').eq('id', b.id).single();
        const { data: s } = await db.from('students').select('name,guardian_emails,student_emails').eq('id', c?.student_id).single();
        const fam = [...(s?.guardian_emails ?? []), ...(s?.student_emails ?? [])].map((e: string) => e.toLowerCase());
        if (!c || !(staff || (email && fam.includes(email)))) return json({ ok: false, reason: 'not-allowed' }, 403);
        const { data: pi } = await db.from('app_settings').select('value').eq('key', 'payment_instructions').maybeSingle();
        const inv = invoiceHtml(c, s?.name ?? 'Student', staff && !fam.includes(email) ? (fam[0] ?? '') : email, pi?.value ?? '');
        return json({ ok: true, html: b.reminder ? reminderHtml(inv.html) : inv.html, no: inv.no, subject: b.reminder ? `Reminder: ${invSubject(c)} is still unpaid` : invSubject(c) });
      }
      case 'booking-invoice': // family: the invoice for a class they just booked
      case 'private-invoice': // coach (or staff): the invoice after the coach accepts a private class
      case 'invoice': { // staff: email an invoice and record it
        const { data: c } = await db.from('charge_balances').select('*').eq('id', b.id).single();
        const { data: s } = await db.from('students').select('name,guardian_emails,student_emails').eq('id', c?.student_id).single();
        if (b.kind === 'booking-invoice') {
          const mine = [...(s?.guardian_emails ?? []), ...(s?.student_emails ?? [])].some((e: string) => e.toLowerCase() === email);
          if (!c || !mine || !String(c.legacy_id ?? '').startsWith('booking-') || c.invoice_sent_at) return json({ ok: false, reason: 'not-allowed' }, 403);
          b.to = email;
          await push(await roleEmails(['admin']), 'New class booking', `${s?.name} · ${c.description}`, '/admin/schedule?t=Bookings&v=Class+bookings');
        } else if (b.kind === 'private-invoice') {
          const { data: pc } = await db.from('private_classes').select('head_coach_id,created_by,date,start_time,end_time').eq('charge_id', b.id).maybeSingle();
          const { data: me } = email ? await db.from('coaches').select('id').ilike('email', email).maybeSingle() : { data: null };
          if (!c || !pc || !(staff || (me && me.id === pc.head_coach_id)) || c.invoice_sent_at) return json({ ok: false, reason: 'not-allowed' }, 403);
          const fam = [...new Set([...(s?.guardian_emails ?? []), ...(s?.student_emails ?? []), ...(pc.created_by ? [pc.created_by] : [])].map((e: string) => e.toLowerCase()))].filter(e => /@/.test(e));
          b.to = fam[0];
          await push(await roleEmails(['admin']), 'Coach accepted a private class', `${s?.name} · ${c.description}`, '/admin/schedule?t=Bookings&v=Private+classes');
          // The family hears that the coach is secured, with the invoice and a "pay now" button, in one email.
          const { data: co } = await db.from('coaches').select('name').eq('id', pc.head_coach_id).maybeSingle();
          const { data: pi } = await db.from('app_settings').select('value').eq('key', 'payment_instructions').maybeSingle();
          const inv = invoiceHtml(c, s?.name ?? 'Student', b.to, pi?.value ?? '');
          const when = new Date(pc.date + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
          const t12 = (t: string) => { const [h, m] = String(t).slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
          const coachName = co?.name ?? 'Your coach';
          const r = await sendEmail(fam, `Coach confirmed! Pay now to lock in ${s?.name ?? 'your'} private class`,
            `Good news! **${coachName}** confirmed the private class.\n\nPay now to **lock in and confirm** the class. Until it is paid, the time slot is not reserved yet.\n\nPlease include **${inv.no}** in your payment reference, then upload your payment screenshot in the app.${pi?.value ? '\n\nHow to pay:\n' + pi.value : ''}`, false,
            { heading: 'Your coach is confirmed!', cta: { label: 'Pay now to confirm', url: `${APP}/member/payments` },
              look: { qr: true, eyebrow: 'Private class', banner: { emoji: '🥋', kicker: 'Coach secured', title: coachName }, rows: [['Student', s?.name ?? '—'], ['Date', when], ['Time', `${t12(pc.start_time)} to ${t12(pc.end_time)}`], ['Coach', coachName], ['Invoice no.', inv.no], ['Pay by', c.due_date]], total: ['Amount due', peso(c.balance_php)] } });
          if (r.ok) await db.from('student_charges').update({ invoice_sent_at: new Date().toISOString(), invoice_sent_to: fam.join(', ') }).eq('id', b.id);
          await push(fam, 'Coach confirmed! Pay now to lock it in', `${coachName} confirmed ${s?.name ?? 'your'} private class on ${when}. Pay ${peso(c.balance_php)} to confirm.`, '/member/payments');
          return json(r);
        } else if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const { data: pi } = await db.from('app_settings').select('value').eq('key', 'payment_instructions').maybeSingle();
        const inv = invoiceHtml(c, s?.name ?? 'Student', b.to, pi?.value ?? '');
        const r = b.reminder ? await sendEmail([b.to], `Reminder: ${invSubject(c)} is still unpaid`, REMIND + '\n\n' + inv.text, false, { html: reminderHtml(inv.html) })
          : await sendEmail([b.to], invSubject(c), inv.text, false, { html: inv.html });
        if (r.ok && (!b.reminder || !c.invoice_sent_at)) await db.from('student_charges').update({ invoice_sent_at: new Date().toISOString(), invoice_sent_to: b.to }).eq('id', b.id);
        if (r.ok && b.reminder) { await push([b.to], 'Invoice reminder', `${c.description} · ${peso(c.balance_php)} unpaid`, '/member/payments'); return json(r); }
        await push([b.to], 'New SHERO invoice', `${c.description} · ${peso(c.balance_php)} due ${c.due_date}`, '/member/payments');
        return json(r);
      }
      case 'private-booked': { // coach (or staff): a free private class the coach accepted is booked
        const { data: pc } = await db.from('private_classes').select('head_coach_id,created_by,date,start_time,end_time,student_id,status').eq('id', b.id).maybeSingle();
        const { data: me } = email ? await db.from('coaches').select('id').ilike('email', email).maybeSingle() : { data: null };
        if (!pc || pc.status !== 'Scheduled' || !(staff || (me && me.id === pc.head_coach_id))) return json({ ok: false, reason: 'not-allowed' }, 403);
        if (!await once(`pv-booked:${b.id}`)) return json({ ok: true, already: true });
        const { data: s } = pc.student_id ? await db.from('students').select('name,guardian_emails,student_emails').eq('id', pc.student_id).maybeSingle() : { data: null };
        const fam = [...new Set([...(s?.guardian_emails ?? []), ...(s?.student_emails ?? []), ...(pc.created_by ? [pc.created_by] : [])].map((e: string) => e.toLowerCase()))].filter(e => /@/.test(e));
        if (!fam.length) return json({ ok: true, sent: 0 });
        const { data: co } = await db.from('coaches').select('name').eq('id', pc.head_coach_id).maybeSingle();
        const coachName = co?.name ?? 'Your coach';
        const when = new Date(pc.date + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
        const t12 = (t: string) => { const [h, m] = String(t).slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
        const r = await sendEmail(fam, `Private class confirmed · ${when}`, `Good news! **${coachName}** confirmed the private class. It is booked, and there is nothing to pay.\n\nSee you on the mat!`, false,
          { heading: 'Your private class is booked!', cta: { label: 'See it in the app', url: `${APP}/member/schedule` },
            look: { eyebrow: 'Private class', rows: [['Student', s?.name ?? '—'], ['Date', when], ['Time', `${t12(pc.start_time)} to ${t12(pc.end_time)}`], ['Coach', coachName]] } });
        await push(fam, 'Private class confirmed', `${coachName} confirmed the class on ${when}.`, '/member/schedule');
        return json(r);
      }
      case 'order': { // anyone: the order's own invoice, once (staff can resend)
        const { data: o } = await db.from('merch_orders').select('*').eq('id', b.id).single();
        if (!o || (o.invoice_status?.startsWith('Sent') && !staff)) return json({ ok: false, reason: 'already-sent' });
        const L = await orderLook(o);
        const first = String(o.name).split(' ')[0];
        const text = `Hi ${first}, great pick! Your SHERO gear is reserved for you.\n\n**Pay within 15 minutes** to lock it in: scan the QR code below, then send your payment screenshot with the button. After 15 minutes, unpaid items go back to the shop. ${L.delivery ? 'We ship it as soon as your payment is confirmed. **Expect delivery in 5–15 days.**' : "We'll email you as soon as it's ready to pick up."}`;
        const r = await sendEmail([o.email], `Your SHERO order is reserved \u00b7 ${peso(o.total_php)}`, text, false, { who: o.name, heading: `Thanks for your order, ${first}!`, cta: { label: 'Pay and send screenshot', url: `${APP}/shop/order/${o.id}` },
          look: { eyebrow: 'Order', banner: { emoji: '', kicker: 'Order received', title: 'Great', accent: 'pick!' }, items: L.items, perks: L.perks, rows: L.rows, total: L.total, qr: true, preheader: L.perks[0] ? plain(L.perks[0]) : 'Your SHERO order is reserved' } });
        if (r.ok) await db.from('merch_orders').update({ invoice_status: 'Sent ' + new Date().toISOString().slice(0, 10) }).eq('id', o.id);
        // Staff hear about an order only once it is paid (case 'order-paid'), not when it is placed (Perj, 2026-12-24).
        return json(r);
      }
      case 'order-paid': { // anyone: the customer sent their payment screenshot; tell admins once
        const { data: o } = await db.from('merch_orders').select('id,name,total_php,status').eq('id', b.id).maybeSingle();
        if (!o || o.status !== 'For verification' || !await once(`order-paid:${o.id}`)) return json({ ok: true, already: true });
        return json(await push(await roleEmails(['admin']), 'New paid order', `${o.name} · ${peso(o.total_php)} · check the screenshot`, '/admin/merch?t=Orders&v=To+check'));
      }
      case 'order-status': { // staff: tell the customer their order is paid, ready, shipped, done or cancelled (once per status)
        if (!staff) return json({ ok: false, reason: 'staff-only' }, 403);
        const { data: o } = await db.from('merch_orders').select('*').eq('id', b.id).single();
        if (!o || o.status_emailed === o.status || !/@/.test(o.email ?? '') || o.email.endsWith('.local')) return json({ ok: false, reason: 'nothing-to-send' });
        const pickup = !String(o.fulfillment ?? '').startsWith('Delivery');
        const pre = (o.items as { preorder?: boolean }[]).some(i => i.preorder);
        const M: Record<string, [string, string, string]> = {
          'Paid': ['Payment received', 'We got your payment. Thank you!', pre ? 'Your pre-order items are now being made. We will email you again when they are ' + (pickup ? 'ready to pick up.' : 'on the way.') : 'We are preparing your order and will email you when it is ' + (pickup ? 'ready to pick up.' : 'on the way.')],
          'Ready for pickup': ['Ready for pickup', 'Your order is ready!', 'Pick it up at SHERO Taekwondo during class hours. Just give your name at the front desk.'],
          'Shipped': ['On the way', 'Your order has shipped!', 'It is on its way to the address you gave us. Expect it within 5–15 days.'],
          'Completed': ['Order complete', 'Enjoy your SHERO gear!', 'Thank you for supporting SHERO. See you on the mat!'],
          'Cancelled': ['Order cancelled', 'Your order was cancelled', 'If you think this is a mistake, just reply to this email.'],
        };
        const m = M[o.status]; if (!m) return json({ ok: false, reason: 'no-email-for-status' });
        const note = o.notes ? `\n\nNote from SHERO: ${o.notes}` : '';
        const L = await orderLook(o);
        const r = await sendEmail([o.email], `Your SHERO order · ${m[0]}`, `Hi ${o.name},\n\n${m[2]}${note}\n\nThank you,\nSHERO`, false, { who: o.name, heading: m[1],
          cta: { label: 'View your order', url: `${APP}/shop/order/${o.id}` },
          look: { eyebrow: 'Order · ' + m[0], items: L.items, perks: o.status === 'Ready for pickup' ? [`Pick up at **SHERO Taekwondo**, ${L.studio}`] : o.status === 'Paid' ? L.perks : [], rows: L.rows, total: L.total } });
        if (r.ok) await db.from('merch_orders').update({ status_emailed: o.status }).eq('id', o.id);
        await push([o.email], 'SHERO order · ' + m[0], m[1], '/member/shop');
        return json(r);
      }
      case 'registration': { // anyone: receipt for their own registration, once
        const { data: g } = await db.from('registration_requests').select('*').eq('id', b.id).single();
        if (!g || g.receipt_email_status) return json({ ok: false, reason: 'already-sent' });
        const who = [g.first_name, g.last_name].filter(Boolean).join(' ');
        const text = `Hi,\n\nThank you for registering with SHERO! We've received ${who}'s registration${g.proof_path ? ' and your payment screenshot' : ''}. Our team will check it shortly.\n\nWe'll email you as soon as the enrolment is confirmed.\n\nThank you,\nSHERO`;
        const signed = g.waiver_name ? `\n\n**Your signed SHERO agreement and waiver**\nSigned by ${g.waiver_name} on ${new Date(g.waiver_signed_at ?? Date.now()).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'long', timeStyle: 'short' })} for ${who}.\n\n${g.waiver_text ?? ''}` : '';
        const r = await sendEmail([g.email], 'SHERO registration received', text + `\n\nPackage: ${g.package ?? ''}\nPreferred start: ${g.preferred_start ?? ''}` + signed, false, { who, heading: `Welcome to SHERO, ${g.first_name ?? who}!`,
          look: { eyebrow: 'Registration', banner: { emoji: '🥋', kicker: 'Registration received', title: 'Welcome to the family' }, rows: [['Student', who], ['Package', String(g.package ?? '—')], ['Preferred start', String(g.preferred_start ?? '—')]] } });
        await db.from('registration_requests').update({ receipt_email_status: r.ok ? 'Sent' : 'Not sent' }).eq('id', g.id);
        await push(await roleEmails(['admin']), 'New registration', [g.first_name, g.last_name].filter(Boolean).join(' '), '/admin/members?t=Registrations');
        return json(r);
      }
      case 'welcome': { // a new account: welcome email, once per email
        if (!email || !await once(`welcome:${email}`)) return json({ ok: true, already: true });
        return json(await sendEmail([email], 'Welcome to the SHERO app', `Hi!\n\nYour SHERO account is ready. Here's what you can do in the app:\n- **Join SHERO classes**: register a student, pick a package and class times\n- **Shop** SHERO merch, uniforms and gear\n- **Rent the studio** for your own group\n- See the schedule, pay invoices and get updates in one place\n\nAdd the app to your home screen so it opens like a normal app.\n\nSee you on the mat!\nSHERO`, false,
          { heading: 'Welcome to SHERO!', cta: { label: 'Open the SHERO app', url: `${APP}/member/home` }, look: { eyebrow: 'Welcome', banner: { emoji: '🥋', kicker: 'Account created', title: 'Welcome to SHERO' } } }));
      }
      case 'enrolled': { // staff: a registration was approved; tell the family the student is in
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const { data: g } = await db.from('registration_requests').select('*').eq('id', b.id).single();
        if (!g || !await once(`enrolled:${g.id}`)) return json({ ok: true, already: true });
        const who = [g.first_name, g.last_name].filter(Boolean).join(' ');
        const cls = (g.preferred_class_labels ?? []) as string[];
        const r = await sendEmail([g.email], `${g.first_name ?? who} is enrolled at SHERO!`, `Great news! **${who}** is now enrolled at SHERO Taekwondo.\n\n${cls.length ? 'Classes:\n' + cls.map(c => '- ' + c).join('\n') + '\n\n' : ''}${g.proof_path ? `We checked your payment for **${g.package ?? 'your package'}**. Thank you!\n\n` : ''}**Your SHERO app login:** tap the button below, then tap **Email me a link to set my password**. Use this email (${g.email}). You'll see the schedule, payments and updates there.${g.charge_id && !g.proof_path ? ' Your first invoice is in a separate email.' : ''}\n\nWhat to bring: water, a towel, and comfortable clothes (or your dobok).\n\nSee you on the mat!\nSHERO`, false,
          { who, heading: `Welcome to the SHERO family, ${g.first_name ?? who}!`, cta: { label: 'Set up your app login', url: `${APP}/?email=${encodeURIComponent(g.email)}` },
            look: { eyebrow: 'Enrolment', banner: { emoji: '🎉', kicker: 'Enrolment confirmed', title: who }, rows: [['Student', who], ['Package', String(g.package ?? '—')], ['Start', String(g.preferred_start ?? 'Your first class')], ['Agreement', g.waiver_name ? `Signed by ${g.waiver_name}` : 'Not signed yet']] } });
        await push([g.email], 'Enrolment confirmed', `${who} is enrolled at SHERO.`, '/member/home');
        return json(r);
      }
      case 'contact': { // anyone: a "Contact us" message goes to the studio inbox (reply goes straight to the sender), with a receipt to the sender
        const { data: m } = await db.from('contact_messages').select('*').eq('id', b.id).maybeSingle();
        if (!m || !await once(`contact:${b.id}`)) return json({ ok: true, already: true });
        const rows: [string, string][] = [['Name', m.name], ['Email', m.email], ['Viber / mobile', m.mobile ?? '—'], ['Topic', m.topic ?? '—']];
        const r = await sendEmail([REPLY_TO], `Website message from ${m.name}${m.topic ? ' · ' + m.topic : ''}`, `${m.message}\n\nReply to this email to answer ${m.name} directly.`, false,
          { who: m.name, heading: `New message from ${m.name}`, replyTo: m.email, cta: { label: 'See it in the app', url: `${APP}/admin/members?t=Requests&v=Messages` }, look: { eyebrow: 'Contact us', rows } });
        await sendEmail([m.email], 'We got your message · SHERO', `Hi ${String(m.name).split(' ')[0]},\n\nThank you for reaching out to SHERO! We received your message and will get back to you soon, usually within a day.\n\nYour message:\n${m.message}`, false,
          { who: m.name, heading: 'Thanks for your message!', look: { eyebrow: 'Contact us' } });
        await push(await roleEmails(['admin']), 'New website message', `${m.name}${m.topic ? ' · ' + m.topic : ''}`, '/admin/members?t=Requests&v=Messages');
        return json(r);
      }
      case 'rental-public': { // anyone: receipt for a studio rental booked without an account (once), and tell admin
        const { data: rs } = await db.from('studio_rentals').select('*').eq('series_id', b.id).eq('status', 'For verification').order('date');
        if (!rs?.length || !await once(`rental-public:${b.id}`)) return json({ ok: true, already: true });
        const r0 = rs[0];
        const t12 = (x: string) => { const [h, m] = String(x).slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
        const fd = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
        const total = rs.reduce((n, x) => n + Number(x.total_php ?? 0), 0);
        const rows: [string, string][] = [['Name', r0.client_name], ['For', r0.activity ?? 'Studio rental'], [rs.length === 1 ? 'Date' : 'Dates', rs.map(x => fd(x.date)).join(', ').slice(0, 200)], ['Time', `${t12(r0.start_time)} to ${t12(r0.end_time)}`]];
        const r = await sendEmail([r0.requested_by], 'Studio rental received · SHERO', `Thank you for booking the SHERO studio!\n\nWe received your payment screenshot. We'll check it and email you the confirmation, usually within a day.\n\n**Where:** SHERO Taekwondo, BGC, Taguig. Please come on time and wear clean indoor shoes or go barefoot on the mat.`, false,
          { who: r0.client_name, heading: 'Your studio booking is in!', look: { eyebrow: 'Studio rental', rows, total: ['Paid', peso(total)] } });
        await push(await roleEmails(['admin']), 'New studio rental to confirm', `${r0.client_name} · ${fd(r0.date)}${rs.length > 1 ? ` + ${rs.length - 1} more` : ''}`, '/admin/schedule?t=Bookings');
        return json(r);
      }
      case 'trial-moved': // the class was cancelled: ask the family to pick a new date (staff or the database)
      case 'trial-rescheduled': // the family moved the trial to a new date
      case 'trial': { // trial class: receipt when booked (anyone, once); confirmed / rejected / invite to register (staff)
        const { data: t } = await db.from('trial_bookings').select('*').eq('id', b.id).maybeSingle();
        if (!t) return json({ ok: false, reason: 'not-found' }, 404);
        const { data: ck } = await db.from('server_secrets').select('value').eq('key', 'cron').maybeSingle();
        const system = !!ck && req.headers.get('x-cron-key') === ck.value;
        const ev = b.kind === 'trial-moved' ? 'moved' : b.kind === 'trial-rescheduled' ? 'rescheduled' : t.status;
        if (ev === 'moved' && !(staff || system)) return json({ ok: false, reason: 'not-allowed' }, 403);
        if (ev === 'rescheduled' && !t.rescheduled_from) return json({ ok: false, reason: 'not-rescheduled' });
        if (ev !== 'moved' && ev !== 'rescheduled' && t.status !== 'For verification' && !staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        if (!await once(`trial:${t.id}:${ev}:${ev === 'moved' || ev === 'rescheduled' ? t.class_date : ''}`)) return json({ ok: true, already: true });
        const manage = { label: 'View or change the date', url: `${APP}/trial/${t.id}` };
        const when = new Date(t.class_date + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
        const { data: sl } = await db.from('class_slots').select('start_time,end_time').eq('id', t.slot_id).maybeSingle();
        const t12 = (x: string) => { const [h, m] = String(x).slice(0, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
        const time = sl ? `${t12(sl.start_time)} to ${t12(sl.end_time)}` : '';
        const rows: [string, string][] = [['Student', t.student_name], ['Class', t.class_label ?? 'Trial class'], ['Date', when], ['Time', time]];
        const first = String(t.student_name).split(' ')[0];
        const bring = '**What to bring:** water, a towel, and comfortable clothes (shirt and jogging pants). No shoes on the mat. Please come 10 minutes early.\n\n**Where:** SHERO Taekwondo, BGC, Taguig.';
        let r;
        if (ev === 'moved') {
          r = await sendEmail([t.email], `${first}'s trial class on ${when} is cancelled`, `Sorry! The class on ${when} was cancelled, so ${first}'s trial needs a new date. Your payment stays with the booking.\n\nPlease pick a new date using the button below.`, false,
            { who: t.student_name, heading: 'Please pick a new date', cta: { label: 'Pick a new date', url: manage.url }, look: { eyebrow: 'Trial class', rows } });
          await push(await roleEmails(['admin']), 'Trial needs a new date', `${t.student_name} · class on ${when} was cancelled`, '/admin/members?t=Requests&v=Trials');
        } else if (ev === 'rescheduled') {
          r = await sendEmail([t.email], `New date for ${first}'s trial class · ${when}`, `${first}'s trial class is moved to the new date below. See you on the mat!\n\n${bring}`, false,
            { who: t.student_name, heading: 'Your trial class is moved', cta: manage, look: { eyebrow: 'Trial class', rows } });
          await push(await roleEmails(['admin']), 'Trial class rescheduled', `${t.student_name} · now ${when}`, '/admin/members?t=Requests&v=Trials');
        } else if (t.status === 'For verification') {
          r = await sendEmail([t.email], `Trial class booked for ${first} · ${when}`, `Thank you for booking a trial class with SHERO!\n\nWe received your payment screenshot. We'll check it and email you the confirmation, usually within a day.\n\n${bring}`, false,
            { who: t.student_name, heading: `${first}'s trial class is booked!`, cta: manage, look: { eyebrow: 'Trial class', rows, total: ['Paid', peso(t.amount_php)] } });
          await push(await roleEmails(['admin']), 'New trial class booking', `${t.student_name} · ${when}`, '/admin/members?t=Requests&v=Trials');
        } else if (t.status === 'Confirmed') {
          r = await sendEmail([t.email], `Confirmed: ${first}'s SHERO trial class · ${when}`, `Your payment is confirmed and ${first}'s trial class is all set. See you on the mat!\n\n${bring}`, false,
            { who: t.student_name, heading: 'See you on the mat!', cta: manage, look: { eyebrow: 'Trial class', banner: { emoji: '🥋', kicker: 'Trial class confirmed', title: first }, rows, total: ['Paid', peso(t.amount_php)] } });
        } else if (t.status === 'Rejected') {
          r = await sendEmail([t.email], `About ${first}'s SHERO trial class`, `We couldn't match your payment for ${first}'s trial class on ${when}. Please reply to this email with your payment screenshot or reference number and we'll sort it out.`, false,
            { who: t.student_name, heading: 'We could not confirm your payment', look: { eyebrow: 'Trial class', rows } });
        } else if (t.status === 'Invited') {
          r = await sendEmail([t.email], `Ready to join SHERO, ${first}?`, `Thank you for trying a class with us! We loved having ${first} on the mat.\n\nTo keep training, register for regular classes and pick the package that fits you. It only takes a few minutes.\n\nSee you soon!\nSHERO`, false,
            { who: t.student_name, heading: `Keep training with SHERO, ${first}!`, cta: { label: 'Register for classes', url: `${APP}/register` }, look: { eyebrow: 'Join SHERO' } });
        } else return json({ ok: false, reason: 'nothing-to-send' });
        return json(r);
      }
      case 'payslip': { // staff: tell a coach they were paid, with the breakdown (sent only to the coach's own email on file)
        // A sample payslip (made-up numbers, nothing saved) can be sent with the server's cron key, for testing.
        const { data: ck } = await db.from('server_secrets').select('value').eq('key', 'cron').maybeSingle();
        const sample = ck && req.headers.get('x-cron-key') === ck.value && b.sample && typeof b.sample === 'object' ? b.sample : null;
        if (!staff && !sample) return json({ ok: false, reason: 'not-allowed' }, 403);
        const { data: run } = sample ? { data: sample } : await db.from('payroll_runs').select('*').eq('id', b.run_id).single();
        if (!run) return json({ ok: false, reason: 'not-found' }, 404);
        const { data: co } = await db.from('coaches').select('name,email').eq('id', run.coach_id).single();
        const to = String(co?.email ?? '').toLowerCase();
        if (!/@/.test(to)) return json({ ok: false, reason: 'no-email' });
        const fd = (d: string) => new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
        const period = `${fd(run.period_start)} to ${fd(run.period_end)}`;
        const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 80) as { label?: string; amount?: string }[];
        const rows: [string, string][] = lines.map(l => [String(l.label ?? '').slice(0, 90), String(l.amount ?? '').slice(0, 30)]);
        rows.push(['Paid on', run.paid_on ? fd(run.paid_on) : fd(manila())]);
        if (run.paid_method) rows.push(['Paid by', String(run.paid_method)]);
        const first = String(co?.name ?? 'Coach').replace(/^Coach\s+/i, '');
        const payDay = new Date(String(run.period_end).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'long', day: 'numeric', timeZone: 'UTC' });
        const r = await sendEmail([to], `Payslip for ${payDay}`, `Hi Coach ${first},\n\nYour pay for **${period}** has been sent. Thank you for all your hard work on the mat!\n\nHere's the breakdown. If anything looks off, just reply to this email.\n\nSHERO`, false,
          { heading: 'You have been paid!', cta: { label: 'Open the SHERO app', url: `${APP}/coach/today` },
            look: { eyebrow: 'Payslip', rows, total: ['Total paid', peso(run.total_php)], preheader: `${peso(run.total_php)} for ${period}` } });
        if (r.ok && !sample) await db.from('payroll_runs').update({ payslip_sent_at: new Date().toISOString() }).eq('id', run.id);
        await push([to], 'You have been paid', `${peso(run.total_php)} for ${period}. See your payslip in your email.`, '/coach/today');
        return json(r);
      }
      case 'paid-receipt': { // staff: a payment was recorded by hand (Mark as paid); email the family a receipt
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const { data: c } = await db.from('charge_balances').select('*').eq('id', b.id).single();
        if (!c) return json({ ok: false, reason: 'not-found' }, 404);
        const { data: s } = await db.from('students').select('name,guardian_emails,student_emails').eq('id', c.student_id).single();
        const sent = String(c.invoice_sent_to ?? '').split(/[,\s]+/).filter(e => /@/.test(e));
        const to = [...new Set((sent.length ? sent : [...(s?.guardian_emails ?? []), ...(s?.student_emails ?? [])]).map((e: string) => e.toLowerCase()))].filter(e => /@/.test(e) && !e.endsWith('.local'));
        if (!to.length) return json({ ok: false, reason: 'no-email' });
        if (Number(c.balance_php) <= 0) await once(`paid:${c.id}`); // this email is the thank-you
        const amt = Number(b.amount) > 0 ? Number(b.amount) : Number(c.paid_php);
        const r = await sendEmail(to, 'Payment received \u00b7 SHERO', `Thank you! We've received your payment of **${peso(amt)}** for ${c.description}.${Number(c.balance_php) > 0 ? `\n\nRemaining balance: ${peso(c.balance_php)}.` : '\n\nThis invoice is now **paid in full**.'}\n\nThank you for training with SHERO!`, false,
          { heading: 'Payment received', cta: { label: 'See your payments', url: `${APP}/member/payments` },
            look: { eyebrow: 'Payment', rows: [['Student', s?.name ?? '\u2014'], ['For', c.description], ['Paid by', String(b.method ?? '\u2014').slice(0, 60)], ['Date paid', String(b.date ?? manila()).slice(0, 10)], ['Balance left', peso(Math.max(0, Number(c.balance_php)))]], total: ['Paid', peso(amt)] } });
        await push(to, 'Payment received', `${peso(amt)} \u00b7 ${c.description}`, '/member/payments');
        return json(r);
      }
      case 'rental-invoice-view': // staff: preview a studio rental invoice (the dates picked)
      case 'rental-invoice': { // staff: email it to the renter
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).slice(0, 100);
        const { data: rs } = await db.from('studio_rentals').select('*').in('id', ids).order('date');
        if (!rs?.length) return json({ ok: false, reason: 'not-found' }, 404);
        const to = String(b.to ?? rs[0].requested_by ?? '').trim().toLowerCase();
        const { data: pi } = await db.from('app_settings').select('value').eq('key', 'payment_instructions').maybeSingle();
        const inv = rentalInvoiceHtml(rs as Rent[], to, pi?.value ?? '');
        if (b.kind === 'rental-invoice-view') return json({ ok: true, html: inv.html, subject: inv.subject, no: inv.no });
        if (!/@/.test(to)) return json({ ok: false, reason: 'no-email' });
        const r = await sendEmail([to], inv.subject, inv.text, false, { html: inv.html, who: rs[0].client_name });
        if (r.ok) await db.from('studio_rentals').update({ invoice_sent_at: new Date().toISOString(), invoice_sent_to: to }).in('id', ids);
        return json(r);
      }
      case 'proof-approved': { // finance: tell the family their payment was received
        if (!staff) return json({ ok: false, reason: 'not-allowed' }, 403);
        const { data: pr } = await db.from('payment_proofs').select('*').eq('id', b.id).single();
        if (!pr || !pr.submitted_by || !await once(`proof-ok:${pr.id}`)) return json({ ok: true, already: true });
        const { data: c } = await db.from('charge_balances').select('*').eq('id', pr.charge_id).single();
        if (c && Number(c.balance_php) <= 0) await once(`paid:${c.id}`); // this email is the thank-you
        const { data: s } = c ? await db.from('students').select('name').eq('id', c.student_id).single() : { data: null };
        const r = await sendEmail([pr.submitted_by], 'Payment received · SHERO', `Thank you! We've received your payment of **${peso(pr.amount_php)}**${c ? ` for ${c.description}` : ''}.${c && Number(c.balance_php) > 0 ? `\n\nRemaining balance: ${peso(c.balance_php)}.` : ''}\n\nThank you for training with SHERO!`, false,
          { heading: 'Payment received', cta: { label: 'See your payments', url: `${APP}/member/payments` },
            look: { eyebrow: 'Payment', rows: [['Student', s?.name ?? '—'], ['For', c?.description ?? '—'], ['Reference', pr.reference ?? '—'], ['Date paid', String(pr.payment_date ?? '')]], total: ['Paid', peso(pr.amount_php)] } });
        await push([pr.submitted_by], 'Payment received', `${peso(pr.amount_php)}${c ? ' · ' + c.description : ''}`, '/member/payments');
        return json(r);
      }
      case 'alert': { // signed-in users: tell staff something needs review (fixed messages only)
        if (!email) return json({ ok: false, reason: 'sign-in' }, 401);
        const A: Record<string, [string[], string, string, string]> = {
          proof: [['finance'], 'Payment screenshot to check', 'A family sent a payment screenshot.', '/finance/proofs'],
          'class-booking': [['admin'], 'New class booking', 'A family booked a class on their package.', '/admin/schedule?t=Bookings&v=Class+bookings'],
          'family-request': [['admin'], 'New family request', 'A family sent a class or package request.', '/admin/members?t=Family%20requests'],
          'coach-request': [['admin'], 'New coach request', 'A coach sent a leave, availability or private class request.', '/admin/coaches?t=Requests'],
          booking: [['admin'], 'New booking request', 'A member asked to book the studio or a private class.', '/admin/schedule?t=Bookings'],
          'private-declined': [['admin'], 'Coach declined a private class', 'Pick another coach for the private class request.', '/admin/schedule?t=Bookings&v=Private+classes'],
        };
        const a = A[b.type]; if (!a) return json({ ok: false }, 400);
        // Fixed receipts to the person who acted (only ever their own address).
        const R: Record<string, [string, string, string]> = {
          proof: ['We got your payment screenshot', 'Payment screenshot received', 'Thank you! We received your payment screenshot. SHERO will check it and update your balance, usually within a day. We will email you once it is confirmed.'],
          'family-request': ['We got your request', 'Request received', 'Thank you! We received your request. SHERO will review it and let you know by email and in the app.'],
          'class-booking': ['Class booked', 'Your class is booked', 'Your class is booked and included in your package. See you on the mat! You can cancel in the app until the class starts.'],
        };
        if (R[b.type]) { const [h, subj, t] = R[b.type]; await sendEmail([email], `${subj} · SHERO`, t, false, { heading: h, cta: { label: 'Open the SHERO app', url: `${APP}/member/home` }, look: { eyebrow: subj } }); }
        // A family's request: also email them a receipt (only ever to their own address).
        const rc = b.type === 'booking' && b.receipt && typeof b.receipt === 'object' ? b.receipt : null;
        if (rc) {
          const str = (x: unknown, n = 80) => String(x ?? '').slice(0, n);
          const rental = rc.kind === 'rental';
          const when = new Date(str(rc.date, 10) + 'T00:00:00Z').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
          const t12 = (t: string) => { const [h, m] = str(t, 5).split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
          const rows: [string, string][] = [[rental ? 'Activity' : 'Student', str(rc.who) || '—'], ['Date', when], ['Time', `${t12(rc.start)} to ${t12(rc.end)}`]];
          if (rental) rows.push(['People coming', String(Number(rc.people) || 0)]);
          const steps = rental
            ? 'Your time is on hold for 24 hours. To confirm it, pay under Payments in the SHERO app and upload your payment screenshot. SHERO checks it and emails you the confirmation.'
            : 'What happens next:\n1. SHERO checks the time and assigns a coach.\n2. The coach confirms.\n3. You get the invoice by email. Your private class is booked once it is paid.';
          await sendEmail([email], rental ? 'Studio rental request received' : 'Private class request received', `Thank you! We received your request.\n\n${steps}`, false,
            { heading: rental ? 'Your studio time is on hold' : 'We got your private class request', cta: rental ? { label: 'Pay to confirm', url: `${APP}/member/payments` } : { label: 'See it in the app', url: `${APP}/member/schedule` }, look: { qr: rental, eyebrow: 'Request', rows } });
        }
        return json(await push(await roleEmails(a[0]), a[1], a[2], a[3]));
      }
    }
    return json({ ok: false, reason: 'unknown' }, 400);
  } catch (e) {
    return json({ ok: false, reason: String(e) }, 500);
  }
});
