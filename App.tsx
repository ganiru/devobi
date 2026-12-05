import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import { ThemeProvider } from './components/ThemeContext';
import Navbar from './components/Navbar';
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
import PricingPage from './components/PricingPage';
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
        <Navbar />
      </header>
      <main id="main-content" tabIndex={-1} className="flex-grow">
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/privacy" element={<Privacy />} />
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
          <Route path="/pricing" element={<PricingPage />} />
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
            <Link to="/pricing" className="text-muted no-underline hover:text-ink transition-colors">Pricing</Link>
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
          </nav>
        </div>
      </footer>
      <Chatbot />
    </div>
  );
};

export default App;
