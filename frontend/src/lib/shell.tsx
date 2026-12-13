import { createContext, useContext, useEffect, type ReactNode } from "react";
import type { NewDocPreset } from "../components/NewDocDialog";

export interface Crumb { label: ReactNode; to?: string }

export interface Shell {
  openNew: (p?: NewDocPreset) => void;
  openSearch: () => void;
  openCapture: () => void;
  focus: boolean;
  setFocus: (v: boolean) => void;
  setCrumbs: (c: Crumb[] | null) => void;
  menuOpen: boolean;
  toggleMenu: () => void;
}

export const ShellCtx = createContext<Shell>({
  openNew: () => {}, openSearch: () => {}, openCapture: () => {}, focus: false, setFocus: () => {}, setCrumbs: () => {}, menuOpen: false, toggleMenu: () => {},
});
export const useShell = () => useContext(ShellCtx);

/** Let a page describe where the reader is (shown in the top bar). Cleared on unmount. */
export function useCrumbs(crumbs: Crumb[] | null, deps: unknown[]) {
  const { setCrumbs } = useShell();
  useEffect(() => {
    setCrumbs(crumbs);
    return () => setCrumbs(null);
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}
