import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

// Public page (trial, registration, studio rental): a real SHERO photo across the top with a plain headline, then the form.
// Without a photo the top is plain SHERO plum.
export default function ImmersivePage({ tab, kicker, title, lead, photo, children }:
  { tab: string; kicker: string; title: ReactNode; lead: ReactNode; photo?: string; children: ReactNode }) {
  return <div className="screen public imm">
    <header className="appbar"><Link to="/"><img src="/logo-white.png" alt="SHERO" /></Link><span className="switch" style={{ backgroundImage: 'none', paddingRight: 11 }}>{tab}</span>
      <span className="grow" /><Link className="btn ghost sm onplum" to="/">Sign in</Link></header>
    <main className="view">
      <section className={'imm-hero' + (photo ? ' has-photo' : '')} style={photo ? { backgroundImage: `url(${photo})` } : undefined}><div className="imm-in">
        <div className="imm-kicker">{kicker}</div>
        <h1>{title}</h1>
        <p>{lead}</p>
      </div></section>
      <div className="imm-body">
        <div className="imm-main">{children}</div>
        <p className="small imm-foot">Questions? <a href="/contact">Send us a message</a> or email <a href="mailto:info@shero.com.ph">info@shero.com.ph</a>.</p>
      </div>
    </main>
  </div>;
}
