import React from 'react';
import BountyForm from './BountyForm';

const STEPS = [
  {
    title: '1. Make an introduction',
    body: 'Fill out the form below, or DM us “BOUNTY”. A group text or email works too — no selling on your part.',
  },
  {
    title: '2. They get a free 14-day pilot',
    body: 'We wake up their old leads and quiet estimates with personalized follow-ups, sort the replies, and book the ready ones on their calendar. They keep every lead.',
  },
  {
    title: '3. You get $100',
    body: 'Paid after they complete the pilot, become a paying client, and their first payment clears. Within 14 days, by Zelle, Cash App, or check.',
  },
];

/** Dedicated referral bounty page — the link shared in DMs and posts. */
const ReferralPage: React.FC = () => (
  <div className="bg-cream text-ink font-sans antialiased pt-[108px] pb-[72px]">
    <section className="py-[56px]">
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
          <span className="inline-flex items-center gap-2 text-[0.76rem] font-semibold tracking-[0.14em] uppercase rounded-full px-[14px] py-[7px] text-muted border border-line bg-surface">
            <span className="w-[7px] h-[7px] rounded-full bg-accent" />
            Referral bounty
          </span>
          <h1 className="text-ink text-[clamp(2.2rem,4.5vw,3.2rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mt-[18px] mb-[14px]">
            Earn $100 for an introduction.
          </h1>
          <p className="text-[1.05rem] text-muted leading-relaxed mb-4">
            Know a US-based HVAC, plumbing, or roofing contractor sitting on
            100+ old leads or quiet estimates? Introduce us. They get a free
            14-day pilot of DevObi — and if they complete the pilot, become a
            paying client, and their first payment clears, we'll send you $100.
          </p>
          <p className="text-[1.05rem] text-muted leading-relaxed mb-8">
            No selling, just the introduction. Offer runs through January 31,
            2027.
          </p>
          <div className="flex flex-col gap-5 mb-10">
            {STEPS.map((s) => (
              <div key={s.title}>
                <div className="text-ink font-extrabold text-[1.05rem] mb-1">{s.title}</div>
                <p className="text-muted leading-relaxed">{s.body}</p>
              </div>
            ))}
          </div>
          <h2 className="text-ink text-[1.4rem] font-extrabold tracking-[-0.02em] mb-4">
            Make the introduction
          </h2>
          <BountyForm />
          <p className="text-[0.95rem] text-muted mt-6">
            Prefer to introduce us directly? DM{' '}
            <a
              href="https://www.instagram.com/devobi_ai"
              target="_blank"
              rel="noopener noreferrer"
              className="text-ink font-semibold no-underline hover:text-accent-ink transition-colors"
            >
              @devobi_ai
            </a>{' '}
            “BOUNTY”, or email{' '}
            <a
              href="mailto:info@devobi.com"
              className="text-ink font-semibold no-underline hover:text-accent-ink transition-colors"
            >
              info@devobi.com
            </a>
            . Full conditions in the{' '}
            <a
              href="/referral-terms"
              className="text-ink font-semibold underline hover:text-accent-ink transition-colors"
            >
              referral terms
            </a>
            .
          </p>
        </div>
      </div>
    </section>
  </div>
);

export default ReferralPage;
