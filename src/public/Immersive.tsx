import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

// Full-screen public page (trial, registration, studio rental): plum hero, then the form.
// Phones: one column, big touch targets, the submit button stays in reach. Tablets and laptops: "How it works" beside the form.
export default function ImmersivePage({ tab, kicker, title, lead, facts = [], steps = [], children }:
  { tab: string; kicker: string; title: string; lead: ReactNode; facts?: [string, string][]; steps?: string[]; children: ReactNode }) {
  return <div className="screen public imm">
    <header className="appbar"><Link to="/"><img src="/logo-white.png" alt="SHERO" /></Link><span className="switch" style={{ backgroundImage: 'none', paddingRight: 11 }}>{tab}</span>
      <span className="grow" /><Link className="btn ghost sm onplum" to="/">Sign in</Link></header>
    <main className="view">
      <section className="imm-hero"><div className="imm-in">
        <div className="imm-kicker">{kicker}</div>
        <h1>{title}</h1>
        <p>{lead}</p>
        {!!facts.length && <ul className="imm-facts">{facts.map(([k, v]) => <li key={k}><b>{v}</b><span>{k}</span></li>)}</ul>}
      </div></section>
      <div className="imm-body">
        <div className="imm-main">{children}</div>
        {!!steps.length && <aside className="imm-aside">
          <div className="card"><b>How it works</b><ol className="imm-steps">{steps.map(s => <li key={s}>{s}</li>)}</ol></div>
          <div className="card"><p className="small" style={{ margin: 0 }}>Questions? <a href="/contact">Send us a message</a> or email <a href="mailto:info@shero.com.ph">info@shero.com.ph</a>.</p></div>
        </aside>}
      </div>
    </main>
  </div>;
}
