import React from 'react';
import { useLocation } from 'react-router-dom';

const Navbar: React.FC = () => {
  const { pathname } = useLocation();
  const normalizedPath = pathname.replace(/\/+$/, '');
  const isVoicePage = normalizedPath === '/voice';
  const isPlumbersPage = ['/plumbers', '/for-plumbers'].includes(normalizedPath);
  const isPlumberVoiceDemoPage = normalizedPath === '/plumber-voice-demo';
  // Single-agent deep links (/voicedemo/plumber) get the same distraction-free
  // treatment as the picker page.
  const isVoiceDemoPage = normalizedPath === '/voicedemo' || normalizedPath.startsWith('/voicedemo/');
  const hideNavLinks = isPlumberVoiceDemoPage || isVoiceDemoPage;

  return (
    <nav className="sticky top-0 z-50 bg-cream border-b border-line">
      <div className="max-w-page mx-auto px-6 flex items-center justify-between h-[68px]">
        <a href="/" className="flex items-center gap-2.5 no-underline">
          <img src="/images/devobi-emblem.png" alt="" aria-hidden="true" className="h-[34px] w-auto mix-blend-screen" />
          <span className="font-extrabold text-lg tracking-tight text-ink">
            Dev<span className="text-accent">Obi</span>
          </span>
        </a>
        {!hideNavLinks && (
          <div className="hidden md:flex items-center gap-8 list-none">
            <a href="#how" className="text-muted text-sm font-medium no-underline hover:text-ink transition-colors">How It Works</a>
            {isVoicePage ? (
              <a href="https://www.loom.com/share/d9edc08096af49ff9c06e6e53e2dcf4c" target="_blank" rel="noopener noreferrer" className="text-muted text-sm font-medium no-underline hover:text-ink transition-colors">Demo Video</a>
            ) : isPlumbersPage ? (
              <a href="#demo" className="text-muted text-sm font-medium no-underline hover:text-ink transition-colors">Watch the Demo</a>
            ) : (
              <a href="#trades" className="text-muted text-sm font-medium no-underline hover:text-ink transition-colors">The Trades</a>
            )}
            <a href="/#demo" className="text-muted text-sm font-medium no-underline hover:text-ink transition-colors">Demo</a>
            <a href="#pilot" className="text-muted text-sm font-medium no-underline hover:text-ink transition-colors">Pilot</a>
            <a href="/voicedemo" className="text-muted text-sm font-medium no-underline hover:text-ink transition-colors">Voice Demo</a>
          </div>
        )}
        <div className="flex items-center gap-3">
          <a
            href="https://calendly.com/obinnae/ai-consultation"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 font-semibold text-sm no-underline rounded-full border border-transparent px-[20px] py-[10px] bg-accent text-black hover:bg-gold-light transition-colors"
          >
            Book a Call
          </a>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;