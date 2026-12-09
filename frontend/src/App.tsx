import { useEffect, useState } from "react";
import { Route, Routes } from "react-router-dom";
import { Sidebar } from "./components/Sidebar";
import { CommandPalette } from "./components/CommandPalette";
import { NewDocDialog, type NewDocPreset } from "./components/NewDocDialog";
import { ShellCtx } from "./lib/shell";
import { Dashboard } from "./pages/Dashboard";
import { Identity } from "./pages/Identity";
import { KnowledgePage } from "./pages/Knowledge";
import { Projects } from "./pages/Projects";
import { TypeListPage } from "./pages/TypeList";
import { Timeline } from "./pages/Timeline";
import { Inbox } from "./pages/Inbox";
import { PhaseNotice } from "./pages/PhaseNotice";
import { SettingsPage } from "./pages/Settings";
import { DocumentPage } from "./pages/Document";
import { SearchPage } from "./pages/Search";

function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem("ss-theme") ?? "dark");
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("ss-theme", theme);
  }, [theme]);
  return { theme, toggle: () => setTheme((t) => (t === "dark" ? "light" : "dark")) };
}

export function App() {
  const { theme, toggle } = useTheme();
  const [searchOpen, setSearchOpen] = useState(false);
  const [newPreset, setNewPreset] = useState<NewDocPreset | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen((o) => !o); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <ShellCtx.Provider value={{ openNew: (p) => setNewPreset(p ?? {}), openSearch: () => setSearchOpen(true) }}>
      <div className="flex h-full">
        <Sidebar onSearch={() => setSearchOpen(true)} theme={theme} toggleTheme={toggle} />
        <main className="flex-1 overflow-y-auto">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/identity" element={<Identity />} />
            <Route path="/knowledge" element={<KnowledgePage />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/ideas" element={<TypeListPage type="idea" titleKey="ideas" subtitle="Idee grezze e sviluppate, da qualunque sezione." />} />
            <Route path="/relationships" element={<TypeListPage type="person" titleKey="relationships" subtitle="Persone, collaborazioni e contatti rilevanti." />} />
            <Route path="/timeline" element={<Timeline />} />
            <Route path="/inbox" element={<Inbox />} />
            <Route path="/graph" element={<PhaseNotice which="graph" />} />
            <Route path="/assistant" element={<PhaseNotice which="assistant" />} />
            <Route path="/settings" element={<SettingsPage theme={theme} toggleTheme={toggle} />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/doc/:id" element={<DocumentPage />} />
            <Route path="*" element={<div className="p-10 text-muted">Pagina non trovata.</div>} />
          </Routes>
        </main>
      </div>
      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      <NewDocDialog preset={newPreset} onClose={() => setNewPreset(null)} />
    </ShellCtx.Provider>
  );
}
