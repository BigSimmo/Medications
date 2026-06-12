import React from 'react';
import type { Theme } from '../tokens';
import { lightTheme } from '../tokens';

/**
 * Context for the current UI theme. Components can access theme colours
 * via the useTheme hook. A provider should be placed at the root of
 * your application.
 */
export const ThemeContext = React.createContext<Theme>(lightTheme);

export interface ThemeProviderProps {
  theme?: Theme;
  children: React.ReactNode;
}

export const ThemeProvider: React.FC<ThemeProviderProps> = ({ theme = lightTheme, children }) => {
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => {
  return React.useContext(ThemeContext);
};
