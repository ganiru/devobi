import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import { ThemeProvider } from './components/ThemeContext';
import Navbar from './components/Navbar';
import BountyBanner from './components/BountyBanner';
import ReferralTerms from './components/ReferralTerms';
import ReferralPage from './components/ReferralPage';
import LandingPage from './components/LandingPage';
import Chatbot from './components/Chatbot';
import Privacy from './components/Privacy';
import WorkflowAudit from './components/WorkflowAudit';
import DemoLeadForm from './components/DemoLeadForm';
import Founding from './components/Founding';
import OptIn from './components/OptIn';
import SendMail from './components/SendMail';
import LeadReactivationForm from './components/LeadReactivationForm';
import FreePilot from './components/FreePilot';
import DemoVideo from './components/DemoVideo';
import PlumberVoiceVideo from './components/PlumberVoiceVideo';
import MedspaApp from './medspa/App';
import PlumberApp from './plumber/App';
import PlumbersLandingPage from './components/PlumbersLandingPage';
import VoiceLandingPage from './components/VoiceLandingPage';
import VoiceDemo from './components/VoiceDemo';

export const ScrollToAnchor = () => {
  const { hash, pathname } = useLocation();

  useEffect(() => {
    if (hash) {
      setTimeout(() => {
        const id = hash.replace('#', '');
        const element = document.getElementById(id);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth' });
        }
      }, 0);
    } else {
      window.scrollTo(0, 0);
    }
  }, [hash, pathname]);

  return null;
};

const App: React.FC = () => {
  return (
    <ThemeProvider>
      {/* The Router is supplied by the caller so this same tree can be
          rendered in the browser (BrowserRouter) and at build time by the
          prerenderer (StaticRouter). Keeping one shared tree guarantees the
          prerendered HTML matches what users see. */}
      <ScrollToAnchor />
      <AppRoutes />
    </ThemeProvider>
  );
};

