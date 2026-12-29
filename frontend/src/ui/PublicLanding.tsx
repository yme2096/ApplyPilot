import { ArrowRight, Sparkles } from 'lucide-react';

export default function PublicLanding({ onSignIn, onRegister, onDemo, busy }: { onSignIn: () => void; onRegister: () => void; onDemo: () => void; busy: boolean }) {
  return <div className="public-landing neutral-landing">
    <header className="landing-nav">
      <div className="brand"><span className="brandmark"><Sparkles size={17}/></span> ApplyPilot</div>
      <nav aria-label="Public navigation"><button className="button outline" onClick={onSignIn}>Sign in</button></nav>
    </header>
    <main><section className="landing-hero">
      <h1>ApplyPilot</h1>
      <p>Job recommendations, resumes and application tracking.</p>
      <div className="landing-actions">
        <button className="button dark" onClick={onDemo} disabled={busy}>Try Live Demo <ArrowRight size={16}/></button>
        <button className="button outline" onClick={onRegister}>Create account</button>
      </div>
    </section></main>
  </div>;
}
