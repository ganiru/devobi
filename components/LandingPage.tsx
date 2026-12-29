import React, { useState } from 'react';
import RevenueCalculator from './RevenueCalculator';

const RoofingIcon = () => (
  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9h13v-9" /><path d="M9.5 19v-5h5v5" />
  </svg>
);

const HVACKIcon = () => (
  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
    <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
  </svg>
);

const SolarIcon = () => (
  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <circle cx="12" cy="12" r="4" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8" />
  </svg>
);

const PlumberIcon = () => (
  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
  </svg>
);

const RealEstateIcon = () => (
  <svg className="w-[22px] h-[22px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="8" cy="15" r="4.5" /><path d="m11.2 11.8 8.3-8.3M17 6l3 3M14 9l2.5 2.5" />
  </svg>
);

const CheckIcon = () => (
  <svg className="w-[18px] h-[18px] text-accent-ink flex-shrink-0 mt-[3px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

const Eyebrow = ({ children, dark }: { children: React.ReactNode; dark?: boolean }) => (
  <span className={`inline-flex items-center gap-2 text-[0.76rem] font-semibold tracking-[0.14em] uppercase rounded-full px-[14px] py-[7px] ${dark ? 'text-panel-muted border border-panel-line bg-transparent' : 'text-muted border border-line bg-surface'}`}>
    <span className="w-[7px] h-[7px] rounded-full bg-accent" />
    {children}
  </span>
);

/**
 * FAQ content. These Q&A pairs must stay identical to FAQ_SCHEMA in
 * `seo/schema.ts` — Google requires structured data to match visible content.
 */
const FAQ_ITEMS = [
  {
    q: 'What is lead reactivation?',
    a: 'Lead reactivation is contacting old, unresponsive leads who previously requested a quote or estimate but never converted. These contacts are already in your CRM, already know your business, and cost nothing to reach — unlike buying new leads.',
  },
  {
    q: 'How does Devobi reactivate dormant leads?',
    a: 'We export your dormant leads, use AI to write a personalized follow-up to each one referencing their original quote or inquiry, verify and sort the replies we get back, and book qualified jobs directly onto your calendar.',
  },
  {
    q: 'Does Devobi cost anything to get started?',
    a: 'The first 14 days are a 100% free pilot with $0 setup fees. If we don\'t generate at least 3 qualified responses from your dormant leads, you walk away and pay nothing. Once we prove the system works, it is a flat $497/month (our Founding Partner lock-in rate, regularly $997/month) to keep the reactivation engine running. Month-to-month, cancel anytime.',
  },
  {
    q: 'Who owns the leads that Devobi reactivates?',
    a: 'You keep every lead we reactivate. The contacts already belong to your business and remain in your CRM.',
  },
];

const LandingPage: React.FC = () => {
  const [submitted, setSubmitted] = useState(false);
  const [bountyFormOpen, setBountyFormOpen] = useState(false);
  const [bountySubmitted, setBountySubmitted] = useState(false);
  const [bountyError, setBountyError] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") || "");
    const email = String(data.get("email") || "");
    const industry = String(data.get("industry") || "");
    const leads = String(data.get("leads") || "");
    // One request: the server owns the recipients and both message bodies for
    // this flow (see /api/lead in server.ts).
    const res = await fetch('/api/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        flow: 'landing-page',
        name,
        email,
        industry,
        leads,
      }),
    });
    if (res.ok) {
      setSubmitted(true);
      // Show the submit button again after 5 seconds
      setTimeout(() => setSubmitted(false), 5000);
    }
  };

  const handleBountySubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBountyError(false);
    const data = new FormData(e.currentTarget);
    const res = await fetch('/api/bounty', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: String(data.get('name') || ''),
        email: String(data.get('email') || ''),
        businessName: String(data.get('businessName') || ''),
        contractorName: String(data.get('contractorName') || ''),
        relationship: String(data.get('relationship') || ''),
        introMethod: String(data.get('introMethod') || ''),
        contractorPhone: String(data.get('contractorPhone') || ''),
        contractorEmail: String(data.get('contractorEmail') || ''),
        businessType: String(data.get('businessType') || ''),
        hasLeads: String(data.get('hasLeads') || ''),
        notes: String(data.get('notes') || ''),
        consentConfirmed: data.get('consentConfirmed') === 'on',
        _honey: String(data.get('_honey') || ''),
      }),
    }).catch(() => null);
    if (res && res.ok) setBountySubmitted(true);
    else setBountyError(true);
  };

  return (
    <div className="bg-cream text-ink font-sans antialiased pt-[108px] pb-[72px] lg:pb-0">
      <section className="py-[64px] max-lg:py-[56px]">
        <div className="wrap grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <Eyebrow>AI Lead Reactivation for Home Services &amp; Real Estate</Eyebrow>
            <h1 className="text-ink text-[clamp(2.5rem,5.2vw,3.75rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[22px] mb-[18px]">
              Turn dead leads into <span className="text-accent-ink">booked appointments.</span>
            </h1>
            <p className="text-[0.8rem] font-semibold tracking-[0.18em] uppercase text-accent-ink mb-[18px]">
              We wake up the leads you already paid for.
            </p>
            <p className="text-[1.13rem] text-muted max-w-[56ch] leading-relaxed mb-[30px]">
              Your CRM is a goldmine of $15K jobs you already paid to acquire. We turn them into estimates while you sleep. No chasing. No new ad spend.
            </p>
            <div className="flex gap-[14px] flex-wrap mb-[14px]">
              <a href="#pilot" className="inline-flex items-center gap-2 font-semibold text-[0.95rem] no-underline rounded-full px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors">
                Start Free 14-Day Pilot →
              </a>
              <a href="#how" className="inline-flex items-center gap-2 font-semibold text-[0.95rem] no-underline rounded-full px-[26px] py-[13px] border border-line text-ink hover:border-ink transition-colors">
                See How It Works
              </a>
            </div>
            <p className="text-[0.85rem] text-muted">
              ✓ <b className="text-ink">3+ qualified responses guaranteed</b> — or you pay nothing
            </p>
            <div className="flex gap-[10px] mt-[30px] flex-wrap">
              <span className="inline-flex items-center gap-2 border border-line bg-surface rounded-full px-[16px] py-[8px] text-[0.88rem] font-semibold">
                <svg className="w-4 h-4 text-accent-ink" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9h13v-9" /><path d="M9.5 19v-5h5v5" /></svg>
                Roofing
              </span>
              <span className="inline-flex items-center gap-2 border border-line bg-surface rounded-full px-[16px] py-[8px] text-[0.88rem] font-semibold">
                <svg className="w-4 h-4 text-accent-ink" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" /></svg>
                HVAC
              </span>
              <span className="inline-flex items-center gap-2 border border-line bg-surface rounded-full px-[16px] py-[8px] text-[0.88rem] font-semibold">
                <svg className="w-4 h-4 text-accent-ink" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8" /></svg>
                Solar
              </span>
              <span className="inline-flex items-center gap-2 border border-line bg-surface rounded-full px-[16px] py-[8px] text-[0.88rem] font-semibold">
                <svg className="w-4 h-4 text-accent-ink" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                Plumbers
              </span>
              <span className="inline-flex items-center gap-2 border border-line bg-surface rounded-full px-[16px] py-[8px] text-[0.88rem] font-semibold">
                <svg className="w-4 h-4 text-accent-ink" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="15" r="4.5" /><path d="m11.2 11.8 8.3-8.3M17 6l3 3M14 9l2.5 2.5" /></svg>
                Real Estate
              </span>
            </div>
          </div>

          <div className="bg-surface border border-line rounded-[5px] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.6)] p-[22px] flex flex-col gap-[14px]">
            <div className="flex items-center justify-between pb-[14px] border-b border-line">
              <span className="font-bold text-[0.9rem]">Reactivation Engine</span>
              <span className="inline-flex items-center gap-[7px] text-[0.75rem] font-semibold text-emerald-400 bg-emerald-500/10 rounded-full px-[11px] py-[5px]">
                <span className="w-[7px] h-[7px] rounded-full bg-emerald-400" />
                Live
              </span>
            </div>
            <div className="max-w-[88%] p-[13px_16px] rounded-[4px] text-[0.92rem] leading-relaxed bg-surface-alt rounded-bl-[2px] self-start">
              Hey Mark — last March you got a quote from us for a full roof replacement. Still on your radar? We've got install slots opening this month.
            </div>
            <span className="self-end text-[0.7rem] font-bold tracking-[0.08em] text-accent-ink bg-accent-soft rounded-full px-[11px] py-[4px] uppercase">
              Intent · Interested
            </span>
            <div className="max-w-[88%] p-[13px_16px] rounded-[4px] text-[0.92rem] leading-relaxed bg-accent text-black rounded-br-[2px] self-end">
              Yeah, actually. Can someone come take a look this week?
            </div>
            <div className="flex gap-3 items-center bg-accent-soft border border-accent/25 rounded-[3px] p-[14px_16px] text-[0.9rem] font-semibold">
              <svg className="w-5 h-5 text-accent-ink flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              <div>
                Estimate booked — Tue 10:00 AM
                <small className="block font-medium text-muted text-[0.78rem]">Synced to ServiceTitan · Office notified</small>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-[56px] border-t border-line border-b bg-surface">
        <div className="wrap grid grid-cols-1 sm:grid-cols-2 gap-10">
          <div className="text-center max-sm:pb-7 max-sm:border-b border-line sm:border-r sm:pr-10 last:border-r-0">
            <div className="text-[clamp(2rem,3.4vw,2.7rem)] font-extrabold tracking-[-0.03em]">
              <em className="not-italic text-accent-ink">$0 Setup</em>
            </div>
            <p className="text-muted text-[0.92rem] max-w-[30ch] mx-auto mt-[6px]">
              Risk-free implementation for Founding Partners</p>
          </div>
          <div className="text-center">
            <div className="text-[clamp(2rem,3.4vw,2.7rem)] font-extrabold tracking-[-0.03em]">
              <em className="not-italic text-accent-ink">3+</em>
            </div>
            <p className="text-muted text-[0.92rem] max-w-[30ch] mx-auto mt-[6px]">qualified responses guaranteed in your pilot — or it's free</p>
          </div>
        </div>
      </section>

      <section id="demo" className="py-16 max-lg:py-[56px]">
        <div className="wrap">
          <div className="max-w-[640px] mb-[40px]">
            <Eyebrow>Watch the Demo</Eyebrow>
            <h2 className="text-ink text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]">
              See the engine work a real lead list.
            </h2>
            <p className="text-[1.13rem] text-muted max-w-[56ch]">
              Two minutes, start to finish — from a dormant CRM list to a booked estimate on the calendar.
            </p>
          </div>
          <div className="rounded-[5px] overflow-hidden border border-accent/30 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.6)] bg-surface" style={{ position: 'relative', paddingBottom: '56.25%', height: 0 }}>
            <iframe
              src="https://www.loom.com/embed/e6bdb44275ff47359460c5517f4acba1"
              frameBorder="0"
              allowFullScreen
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' }}
              title="Devobi demo video"
            />
          </div>
          <p className="mt-4 text-[0.9rem] text-muted">
            <a href="https://www.loom.com/share/e6bdb44275ff47359460c5517f4acba1" target="_blank" rel="noopener noreferrer" className="text-accent-ink font-semibold no-underline hover:underline">Watch on Loom →</a>
          </p>
        </div>
      </section>

      <section id="trades" className="py-16 max-lg:py-[56px]">
        <div className="wrap">
          <div className="max-w-[640px] mb-[56px]">
            <Eyebrow>Who We Serve</Eyebrow>
            <h2 className="text-ink text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]">
              Built for the trades — and real estate.
            </h2>
            <p className="text-[1.13rem] text-muted max-w-[56ch]">
              High-ticket jobs, long decision cycles, and lead lists that never got worked properly — estimates, quotes, and buyer/seller leads alike. That's exactly where the engine pays for itself.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-5">
            <div className="bg-surface border border-line rounded-[4px] p-[24px] hover:-translate-y-[3px] hover:shadow-[0_16px_40px_-20px_rgba(0,0,0,0.5)] transition-all">
              <div className="w-[44px] h-[44px] rounded-[3px] bg-accent-soft text-accent-ink flex items-center justify-center mb-[18px]">
                <RoofingIcon />
              </div>
              <h3 className="text-ink text-[1.15rem] font-extrabold tracking-[-0.02em] mb-[10px]">Roofers</h3>
              <p className="text-[0.93rem] text-muted leading-relaxed">Homeowners collect quotes in spring and sign after storm season. Automated follow-up makes sure the last touch is yours — and that $10K+ replacement lands on your schedule.</p>
            </div>
            <div className="bg-surface border border-line rounded-[4px] p-[24px] hover:-translate-y-[3px] hover:shadow-[0_16px_40px_-20px_rgba(0,0,0,0.5)] transition-all">
              <div className="w-[44px] h-[44px] rounded-[3px] bg-accent-soft text-accent-ink flex items-center justify-center mb-[18px]">
                <HVACKIcon />
              </div>
              <h3 className="text-ink text-[1.15rem] font-extrabold tracking-[-0.02em] mb-[10px]">HVAC Pros</h3>
              <p className="text-[0.93rem] text-muted leading-relaxed">That system-replacement quote from last year is a ticking clock. When the unit finally dies, the homeowner calls whoever followed up most recently. Make it you.</p>
            </div>
            <div className="bg-surface border border-line rounded-[4px] p-[24px] hover:-translate-y-[3px] hover:shadow-[0_16px_40px_-20px_rgba(0,0,0,0.5)] transition-all">
              <div className="w-[44px] h-[44px] rounded-[3px] bg-accent-soft text-accent-ink flex items-center justify-center mb-[18px]">
                <SolarIcon />
              </div>
              <h3 className="text-ink text-[1.15rem] font-extrabold tracking-[-0.02em] mb-[10px]">Solar Installers</h3>
              <p className="text-[0.93rem] text-muted leading-relaxed">Solar buyers take 6–12 months to decide. Steady, personalized follow-up keeps your quote alive until they're ready to sign — instead of going cold.</p>
            </div>
            <div className="bg-surface border border-line rounded-[4px] p-[24px] hover:-translate-y-[3px] hover:shadow-[0_16px_40px_-20px_rgba(0,0,0,0.5)] transition-all">
              <div className="w-[44px] h-[44px] rounded-[3px] bg-accent-soft text-accent-ink flex items-center justify-center mb-[18px]">
                <PlumberIcon />
              </div>
              <h3 className="text-ink text-[1.15rem] font-extrabold tracking-[-0.02em] mb-[10px]">Plumbers</h3>
              <p className="text-[0.93rem] text-muted leading-relaxed">A burst pipe at 11pm doesn't wait for business hours. Reactivation brings old estimates back to life — and Aura, our AI phone agent add-on, answers the calls that come in while you're on a job.</p>
            </div>
            <div className="bg-surface border border-line rounded-[4px] p-[24px] hover:-translate-y-[3px] hover:shadow-[0_16px_40px_-20px_rgba(0,0,0,0.5)] transition-all">
              <div className="w-[44px] h-[44px] rounded-[3px] bg-accent-soft text-accent-ink flex items-center justify-center mb-[18px]">
                <RealEstateIcon />
              </div>
              <h3 className="text-ink text-[1.15rem] font-extrabold tracking-[-0.02em] mb-[10px]">Realtors &amp; Brokers</h3>
              <p className="text-[0.93rem] text-muted leading-relaxed">Old buyer and seller leads, past listing inquiries, open-house contacts gone quiet — we wake them up with the same free 14-day pilot, so your next listing comes from leads you already have.</p>
            </div>
          </div>
        </div>
      </section>

      <section id="how" className="py-16 max-lg:py-[56px]">
        <div className="wrap">
          <div className="max-w-[640px] mb-[56px]">
            <Eyebrow>How It Works</Eyebrow>
            <h2 className="text-ink text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]">
              From dormant database to booked estimates.
            </h2>
            <p className="text-[1.13rem] text-muted max-w-[56ch]">
              Three steps, fully automated. No manual follow-up, no copy-paste, no new ad spend.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="border-t-2 border-line pt-[22px]">
              <span className="block text-[0.78rem] font-bold tracking-[0.15em] text-accent-ink mb-[14px]">01</span>
              <h3 className="text-ink text-[1.05rem] font-extrabold tracking-[-0.02em] mb-[8px]">Export your old leads</h3>
              <p className="text-[0.9rem] text-muted leading-relaxed">Send a CSV or grant temporary CRM access. No tech work on your end — we handle the rest.</p>
            </div>
            <div className="border-t-2 border-line pt-[22px]">
              <span className="block text-[0.78rem] font-bold tracking-[0.15em] text-accent-ink mb-[14px]">02</span>
              <h3 className="text-ink text-[1.05rem] font-extrabold tracking-[-0.02em] mb-[8px]">AI writes &amp; verifies the outreach</h3>
              <p className="text-[0.9rem] text-muted leading-relaxed">Every message references the lead's real history — the roof quote, the AC estimate, the listing they asked about — and a second AI checks it for accuracy. Never a generic blast.</p>
            </div>
            <div className="border-t-2 border-line pt-[22px]">
              <span className="block text-[0.78rem] font-bold tracking-[0.15em] text-accent-ink mb-[14px]">03</span>
              <h3 className="text-ink text-[1.05rem] font-extrabold tracking-[-0.02em] mb-[8px]">Replies sorted, jobs booked</h3>
              <p className="text-[0.9rem] text-muted leading-relaxed">Replies are classified by intent and routed instantly. Interested homeowners get your booking link — you show up to estimates, not cold calls.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Referral bounty — offer runs through Jan 31, 2027. */}
      <section id="referral" className="py-[56px] border-t border-line bg-surface">
        <div className="wrap grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-12 items-start">
          <div className="mx-auto w-full max-w-[340px]">
            <video
              controls
              preload="none"
              poster="/images/bounty-referral-poster.jpg"
              className="w-full aspect-[9/16] object-cover rounded-[10px] border border-line bg-black"
            >
              <source src="/videos/bounty-referral.mp4" type="video/mp4" />
            </video>
          </div>
          <div>
          <Eyebrow>Referral bounty</Eyebrow>
          <h2 className="text-ink text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]">
            Earn $100 for an introduction.
          </h2>
          <p className="text-[1.05rem] text-muted leading-relaxed mb-4">
            Know a US-based HVAC, plumbing, or roofing contractor sitting on 100+ old leads or quiet estimates? Introduce us. They get a free 14-day pilot — and if they complete the pilot, become a paying client, and their first payment clears, I'll send you $100.
          </p>
          <p className="text-[1.05rem] text-muted leading-relaxed mb-6">
            No selling, just the introduction. Offer runs through January 31, 2027.{' '}
            <a href="/referral-terms" className="text-ink font-semibold underline hover:text-accent-ink transition-colors">Referral terms</a>
          </p>
          {bountySubmitted ? (
            <div className="bg-panel border border-panel-line rounded-[6px] p-8">
              <div className="text-[1.25rem] font-extrabold text-panel-ink mb-2">Thanks — introduction received.</div>
              <p className="text-panel-muted leading-relaxed">
                We've received your referral and will reach out to the contractor. We'll also email you to confirm the referral is attributed to you. If the contractor completes the free pilot, becomes a paying client, and their first payment clears, we'll send your $100.
              </p>
            </div>
          ) : !bountyFormOpen ? (
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => setBountyFormOpen(true)}
                className="inline-flex items-center justify-center font-semibold text-[0.95rem] rounded-full px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors border-0 cursor-pointer"
              >
                Make an introduction →
              </button>
              <span className="text-[0.95rem] text-muted">
                or DM <a href="https://www.instagram.com/devobi_ai" target="_blank" rel="noopener noreferrer" className="text-ink font-semibold no-underline hover:text-accent-ink transition-colors">@devobi_ai</a> “BOUNTY”
              </span>
            </div>
          ) : (
            <form onSubmit={handleBountySubmit} className="bg-panel border border-panel-line rounded-[6px] p-8 flex flex-col gap-3">
              <input type="text" name="_honey" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
              <input type="text" name="name" placeholder="Your name" required className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all" />
              <input type="email" name="email" placeholder="Your email address" required className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all" />
              <input type="text" name="businessName" placeholder="Contractor's business name" required className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all" />
              <input type="text" name="contractorName" placeholder="Contractor's name (optional)" className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all" />
              <input type="text" name="relationship" placeholder="How you know the contractor" required className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all" />
              <input type="tel" name="contractorPhone" placeholder="Contractor's phone number" className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all" />
              <input type="email" name="contractorEmail" placeholder="Contractor's email address" className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all" />
              <p className="text-[0.82rem] text-panel-muted -mt-1">At least one of phone or email is required.</p>
              <select name="businessType" required defaultValue="" className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink outline-none focus:ring-2 focus:ring-accent transition-all appearance-none">
                <option value="" disabled>Type of business</option>
                <option value="hvac">HVAC</option>
                <option value="plumber">Plumber</option>
                <option value="roofer">Roofer</option>
                <option value="other">Other</option>
              </select>
              <select name="hasLeads" required defaultValue="" className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink outline-none focus:ring-2 focus:ring-accent transition-all appearance-none">
                <option value="" disabled>Do they have 100+ old leads or estimates?</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
                <option value="not-sure">Not sure</option>
              </select>
              <select name="introMethod" required defaultValue="" className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink outline-none focus:ring-2 focus:ring-accent transition-all appearance-none">
                <option value="" disabled>Introduction method</option>
                <option value="group-email">Group email</option>
                <option value="group-text">Group text</option>
                <option value="permission-to-contact">Permission to contact (mention my name)</option>
              </select>
              <textarea name="notes" placeholder="Anything else we should know?" rows={3} className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all" />
              <label className="flex items-start gap-3 text-[0.9rem] text-panel-muted cursor-pointer">
                <input type="checkbox" name="consentConfirmed" required className="mt-1 h-4 w-4 shrink-0 accent-[#C9A227]" />
                <span>I confirm the contractor has agreed to be contacted by DevObi.</span>
              </label>
              {bountyError && (
                <p className="text-[0.9rem] text-red-400">Something went wrong sending that. Please try again, or email info@devobi.com.</p>
              )}
              <button type="submit" className="w-full font-semibold text-[0.95rem] rounded-full px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors border-0 cursor-pointer">
                Submit introduction →
              </button>
              <p className="text-[0.82rem] text-panel-muted text-center">
                By submitting you agree to the <a href="/referral-terms" className="underline text-panel-ink">referral terms</a>.
              </p>
            </form>
          )}
          </div>
        </div>
      </section>

      <section className="py-0">
        <div className="wrap">
          <div className="bg-surface border border-accent/25 rounded-[6px] px-8 py-6 max-lg:p-[24px_20px] grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-5 items-center">
            <div>
              <Eyebrow>Add-on · Aura</Eyebrow>
              <h2 className="text-ink text-[clamp(1.25rem,2.2vw,1.6rem)] font-extrabold tracking-[-0.03em] leading-[1.15] mt-[10px] mb-[6px]">
                Never miss another call — add Aura.
              </h2>
              <p className="text-[1.05rem] text-muted max-w-[62ch] leading-relaxed">
                Aura, our 24/7 AI phone agent add-on for reactivation customers, answers every call, qualifies the emergency, and books it onto your calendar — nights, weekends, mid-job.
              </p>
            </div>
            <a href="/voice" className="inline-flex items-center gap-2 font-semibold text-[0.95rem] no-underline rounded-full px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors whitespace-nowrap">
              See Aura →
            </a>
          </div>
        </div>
      </section>


      <section className="py-[40px] text-center">
        <div className="wrap">
          <p className="text-[0.76rem] tracking-[0.14em] uppercase text-muted font-semibold mb-[22px]">
            Plugs into the tools you already run on
          </p>
          <div className="flex flex-wrap justify-center gap-[14px_34px] font-bold text-[1.05rem] text-[#A39D8E] dark:text-gray-400">
            {['ServiceTitan', 'Housecall Pro', 'Jobber', 'FieldEdge', 'Service Fusion', 'HubSpot', 'Salesforce', '+ more'].map((name, i) => (
              <span key={i} className="hover:text-ink transition-colors cursor-default">{name}</span>
            ))}
          </div>
        </div>
      </section>

      <RevenueCalculator />

      <section id="pilot" className="py-0">
        <div className="wrap">
          <div className="bg-surface border border-line text-ink rounded-[6px] p-16 max-lg:p-[44px_28px] grid grid-cols-1 lg:grid-cols-2 gap-14 items-center">
            <div>
              <Eyebrow>Free 14-Day Pilot · Limited spots per market</Eyebrow>
              <h2 className="text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] text-ink mt-[18px] mb-[14px]">
                Hand us 50 to 500 of your coldest leads.
              </h2>
              <p className="text-[1.13rem] text-muted max-w-[56ch]">
                If you don't get at least 3 qualified responses in 14 days, you pay nothing. No contracts. No setup fees. No risk.
              </p>
              <ul className="list-none mt-[26px] flex flex-col gap-3">
                <li className="flex gap-3 items-start text-[0.95rem]">
                  <CheckIcon />
                  Zero-risk guarantee — results or it's free
                </li>
                <li className="flex gap-3 items-start text-[0.95rem]">
                  <CheckIcon />
                  Works with your existing CRM — nothing to migrate
                </li>
                <li className="flex gap-3 items-start text-[0.95rem]">
                  <CheckIcon />
                  You keep every lead we reactivate
                </li>
              </ul>
              <div className="mt-6 p-4 rounded-xl border border-slate-800 bg-slate-900/60">
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 mb-1">
                  Founding Partner Post-Pilot Rate
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold text-white">$497<span className="text-sm font-normal text-slate-400">/mo</span></span>
                  <span className="text-sm text-slate-500 line-through">$997/mo</span>
                  <span className="text-xs text-slate-400">· $0 Setup Fee</span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Only if we hit 3+ qualified responses in your 14-day pilot. Locked in for life. Cancel anytime.
                </p>
              </div>
            </div>
            <div className="bg-panel border border-panel-line rounded-[1px] p-9 text-center">
              <div className="text-[1.4rem] font-extrabold tracking-[-0.02em] mb-2 text-panel-ink">Ready when you are.</div>
              <p className="text-[0.88rem] text-panel-muted mb-6">Spots are limited so we can protect your market from competitors.</p>
              <form
                onSubmit={handleSubmit}
                className="flex flex-col gap-3"
              >
                <input
                  type="text"
                  name="name"
                  placeholder="Your name"
                  required
                  className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all"
                />
                <input
                  type="email"
                  name="email"
                  placeholder="Your email"
                  required
                  className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all"
                />
                <input
                  type="text"
                  name="industry"
                  placeholder="Your industry — roofing, HVAC, real estate, etc."
                  required
                  className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink placeholder:text-panel-muted/60 outline-none focus:ring-2 focus:ring-accent transition-all"
                />
                <select
                  name="leads"
                  required
                  defaultValue=""
                  className="w-full px-5 py-[13px] text-[0.95rem] bg-black/30 border border-panel-line text-panel-ink outline-none focus:ring-2 focus:ring-accent transition-all appearance-none"
                >
                  <option value="" disabled>How many dormant leads do you have?</option>
                  <option value="50-100">50–100 leads</option>
                  <option value="100-500">100–500 leads</option>
                  <option value="500-1000">500–1,000 leads</option>
                  <option value="1000+">1,000+ leads</option>
                </select>
                {submitted ? (
                  <p className="text-green-600 dark:text-green-400 text-[0.9rem] font-medium">
                    Thanks! You should be receiving a meeting invite shortly.
                  </p>
                ) : (
                  <button type="submit" className="font-semibold text-[0.95rem] px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors w-full">
                    Request Your Free 14-Day Pilot →
                  </button>
                )}
              </form>
            </div>
          </div>
        </div>
      </section>

      <section id="founder" className="py-16 max-lg:py-[56px]">
        <div className="wrap grid grid-cols-1 lg:grid-cols-2 gap-14 items-center">
          <div className="rounded-[5px] overflow-hidden border border-line">
            <img src="/images/devobi-brand-photo-black-wall.png" alt="Obinna Ezeilo, Founder of Devobi" className="w-full h-full object-cover" />
          </div>
          <div>
            <Eyebrow>Founder</Eyebrow>
            <h2 className="text-ink text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]">
              Built by a Frisco engineer, not a vendor selling software.
            </h2>
            <p className="text-[1.05rem] text-muted leading-relaxed mb-4">
              I'm Obinna Ezeilo — an AI automations engineer with 25+ years of experience, based in Frisco, TX. Devobi isn't a SaaS platform; it's hands-on. I configure the workflows and connect your CRM before you pay a dollar.
            </p>
            <p className="text-[1.05rem] text-muted leading-relaxed mb-6">
              Contractors and realtors leave real money on the table — not from laziness, but because following up with hundreds of old estimates and leads manually is humanly impossible. That's exactly the problem AI solves well.
            </p>
            <p className="text-[0.8rem] font-medium tracking-[0.22em] uppercase text-muted">
              <a href="tel:+14698502291" className="text-ink no-underline hover:text-accent-ink transition-colors">(469) 850-2291</a>
              <span className="text-accent-ink mx-3">·</span>
              <a href="mailto:info@devobi.com" className="text-ink no-underline hover:text-accent-ink transition-colors">info@devobi.com</a>
              <span className="text-accent-ink mx-3">·</span>
              <a href="https://devobi.com" className="text-ink no-underline hover:text-accent-ink transition-colors">devobi.com</a>
            </p>
          </div>
        </div>
      </section>

      {/* FAQ — kept in sync with FAQ_SCHEMA in seo/schema.ts. Answer Engine
          Optimization depends on these questions matching the JSON-LD exactly. */}
      <section id="faq" className="py-[64px] max-lg:py-[56px]" aria-labelledby="faq-heading">
        <div className="wrap">
          <h2
            id="faq-heading"
            className="text-ink text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]"
          >
            Frequently asked questions
          </h2>
          <p className="text-muted max-w-[62ch] leading-relaxed mb-10">
            Everything contractors and realtors ask us before handing over their old lead database.
            Roofing, HVAC and solar contractors can also{' '}
            <a href="/plumbers" className="text-ink underline no-underline hover:underline">see the plumbing playbook</a>
            {' '}or{' '}
            <a href="/free-pilot" className="text-ink underline no-underline hover:underline">apply for the free pilot</a>.
          </p>

          <div className="max-w-[760px] flex flex-col gap-3">
            {FAQ_ITEMS.map(item => (
              <details
                key={item.q}
                className="group bg-surface border border-line rounded-xl px-6 py-5"
              >
                <summary className="cursor-pointer list-none flex items-center justify-between gap-4 text-ink font-extrabold text-[1.05rem] tracking-[-0.01em]">
                  <span>{item.q}</span>
                  <span
                    aria-hidden="true"
                    className="shrink-0 text-accent-ink text-xl font-bold transition-transform group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="text-muted leading-relaxed mt-3">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Sticky mobile CTA — keeps the pilot one tap away while scrolling. */}
      <div className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-cream/95 backdrop-blur border-t border-line px-4 py-3">
        <a href="#pilot" className="flex items-center justify-center font-semibold text-[0.95rem] no-underline rounded-full px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors">
          Apply for the free pilot →
        </a>
      </div>
    </div>
  );
};

export default LandingPage;