export const AppRoutes = () => {
  const { pathname } = useLocation();

  if (pathname === '/medspa' || pathname.startsWith('/medspa/')) {
    return <MedspaApp />;
  }
  if (pathname === '/plumber' || pathname.startsWith('/plumber/')) {
    return <PlumberApp />;
  }
  return (
    <div className="min-h-screen flex flex-col selection:bg-accent selection:text-black bg-cream text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-[100] focus:rounded-full focus:bg-accent focus:px-5 focus:py-3 focus:text-sm focus:font-semibold focus:text-black no-underline"
      >
        Skip to main content
      </a>
      <header className="fixed top-0 left-0 w-full z-50">
        {pathname === '/' && <BountyBanner />}
        <Navbar />
      </header>
      <main id="main-content" tabIndex={-1} className="flex-grow">
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/referral" element={<ReferralPage />} />
          <Route path="/referral-terms" element={<ReferralTerms />} />
          <Route path="/workflow-audit" element={<WorkflowAudit />} />
          <Route path="/demo-lead-form" element={<DemoLeadForm />} />
          <Route path="/founding" element={<Founding />} />
          <Route path="/opt-in" element={<OptIn />} />
          <Route path="/sendmail" element={<SendMail />} />
          <Route path="/reactivate" element={<LeadReactivationForm />} />
          <Route path="/free-pilot" element={<FreePilot />} />
          <Route path="/demovideo" element={<DemoVideo />} />
          <Route path="/plumber-voice-demo" element={<PlumberVoiceVideo />} />
          <Route path="/voice" element={<VoiceLandingPage />} />
          <Route path="/voicedemo" element={<VoiceDemo />} />
          {/* Deep link to a single voice agent (/voicedemo/plumber). Renders
              the same page with that agent preselected and the picker hidden. */}
          <Route path="/voicedemo/:assistant" element={<VoiceDemo />} />
          <Route path="/plumbers" element={<PlumbersLandingPage />} />
          <Route path="/for-plumbers" element={<PlumbersLandingPage />} />
          <Route path="*" element={<LandingPage />} />
        </Routes>
      </main>
      <footer className="border-t border-line py-9 px-6 text-[0.85rem] text-muted bg-cream">
        <div className="max-w-[1120px] mx-auto flex justify-between gap-4 flex-wrap">
          <span>&copy; {new Date().getFullYear()} Devobi LLC · AI Lead Reactivation for Home Services</span>
          <nav aria-label="Footer" className="flex gap-4 flex-wrap items-center">
            <a href="/#demo" className="text-muted no-underline hover:text-ink transition-colors">Demo</a>
            <Link to="/plumbers" className="text-muted no-underline hover:text-ink transition-colors">For Plumbers</Link>
            <Link to="/voice" className="text-muted no-underline hover:text-ink transition-colors">Voice AI</Link>
            <Link to="/voicedemo" className="text-muted no-underline hover:text-ink transition-colors">Voice Demo</Link>
            <Link to="/free-pilot" className="text-muted no-underline hover:text-ink transition-colors">Free Pilot</Link>
            <Link to="/privacy" className="text-muted no-underline hover:text-ink transition-colors">Privacy</Link>
            <a href="mailto:info@devobi.com" className="text-muted no-underline hover:text-ink transition-colors">info@devobi.com</a>
            {/* vCard download. A plain <a>, not <Link>, and deliberately without
                a `download` attribute: tapping it on a phone hands the
                text/vcard response to the OS, which opens the "Create New
                Contact" sheet instead of saving an opaque file. */}
            <a
              href="/obinna-ezeilo.vcf"
              type="text/vcard"
              className="text-muted no-underline hover:text-ink transition-colors"
            >
              Save Contact
            </a>
          </nav>
          <nav aria-label="Social" className="flex items-center gap-4">
            <a
              href="https://www.facebook.com/profile.php?id=61555954035710"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Devobi on Facebook"
              className="text-muted no-underline hover:text-accent-ink transition-colors"
            >
              <svg className="w-[17px] h-[17px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M24 12.073C24 5.446 18.627 0 12 0S0 5.446 0 12.073c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
              </svg>
            </a>
            <a
              href="https://www.linkedin.com/company/devobi-llc"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Devobi on LinkedIn"
              className="text-muted no-underline hover:text-accent-ink transition-colors"
            >
              <svg className="w-[17px] h-[17px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
              </svg>
            </a>
            <a
              href="https://www.youtube.com/@DevObi_ai"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Devobi on YouTube"
              className="text-muted no-underline hover:text-accent-ink transition-colors"
            >
              <svg className="w-[19px] h-[19px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
              </svg>
            </a>
            <a
              href="https://www.instagram.com/devobi_ai/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Devobi on Instagram"
              className="text-muted no-underline hover:text-accent-ink transition-colors"
            >
              <svg className="w-[17px] h-[17px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 0C8.74 0 8.333.015 7.053.072 5.775.132 4.905.333 4.14.63c-.789.306-1.459.717-2.126 1.384S.935 3.35.63 4.14C.333 4.905.131 5.775.072 7.053.012 8.333 0 8.74 0 12s.015 3.667.072 4.947c.06 1.277.261 2.148.558 2.913.306.788.717 1.459 1.384 2.126.667.666 1.336 1.079 2.126 1.384.766.296 1.636.499 2.913.558C8.333 23.988 8.74 24 12 24s3.667-.015 4.947-.072c1.277-.06 2.148-.262 2.913-.558.788-.306 1.459-.718 2.126-1.384.666-.667 1.079-1.335 1.384-2.126.296-.765.499-1.636.558-2.913.06-1.28.072-1.687.072-4.947s-.015-3.667-.072-4.947c-.06-1.277-.262-2.149-.558-2.913-.306-.789-.718-1.459-1.384-2.126C21.319 1.347 20.651.935 19.86.63c-.765-.297-1.636-.499-2.913-.558C15.667.012 15.26 0 12 0zm0 2.16c3.203 0 3.585.016 4.85.071 1.17.055 1.805.249 2.227.415.562.217.96.477 1.382.896.419.42.679.819.896 1.381.164.422.36 1.057.413 2.227.057 1.266.07 1.646.07 4.85s-.015 3.585-.074 4.85c-.061 1.17-.256 1.805-.421 2.227-.224.562-.479.96-.899 1.382-.419.419-.824.679-1.38.896-.42.164-1.065.36-2.235.413-1.274.057-1.649.07-4.859.07-3.211 0-3.586-.015-4.859-.074-1.171-.061-1.816-.256-2.236-.421-.569-.224-.96-.479-1.379-.899-.421-.419-.69-.824-.9-1.38-.165-.42-.359-1.065-.42-2.235-.045-1.26-.061-1.649-.061-4.844 0-3.196.016-3.586.061-4.861.061-1.17.255-1.814.42-2.234.21-.57.479-.96.9-1.381.419-.419.81-.689 1.379-.898.42-.166 1.051-.361 2.221-.421 1.275-.05 1.65-.06 4.859-.06l.045.03zm0 3.678c-3.405 0-6.162 2.76-6.162 6.162 0 3.405 2.76 6.162 6.162 6.162 3.405 0 6.162-2.76 6.162-6.162 0-3.405-2.76-6.162-6.162-6.162zM12 16c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4zm7.846-10.405c0 .795-.646 1.44-1.44 1.44-.795 0-1.44-.646-1.44-1.44 0-.794.646-1.439 1.44-1.439.793-.001 1.44.645 1.44 1.439z" />
              </svg>
            </a>
          </nav>
        </div>
      </footer>
      <Chatbot />
    </div>
  );
};

export default App;
