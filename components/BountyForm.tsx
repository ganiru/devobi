import React, { useState } from 'react';

/** Referral bounty introduction form, shared by the homepage section and /referral. */
const BountyForm: React.FC = () => {
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(false);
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
    if (res && res.ok) setSubmitted(true);
    else setError(true);
  };

  if (submitted) {
    return (
      <div className="bg-panel border border-panel-line rounded-[6px] p-8">
        <div className="text-[1.25rem] font-extrabold text-panel-ink mb-2">Thanks — introduction received.</div>
        <p className="text-panel-muted leading-relaxed">
          We've received your referral and will reach out to the contractor. We'll also email you to confirm the referral is attributed to you. If the contractor completes the free pilot, becomes a paying client, and their first payment clears, we'll send your $100.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="bg-panel border border-panel-line rounded-[6px] p-8 flex flex-col gap-3">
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
              {error && (
                <p className="text-[0.9rem] text-red-400">Something went wrong sending that. Please try again, or email info@devobi.com.</p>
              )}
              <button type="submit" className="w-full font-semibold text-[0.95rem] rounded-full px-[26px] py-[13px] bg-accent text-black hover:bg-gold-light transition-colors border-0 cursor-pointer">
                Submit introduction →
              </button>
              <p className="text-[0.82rem] text-panel-muted text-center">
                By submitting you agree to the <a href="/referral-terms" className="underline text-panel-ink">referral terms</a>.
              </p>
            </form>
  );
};

export default BountyForm;
