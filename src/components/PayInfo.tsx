import { supabase } from '../lib/supabase';
import { useLoad } from '../lib/useQuery';

export type Qr = { label: string; path: string };
export const qrUrl = (p: string) => supabase.storage.from('merch').getPublicUrl(p).data.publicUrl;

// The studio's QR codes and account details, shown wherever someone pays.
export default function PayInfo() {
  const { data } = useLoad('payinfo2', async () => (await supabase.rpc('payment_details')).data as { text: string | null; qr: Qr[] } | null);
  if (!data || (!data.qr?.length && !data.text)) return <div className="small">Pay through GCash or bank transfer, then upload your screenshot below.</div>;
  return <div className="notice"><b>Scan to pay</b>
    {!!data.qr?.length && <div className="qrgrid">{data.qr.map(q => <figure key={q.path} className="qr"><a href={qrUrl(q.path)} target="_blank" rel="noopener"><img src={qrUrl(q.path)} alt={q.label + ' QR code'} /></a><figcaption>{q.label}</figcaption></figure>)}</div>}
    {data.text && <p style={{ whiteSpace: 'pre-line' }}>{data.text}</p>}
    <p className="small">Tip: take a screenshot of the QR code and open it in your GCash or bank app.</p>
  </div>;
}
