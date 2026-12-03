import React, { createContext, useContext, useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

interface ThemeContextType {
  theme: Theme;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextType>({ theme: 'light', toggle: () => {} });

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Hydration safety: the prerenderer has no localStorage, so the server always
  // emits the light tree. Reading storage during the first render made a
  // returning dark-mode visitor hydrate a *different* tree (Navbar swaps its
  // icon), which React reports as error #418 and repairs by re-rendering the
  // whole page. Start light to match the HTML, then adopt the stored theme in
  // an effect — after hydration, where a re-render is legal.
  const [theme, setTheme] = useState<Theme>('light');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem('theme');
    if (stored === 'dark' || stored === 'light') setTheme(stored);
    setReady(true);
  }, []);

  // Waits for `ready` so the mount pass cannot overwrite the stored preference
  // with the placeholder 'light' before it has been read.
  useEffect(() => {
    if (!ready) return;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('theme', theme);
  }, [ready, theme]);

  const toggle = () => setTheme(t => t === 'light' ? 'dark' : 'light');

  return (
    <ThemeContext.Provider value={{ theme, toggle }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);
