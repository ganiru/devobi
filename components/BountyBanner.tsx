import React, { useState } from 'react';

/**
 * Sitewide referral bounty banner — offer runs through Jan 31, 2027.
 * Sits above the navbar in the fixed header; pages offset for its height.
 */
const BountyBanner: React.FC = () => {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return (
    <div className="bg-gold text-black">
      <div className="max-w-page mx-auto px-4 h-[40px] flex items-center justify-center gap-3 text-center">
        <p className="text-[0.85rem] sm:text-[0.92rem] font-semibold truncate">
          💰 Earn $100 for introducing an HVAC, plumbing, or roofing contractor
        </p>
        <a
          href="/#referral"
          className="shrink-0 text-[0.82rem] font-bold no-underline bg-black text-gold-light rounded-full px-3.5 py-1 hover:bg-neutral-800 transition-colors"
        >
          Refer now →
        </a>
        <button
          type="button"
          onClick={() => setVisible(false)}
          aria-label="Dismiss referral banner"
          className="shrink-0 text-black/60 hover:text-black text-lg leading-none bg-transparent border-0 cursor-pointer px-1"
        >
          ×
        </button>
      </div>
    </div>
  );
};

export default BountyBanner;
