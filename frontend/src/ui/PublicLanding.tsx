import { ArrowRight, BriefcaseBusiness, FileText, ShieldCheck, Sparkles } from 'lucide-react';

export default function PublicLanding({ onSignIn, onRegister, onDemo, busy }: { onSignIn: () => void; onRegister: () => void; onDemo: () => void; busy: boolean }) {
  return <div className="public-landing">
    <header className="landing-nav">
      <div className="brand"><span className="brandmark"><Sparkles size={17}/></span> applypilot <span className="brandai">AI</span></div>
      <nav aria-label="Public navigation">
        <a href="#how-it-works">How it works</a>
        <a href="https://github.com/yme2096/ApplyPilot" target="_blank" rel="noreferrer">GitHub</a>
        <button className="button outline" onClick={onSignIn}>Sign in</button>
      </nav>
    </header>
    <main>
      <section className="landing-hero">
        <div className="eyebrow">YOUR CAREER, WITH CLARITY</div>
        <h1>Prepare thoughtful job applications in one workspace.</h1>
        <p>Discover opportunities, check your fit, tailor evidence-based resumes and keep track of applications. You stay in control of every submission.</p>
        <div className="landing-actions">
          <button className="button dark" onClick={onDemo} disabled={busy}>Try Live Demo <ArrowRight size={16}/></button>
          <button className="button outline" onClick={onRegister}>Create account</button>
          <a className="button outline" href="#how-it-works">Explore how it works</a>
        </div>
      </section>
      <section id="how-it-works" className="landing-steps">
        <h2>How ApplyPilot works</h2>
        <div className="landing-grid">
          <article><BriefcaseBusiness/><h3>Discover and match</h3><p>Search public job sources and review eligibility against your verified profile.</p></article>
          <article><FileText/><h3>Prepare your resume</h3><p>Customize a resume for a role using your existing evidence, then review the PDF and application draft.</p></article>
          <article><ShieldCheck/><h3>Stay in control</h3><p>Private candidate data stays in the backend. AI assists with sanitized commands; you review and submit applications.</p></article>
        </div>
      </section>
    </main>
  </div>;
}
