import React, { createContext, useContext, useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

interface ThemeContextType {
  theme: Theme;
  toggle: () => void;
}

// The black-and-gold identity is the default and lives in `:root`, so the
// placeholder theme is 'dark' to match the HTML the prerenderer emits. Choosing
// 'light' opts into the ivory palette via a `.light` class on <html>.
const ThemeContext = createContext<ThemeContextType>({ theme: 'dark', toggle: () => {} });

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Hydration safety: the prerenderer has no localStorage, so the server always
  // emits the dark tree. Reading storage during the first render made a
  // returning light-mode visitor hydrate a *different* tree (Navbar swaps its
  // icon), which React reports as error #418 and repairs by re-rendering the
  // whole page. Start dark to match the HTML, then adopt the stored theme in
  // an effect — after hydration, where a re-render is legal.
  const [theme, setTheme] = useState<Theme>('dark');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem('theme');
    if (stored === 'dark' || stored === 'light') setTheme(stored);
    setReady(true);
  }, []);

  // Waits for `ready` so the mount pass cannot overwrite the stored preference
  // with the placeholder 'dark' before it has been read.
  useEffect(() => {
    if (!ready) return;
    const root = document.documentElement;
    root.classList.toggle('light', theme === 'light');
    root.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('theme', theme);
  }, [ready, theme]);

  const toggle = () => setTheme(t => (t === 'light' ? 'dark' : 'light'));

  return (
    <ThemeContext.Provider value={{ theme, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
