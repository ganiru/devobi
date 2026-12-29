import React from 'react';

const ReferralTerms: React.FC = () => (
  <div className="pt-40 pb-20 px-6 max-w-3xl mx-auto text-muted">
    <h1 className="text-ink text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold tracking-[-0.03em] leading-[1.12] mb-4">
      Referral bounty terms
    </h1>
    <p className="leading-relaxed mb-8">
      Devobi LLC pays a $100 referral bounty for introductions to home service
      contractors, on the terms below. The offer runs through January 31, 2027.
    </p>

    <h2 className="text-ink text-xl font-extrabold mt-8 mb-3">Eligibility</h2>
    <ul className="list-disc pl-6 flex flex-col gap-2 leading-relaxed">
      <li>The referred business must be a US-based HVAC, plumbing, or roofing contractor with at least 100 past leads or open estimates.</li>
      <li>You must make a genuine introduction — a group email, a group text, or the contractor's permission for Devobi to contact them and mention your name.</li>
      <li>You cannot refer your own business, a business you own or work for, or yourself.</li>
      <li>Introductions must be submitted through the referral form (or by DM) on or before January 31, 2027.</li>
    </ul>

    <h2 className="text-ink text-xl font-extrabold mt-8 mb-3">Attribution</h2>
    <ul className="list-disc pl-6 flex flex-col gap-2 leading-relaxed">
      <li>The referral is attributed to the first person who introduces a given contractor, based on the time Devobi receives the introduction.</li>
      <li>Devobi will confirm by email whether your introduction is accepted and attributed to you.</li>
      <li>If Devobi is already in an active conversation with the contractor, the introduction is not eligible.</li>
    </ul>

    <h2 className="text-ink text-xl font-extrabold mt-8 mb-3">Payment conditions</h2>
    <ul className="list-disc pl-6 flex flex-col gap-2 leading-relaxed">
      <li>The $100 is paid only after all three happen: the contractor completes the free 14-day pilot, becomes a paying Devobi client, and their first payment clears.</li>
      <li>No payment is due for introductions, pilot signups, or completed pilots alone.</li>
      <li>Payment is sent within 14 days of the first cleared payment, by a method agreed with you (e.g. Zelle, Cash App, or check).</li>
      <li>One bounty per referred business.</li>
    </ul>

    <h2 className="text-ink text-xl font-extrabold mt-8 mb-3">Duplicate referrals</h2>
    <ul className="list-disc pl-6 flex flex-col gap-2 leading-relaxed">
      <li>If two people introduce the same contractor, only the first introduction received is eligible.</li>
      <li>Devobi's records of when an introduction was received are final.</li>
    </ul>

    <p className="leading-relaxed mt-10">
      Questions? Email{' '}
      <a href="mailto:info@devobi.com" className="text-ink font-semibold no-underline hover:text-accent-ink transition-colors">
        info@devobi.com
      </a>
      . Devobi may update or end this offer at any time; introductions already
      accepted keep the terms in effect when they were accepted.
    </p>
  </div>
);

export default ReferralTerms;
