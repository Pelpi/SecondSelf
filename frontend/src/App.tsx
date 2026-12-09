import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Sidebar } from "./components/Sidebar";
import { CommandPalette } from "./components/CommandPalette";
import { NewDocDialog, type NewDocPreset } from "./components/NewDocDialog";
import { ShellCtx } from "./lib/shell";
import { Dashboard } from "./pages/Dashboard";
import { Identity } from "./pages/Identity";
import { LibraryPageView } from "./pages/Library";
import { Projects } from "./pages/Projects";
import { Timeline } from "./pages/Timeline";
import { Inbox } from "./pages/Inbox";
import { GraphPage } from "./pages/Graph";
import { ImportPage } from "./pages/Import";
import { Onboarding } from "./pages/Onboarding";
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
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("ss-sidebar") === "collapsed" || window.innerWidth < 900);

  useEffect(() => { localStorage.setItem("ss-sidebar", collapsed ? "collapsed" : "open"); }, [collapsed]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen((o) => !o); }
      if ((e.ctrlKey || e.metaKey) && e.key === "\\") { e.preventDefault(); setCollapsed((c) => !c); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <ShellCtx.Provider value={{ openNew: (p) => setNewPreset(p ?? {}), openSearch: () => setSearchOpen(true) }}>
      <div className="flex h-full">
        <Sidebar theme={theme} toggleTheme={toggle} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
        <main className="min-w-0 flex-1 overflow-y-auto">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/inbox" element={<Inbox />} />
            <Route path="/library" element={<LibraryPageView />} />
            <Route path="/favorites" element={<LibraryPageView fixedView="favorites" />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/graph" element={<GraphPage />} />
            <Route path="/timeline" element={<Timeline />} />
            <Route path="/identity" element={<Identity />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/onboarding" element={<Onboarding />} />
            <Route path="/assistant" element={<PhaseNotice which="assistant" />} />
            <Route path="/settings" element={<SettingsPage theme={theme} toggleTheme={toggle} />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/doc/:id" element={<DocumentPage />} />
            {/* Phase 1 addresses keep working */}
            <Route path="/knowledge" element={<Navigate to="/library" replace />} />
            <Route path="/ideas" element={<Navigate to="/library?view=type&type=idea" replace />} />
            <Route path="/relationships" element={<Navigate to="/library?view=type&type=person" replace />} />
            <Route path="*" element={<div className="p-10 text-muted">Pagina non trovata.</div>} />
          </Routes>
        </main>
      </div>
      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      <NewDocDialog preset={newPreset} onClose={() => setNewPreset(null)} />
    </ShellCtx.Provider>
  );
}
