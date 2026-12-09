import { createContext, useContext } from "react";
import type { NewDocPreset } from "../components/NewDocDialog";

export const ShellCtx = createContext<{ openNew: (p?: NewDocPreset) => void; openSearch: () => void }>({
  openNew: () => {}, openSearch: () => {},
});
export const useShell = () => useContext(ShellCtx);
