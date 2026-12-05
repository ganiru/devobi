import React, { useState } from 'react';

const CheckIcon = () => (
  <svg className="w-[18px] h-[18px] text-accent-ink flex-shrink-0 mt-[3px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

const Eyebrow = ({ children }: { children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-2 text-[0.76rem] font-semibold tracking-[0.14em] uppercase rounded-full px-[14px] py-[7px] text-muted border border-line bg-surface">
    <span className="w-[7px] h-[7px] rounded-full bg-accent" />
    {children}
  </span>
);

const PILOT_SUBJECT = 'Free 14-day pilot — Devobi';
const REACTIVATE_SUBJECT = 'Reactivate plan — Devobi';

const pilotMailto = `mailto:info@devobi.com?subject=${encodeURIComponent(PILOT_SUBJECT)}`;
const reactivateMailto = `mailto:info@devobi.com?subject=${encodeURIComponent(REACTIVATE_SUBJECT)}`;

const FAQ_ITEMS = [
  {
    q: "What's included in the free pilot?",
    a: 'Fourteen days on your 50–500 coldest leads: personalised SMS and email follow-ups referencing each lead\u2019s original quote, replies qualified and sorted for you, bookings straight onto your calendar, and a results report on day 14. $0 setup, no card, no contract.',
  },
  {
    q: 'What counts as a "qualified response"?',
    a: 'A homeowner who replies with real intent — asking to book an estimate, requesting a call back, or asking a genuine question about the job. "Stop", wrong numbers, and polite no-thanks don\u2019t count.',
  },
  {
    q: 'What happens when my first list is worked through?',
    a: 'The retainer keeps paying. Your list never stops growing — every new quote and inquiry joins it — and Reactivate also covers ongoing nurture plus speed-to-lead on new inquiries and missed-call text-back, so the work doesn\u2019t end with the first pass.',
  },
  {
    q: 'Can I buy the voice agent on its own?',
    a: 'No — Aura is an add-on for existing Reactivate customers only. It builds on the same system that already knows your leads, your services, and your calendar.',
  },
  {
    q: 'How does annual billing work?',
    a: 'Pay for 10 months, get 12 — two months free. Reactivate is $4,970 a year instead of $5,964 monthly, the voice add-on is $3,970 a year, and the two together are $8,940 a year.',
  },
  {
    q: 'Is there a contract or a setup fee?',
    a: 'No contract and no setup fee. Reactivate is month-to-month and you can cancel anytime. The pilot is free, so you risk nothing to try it.',
  },
];

const TRADES = ['Roofing', 'Plumbing', 'HVAC', 'Solar'];
const CRMS = ['ServiceTitan', 'Housecall Pro', 'Jobber', 'FieldEdge', 'Service Fusion', 'HubSpot', 'Salesforce'];

const NOTIFICATIONS = [
  { name: 'New appointment booked', detail: 'Roof replacement estimate · Tue 10:00 AM' },
  { name: 'New appointment booked', detail: 'Water heater replacement · Wed 1:30 PM' },
  { name: 'New appointment booked', detail: 'AC tune-up · Thu 9:00 AM' },
];

const PricingPage: React.FC = () => {
  const [billing, setBilling] = useState<'monthly' | 'annual'>('monthly');
  const [leadCount, setLeadCount] = useState(400);
  const annual = billing === 'annual';

  const verdict =
    leadCount <= 500
      ? `Your pilot covers all ${leadCount.toLocaleString()} of them — free for 14 days, with the 3+ qualified responses guarantee.`
      : leadCount <= 1000
        ? `Your pilot takes your 500 coldest free. Reactivate works the full ${leadCount.toLocaleString()} inside its 1,000-contact limit.`
        : `Your pilot takes your 500 coldest free. Reactivate covers up to 1,000 at a time in passes, starting with your most recent quotes.`;

  return (
    <div className="bg-cream text-ink font-sans antialiased pt-[68px]">
      {/* Hero */}
      <section className="py-[88px] max-lg:py-[72px]">
        <div className="wrap grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <Eyebrow>Pricing</Eyebrow>
            <p className="italic font-serif text-[1.25rem] text-accent-ink mt-[22px]">
              We wake up the leads you already paid for.
            </p>
            <h1 className="text-ink text-[clamp(2.5rem,5.2vw,3.75rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[14px] mb-[18px]">
              Turn dead leads into <span className="text-accent-ink">booked appointments.</span>
            </h1>
            <p className="text-[1.13rem] text-muted max-w-[56ch] leading-relaxed mb-[30px]">
              AI SMS and email follow-up that reactivates dormant CRM leads and books
              estimates onto your calendar — no new ad spend.
            </p>
            <div className="flex gap-[14px] flex-wrap mb-[14px]">
              <a href={pilotMailto} className="inline-flex items-center gap-2 font-semibold text-[0.95rem] no-underline rounded-full px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors">
                Start the free pilot →
              </a>
              <a href="#plans" className="inline-flex items-center gap-2 font-semibold text-[0.95rem] no-underline rounded-full px-[26px] py-[13px] border border-line text-ink hover:border-ink transition-colors">
                See pricing
              </a>
            </div>
            <p className="text-[0.88rem] text-muted">
              For roofers, plumbers, HVAC &amp; solar · Works with ServiceTitan, Housecall Pro &amp; Jobber
            </p>
          </div>
          <div className="bg-surface border border-line rounded-[6px] p-9">
            <div className="flex items-center gap-3 mb-6">
              <img
                src="/images/devobi-emblem.png"
                alt=""
                aria-hidden="true"
                className="h-[40px] w-auto mix-blend-screen [.light_&]:mix-blend-multiply"
              />
              <div>
                <div className="font-extrabold tracking-tight">Dev<span className="text-accent-ink">Obi</span></div>
                <div className="text-[0.8rem] text-muted">Booked appointments, while you work</div>
              </div>
            </div>
            <ul className="list-none flex flex-col gap-3">
              {NOTIFICATIONS.map((n) => (
                <li key={n.detail} className="flex gap-3 items-start bg-panel border border-panel-line rounded-[4px] px-4 py-3">
                  <span className="w-[8px] h-[8px] rounded-full bg-accent mt-[7px] flex-shrink-0" aria-hidden="true" />
                  <span>
                    <span className="block text-[0.95rem] font-semibold text-panel-ink">{n.name}</span>
                    <span className="block text-[0.85rem] text-panel-muted">{n.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-[0.85rem] text-panel-muted mt-5">
              Reactivated leads booking themselves — no chasing, no new ad spend.
            </p>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="py-24 max-lg:py-[72px]">
        <div className="wrap">
          <Eyebrow>How it works</Eyebrow>
          <h2 className="text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]">
            From cold list to booked calendar in three steps
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-[36px]">
            {[
              {
                n: '1',
                title: 'Send us your dead leads',
                body: 'Export 50 to 500 of your coldest leads from your CRM — old quotes and dormant inquiries. Nothing to migrate.',
              },
              {
                n: '2',
                title: 'AI follows up by text & email',
                body: 'Personalised follow-ups referencing each lead\u2019s original quote. Replies are verified, qualified, and sorted for you.',
              },
              {
                n: '3',
                title: 'Estimates land on your calendar',
                body: 'Homeowners who are ready book straight onto your calendar. You just show up and quote.',
              },
            ].map((s) => (
              <div key={s.n} className="bg-surface border border-line rounded-[6px] p-8">
                <div className="w-10 h-10 rounded-full bg-accent text-black font-extrabold flex items-center justify-center mb-4">{s.n}</div>
                <h3 className="text-[1.15rem] font-bold tracking-[-0.02em] mb-2">{s.title}</h3>
                <p className="text-muted text-[0.95rem] leading-relaxed">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Plans */}
      <section id="plans" className="py-24 max-lg:py-[72px]">
        <div className="wrap">
          <Eyebrow>Plans</Eyebrow>
          <h2 className="text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]">
            Simple pricing. One plan, proven free first.
          </h2>
          <p className="text-[1.05rem] text-muted max-w-[60ch] mb-[28px]">
            Start free. Pay only after the pilot proves it works.
          </p>

          {/* Billing toggle */}
          <div className="inline-flex items-center rounded-full border border-line bg-surface p-1 mb-2" role="group" aria-label="Billing period">
            <button
              type="button"
              onClick={() => setBilling('monthly')}
              aria-pressed={!annual}
              className={`rounded-full px-5 py-2 text-[0.9rem] font-semibold transition-colors ${!annual ? 'bg-accent text-black' : 'text-muted hover:text-ink'}`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBilling('annual')}
              aria-pressed={annual}
              className={`rounded-full px-5 py-2 text-[0.9rem] font-semibold transition-colors ${annual ? 'bg-accent text-black' : 'text-muted hover:text-ink'}`}
            >
              Annual
            </button>
          </div>
          <p className="text-[0.88rem] text-muted mb-[36px]">
            Annual = pay for 10 months, get 12 — two months free.
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
            {/* Pilot */}
            <div className="bg-surface border border-line rounded-[6px] p-9 flex flex-col">
              <h3 className="text-[1.3rem] font-extrabold tracking-[-0.02em]">The Pilot</h3>
              <p className="text-muted text-[0.95rem] mt-1 mb-6">Prove it free, before you pay anything.</p>
              <div className="flex items-baseline gap-2 mb-6">
                <span className="text-[2.4rem] font-extrabold tracking-[-0.03em] leading-none">Free</span>
                <span className="text-muted text-[0.95rem]">for 14 days</span>
              </div>
              <ul className="list-none flex flex-col gap-3 mb-8">
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />50–500 coldest leads</li>
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Personalised SMS + email referencing the original quote</li>
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Replies qualified and sorted for you</li>
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Booked onto your calendar</li>
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Day-14 results report</li>
              </ul>
              <p className="text-[0.88rem] text-muted mb-6">$0 setup · No card · No contract</p>
              <a href={pilotMailto} className="mt-auto inline-flex justify-center items-center gap-2 font-semibold text-[0.95rem] no-underline rounded-full px-[26px] py-[13px] border border-line text-ink hover:border-ink transition-colors">
                Start my free pilot →
              </a>
            </div>

            {/* Reactivate */}
            <div className="bg-surface border-2 border-accent rounded-[6px] p-9 flex flex-col relative">
              <span className="absolute -top-3 left-9 rounded-full bg-accent text-black text-[0.75rem] font-bold tracking-[0.08em] uppercase px-3 py-1">
                The full service
              </span>
              <h3 className="text-[1.3rem] font-extrabold tracking-[-0.02em]">Reactivate</h3>
              <p className="text-muted text-[0.95rem] mt-1 mb-6">The ongoing reactivation engine.</p>
              <div className="flex items-baseline gap-2 mb-1">
                <span className="text-[2.4rem] font-extrabold tracking-[-0.03em] leading-none">
                  {annual ? '$4,970' : '$497'}
                </span>
                <span className="text-muted text-[0.95rem]">{annual ? '/year' : '/month'}</span>
              </div>
              <p className="text-[0.88rem] text-muted mb-6">
                {annual
                  ? 'Pay for 10 months, get 12 — two months free (vs $5,964 monthly).'
                  : 'Month-to-month · Cancel anytime'}
              </p>
              <ul className="list-none flex flex-col gap-3 mb-8">
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Up to 1,000 dormant contacts</li>
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Ongoing SMS + email sequences</li>
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Speed-to-lead on new inquiries</li>
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Missed-call text-back</li>
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Qualified replies booked directly onto your calendar</li>
                <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Ongoing nurture — the retainer keeps paying after the first pass</li>
              </ul>
              <a href={reactivateMailto} className="mt-auto inline-flex justify-center items-center gap-2 font-semibold text-[0.95rem] no-underline rounded-full px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors">
                Start with the free pilot →
              </a>
            </div>
          </div>

          {/* Guarantee */}
          <div className="mt-6 border border-dashed border-accent rounded-[6px] px-8 py-6 text-center">
            <p className="text-[1.05rem] leading-relaxed max-w-[64ch] mx-auto">
              <strong className="text-accent-ink">Our guarantee:</strong> if we don’t get you at
              least 3 qualified responses in your 14-day pilot, you pay nothing. The pilot is
              free, so you risk nothing.
            </p>
          </div>

          {/* Lead-count sizer */}
          <div className="mt-6 bg-surface border border-line rounded-[6px] p-9">
            <h3 className="text-[1.3rem] font-extrabold tracking-[-0.02em] mb-2">How many dormant leads do you have?</h3>
            <p className="text-muted text-[0.95rem] mb-6">Slide to see what the pilot and Reactivate cover.</p>
            <label htmlFor="lead-count" className="sr-only">Number of dormant leads</label>
            <input
              id="lead-count"
              type="range"
              min={50}
              max={3000}
              step={50}
              value={leadCount}
              onChange={(e) => setLeadCount(Number(e.target.value))}
              className="w-full accent-[#C9A227]"
            />
            <div className="flex justify-between text-[0.85rem] text-muted mt-1">
              <span>50</span>
              <span className="font-bold text-ink text-[1.05rem]">{leadCount.toLocaleString()} leads</span>
              <span>3,000</span>
            </div>
            <p className="text-[1rem] leading-relaxed mt-4" aria-live="polite">{verdict}</p>
          </div>
        </div>
      </section>

      {/* Voice add-on */}
      <section id="voice" className="py-24 max-lg:py-[72px]">
        <div className="wrap">
          <div className="bg-surface border border-line rounded-[6px] p-9 lg:p-12">
            <span className="inline-flex items-center rounded-full border border-accent text-accent-ink text-[0.75rem] font-bold tracking-[0.12em] uppercase px-3 py-1 mb-4">
              Existing customers only
            </span>
            <h3 className="text-[clamp(1.6rem,3vw,2.1rem)] font-extrabold tracking-[-0.03em] leading-[1.15] mb-3">
              Add Aura — the voice add-on
            </h3>
            <p className="text-[1.05rem] text-muted max-w-[62ch] leading-relaxed mb-6">
              A 24/7 AI phone agent that answers every call, qualifies the job, and books it —
              even the 11pm water-heater emergency when nobody else picks up.
            </p>
            <ul className="list-none flex flex-col gap-3 mb-8">
              <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Answers every call, nights and weekends</li>
              <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Qualifies the emergency and the caller</li>
              <li className="flex gap-3 items-start text-[0.95rem]"><CheckIcon />Books it straight onto your calendar</li>
            </ul>
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
              <span className="text-[1.6rem] font-extrabold tracking-[-0.02em]">
                +{annual ? '$3,970' : '$397'}
                <span className="text-[0.95rem] font-normal text-muted">{annual ? '/year' : '/month'}</span>
              </span>
              <span className="text-muted">
                Reactivate + Voice together: <strong className="text-ink">{annual ? '$8,940/yr' : '$894/mo'}</strong>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Why the retainer keeps paying */}
      <section id="why" className="py-24 max-lg:py-[72px]">
        <div className="wrap">
          <Eyebrow>Why it keeps paying</Eyebrow>
          <h2 className="text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]">
            Why it keeps paying after the first list is worked
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-[36px]">
            <div className="bg-surface border border-line rounded-[6px] p-8">
              <h3 className="text-[1.15rem] font-bold tracking-[-0.02em] mb-2">Your list never stops growing</h3>
              <p className="text-muted text-[0.95rem] leading-relaxed">
                Every new quote and inquiry joins your dormant list. Reactivate keeps working it
                with ongoing nurture, so the well never runs dry.
              </p>
            </div>
            <div className="bg-surface border border-line rounded-[6px] p-8">
              <h3 className="text-[1.15rem] font-bold tracking-[-0.02em] mb-2">New leads get answered instantly</h3>
              <p className="text-muted text-[0.95rem] leading-relaxed">
                Speed-to-lead on new inquiries and missed-call text-back mean the next customer
                hears from you in seconds — not after your competitor already booked them.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Fit */}
      <section id="fit" className="py-24 max-lg:py-[72px]">
        <div className="wrap">
          <Eyebrow>Who it’s for</Eyebrow>
          <h2 className="text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[24px]">
            Made for home services, plugged into your stack
          </h2>
          <p className="text-[0.8rem] font-semibold tracking-[0.14em] uppercase text-muted mb-3">Trades</p>
          <div className="flex flex-wrap gap-2 mb-8">
            {TRADES.map((t) => (
              <span key={t} className="rounded-full border border-line bg-surface px-4 py-2 text-[0.9rem] font-medium">{t}</span>
            ))}
          </div>
          <p className="text-[0.8rem] font-semibold tracking-[0.14em] uppercase text-muted mb-3">CRMs &amp; platforms</p>
          <div className="flex flex-wrap gap-2">
            {CRMS.map((c) => (
              <span key={c} className="rounded-full border border-line bg-surface px-4 py-2 text-[0.9rem] font-medium">{c}</span>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-24 max-lg:py-[72px]">
        <div className="wrap max-w-[800px]">
          <Eyebrow>FAQ</Eyebrow>
          <h2 className="text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[28px]">
            Questions, answered straight
          </h2>
          <div className="flex flex-col gap-3">
            {FAQ_ITEMS.map((item) => (
              <details key={item.q} className="bg-surface border border-line rounded-[6px] px-6 py-4 group">
                <summary className="cursor-pointer font-semibold text-[1rem] list-none flex justify-between items-center gap-4">
                  {item.q}
                  <span className="text-accent-ink text-xl leading-none group-open:hidden" aria-hidden="true">+</span>
                  <span className="text-accent-ink text-xl leading-none hidden group-open:inline" aria-hidden="true">−</span>
                </summary>
                <p className="text-muted text-[0.95rem] leading-relaxed mt-3">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section id="pilot" className="py-24 max-lg:py-[72px]">
        <div className="wrap text-center">
          <h2 className="text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mb-[14px]">
            Your old leads are already paid for. Put them back to work.
          </h2>
          <p className="text-[1.05rem] text-muted max-w-[56ch] mx-auto mb-[28px]">
            Send us your 50 coldest leads and see what comes back in 14 days — free.
          </p>
          <a href={pilotMailto} className="inline-flex items-center gap-2 font-semibold text-[0.95rem] no-underline rounded-full px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors">
            Start the free 14-day pilot →
          </a>
          <p className="text-[0.88rem] text-muted mt-4">
            Questions? <a href="mailto:info@devobi.com" className="text-ink no-underline hover:text-accent-ink transition-colors">info@devobi.com</a> · (469) 850-2291
          </p>
        </div>
      </section>
    </div>
  );
};

export default PricingPage;
