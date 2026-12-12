import Link from "next/link";
import { ArrowUpRight, AudioLines, ChevronDown } from "lucide-react";
import LandingMotion from "@/components/landing/LandingMotion";
import ParticleWave from "@/components/landing/ParticleWave";
import { auth, signOut } from "@/auth";
import "./css/landing.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Vela | A voice for every conversation",
  description: "Meet a voice companion for live, natural conversation.",
};

const features = [
  { title: "Choose a companion", copy: "Find a voice and personality that fits the conversation you want to have.", detail: "01 / CHOOSE" },
  { title: "Speak in real time", copy: "Start a live voice session and talk without typing through a chat window.", detail: "02 / CONNECT" },
  { title: "Stay in the moment", copy: "A focused space for the conversation, with clear controls when you need them.", detail: "03 / TALK" },
];

export default async function Home() {
  const session = await auth();
  return (
    <main className="landing-page">
      <LandingMotion />
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-grid" aria-hidden="true" />
        <ParticleWave />
        <header className="landing-nav" data-reveal="nav">
          <Link href="/" className="landing-brand" aria-label="Vela home">
            <span className="landing-brand-mark"><AudioLines size={17} strokeWidth={2.1} /></span><span>Vela</span>
          </Link>
          <nav aria-label="Main navigation" className="landing-nav-links">
            <a href="#how-it-works">How it works</a><a href="#about">About Vela</a>
          </nav>
          <div className="landing-nav-actions">
            {session?.user ? (
              <><Link href="/app" className="landing-nav-cta">Open Vela <ArrowUpRight size={15} /></Link><form action={async () => { "use server"; await signOut({ redirectTo: "/" }); }}><button type="submit" className="landing-signin">Log out</button></form></>
            ) : <><Link href="/auth?mode=signin" className="landing-signin">Log in</Link><Link href="/auth?mode=signup" className="landing-nav-cta">Get started <ArrowUpRight size={15} /></Link></>}
          </div>
        </header>
        <div className="landing-hero-copy">
          <p className="landing-kicker" data-reveal="hero">Live voice companions</p>
          <h1 id="landing-title" data-reveal="hero">Conversation,<br />with a pulse.</h1>
          <p className="landing-lede" data-reveal="hero">Meet a voice companion built for real-time conversation. Choose who to talk to, connect, and let the moment unfold.</p>
          <div className="landing-hero-actions" data-reveal="hero">
            {session?.user ? <Link href="/app" className="landing-primary-cta">Choose a companion <ArrowUpRight size={18} /></Link> : <Link href="/auth?mode=signup" className="landing-primary-cta">Get started <ArrowUpRight size={18} /></Link>}
            <a href="#how-it-works" className="landing-secondary-cta">How it works</a>
          </div>
        </div>
        <a href="#how-it-works" className="landing-scroll" aria-label="Scroll to how it works"><span>Explore the platform</span><ChevronDown size={17} /></a>
        <div className="landing-hero-edge" aria-hidden="true"><span>Closer through conversation</span><span>01 / 02</span></div>
      </section>
      <section className="landing-overview" id="how-it-works" aria-labelledby="overview-title">
        <div className="landing-overview-intro" data-scroll-reveal>
          <p className="landing-section-index">The platform</p>
          <h2 id="overview-title">A space to speak<br />and be heard.</h2>
          <p>Vela keeps the technology out of the way. Pick a companion, join a live conversation, and focus on what you want to say.</p>
        </div>
        <div className="landing-feature-list">
          {features.map((feature) => (
            <article className="landing-feature" key={feature.title} data-scroll-reveal>
              <span className="landing-feature-number">{feature.detail}</span>
              <div><h3>{feature.title}</h3><p>{feature.copy}</p></div>
              <ArrowUpRight size={19} aria-hidden="true" />
            </article>
          ))}
        </div>
      </section>
      <section className="landing-close" id="about" aria-labelledby="landing-close-title">
        <div data-scroll-reveal><p className="landing-section-index">Your conversation starts here</p><h2 id="landing-close-title">Ready when you are.</h2>{session?.user ? <Link href="/app" className="landing-primary-cta">Choose a companion <ArrowUpRight size={18} /></Link> : <Link href="/auth?mode=signup" className="landing-primary-cta">Create an account <ArrowUpRight size={18} /></Link>}</div>
      </section>
      <footer className="landing-footer">
        <Link href="/" className="landing-brand"><span className="landing-brand-mark"><AudioLines size={16} /></span><span>Vela</span></Link>
        <span>Make room for conversation.</span>
        <div><a href="#how-it-works">How it works</a>{!session?.user && <Link href="/auth?mode=signin">Log in</Link>}</div>
      </footer>
    </main>
  );
}
