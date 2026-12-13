import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { CommandPalette } from "./components/CommandPalette";
import { CaptureDialog } from "./components/CaptureDialog";
import { NewDocDialog, type NewDocPreset } from "./components/NewDocDialog";
import { Loading } from "./components/ui";
import { ShellCtx, type Crumb } from "./lib/shell";
import { ToastProvider } from "./lib/toast";
import { ApprovalProvider } from "./components/Approval";
import { cn } from "./lib/utils";
import { Dashboard } from "./pages/Dashboard";

// Every page but the entrance is loaded on demand (the 3D scenes are split out further).
const named = <K extends string>(load: () => Promise<Record<K, React.ComponentType<any>>>, key: K) => // eslint-disable-line @typescript-eslint/no-explicit-any
  lazy(() => load().then((m) => ({ default: m[key] })));
const Identity = named(() => import("./pages/Identity"), "Identity");
const LibraryPageView = named(() => import("./pages/Library"), "LibraryPageView");
const Projects = named(() => import("./pages/Projects"), "Projects");
const Timeline = named(() => import("./pages/Timeline"), "Timeline");
const Inbox = named(() => import("./pages/Inbox"), "Inbox");
const GraphPage = named(() => import("./pages/Graph"), "GraphPage");
const ImportPage = named(() => import("./pages/Import"), "ImportPage");
const Onboarding = named(() => import("./pages/Onboarding"), "Onboarding");
const SettingsPage = named(() => import("./pages/Settings"), "SettingsPage");
const DocumentPage = named(() => import("./pages/Document"), "DocumentPage");
const SearchPage = named(() => import("./pages/Search"), "SearchPage");
const LibrarianPage = named(() => import("./pages/Librarian"), "LibrarianPage");
const AISettingsPage = named(() => import("./pages/AISettings"), "AISettingsPage");
const MemoryPage = named(() => import("./pages/Memory"), "MemoryPage");
const BridgePage = named(() => import("./pages/Bridge"), "BridgePage");
const MaintenancePage = named(() => import("./pages/Maintenance"), "MaintenancePage");
const TowerPage = named(() => import("./pages/Tower"), "TowerPage");
const InsidePage = named(() => import("./pages/Inside"), "InsidePage");
const WorkshopPage = named(() => import("./pages/Workshop"), "WorkshopPage");
const ResidentsPage = named(() => import("./pages/Residents"), "ResidentsPage");
const CouncilPage = named(() => import("./pages/Council"), "CouncilPage");
const BoardPage = named(() => import("./pages/Board"), "BoardPage");
const ChroniclesPage = named(() => import("./pages/Chronicles"), "ChroniclesPage");
const GardenPage = named(() => import("./pages/Garden"), "GardenPage");
const ObservatoryPage = named(() => import("./pages/Observatory"), "ObservatoryPage");

function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem("ss-theme") ?? "dark");
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("ss-theme", theme);
    window.dispatchEvent(new Event("ss:theme"));
  }, [theme]);
  return { theme, toggle: () => setTheme((t) => (t === "dark" ? "light" : "dark")) };
}

export function App() {
  const { theme, toggle } = useTheme();
  const loc = useLocation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [newPreset, setNewPreset] = useState<NewDocPreset | null>(null);
  const [focus, setFocus] = useState(false);
  const [crumbs, setCrumbs] = useState<Crumb[] | null>(null);
  // the menu is a drawer: hidden until asked for, closed again on every navigation
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => { setMenuOpen(false); }, [loc.pathname, loc.search]);
  useEffect(() => { if (!loc.pathname.startsWith("/doc/")) setFocus(false); }, [loc.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen((o) => !o); }
      else if (mod && e.key.toLowerCase() === "j") { e.preventDefault(); setSearchOpen(false); setCaptureOpen(true); }
      else if (mod && e.key === "\\") { e.preventDefault(); setMenuOpen((o) => !o); }
      else if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openNew = useCallback((p?: NewDocPreset) => setNewPreset(p ?? {}), []);
  const shell = {
    openNew, openSearch: () => { setMenuOpen(false); setSearchOpen(true); }, openCapture: () => setCaptureOpen(true),
    menuOpen, toggleMenu: () => setMenuOpen((o) => !o),
    focus, setFocus, setCrumbs,
  };
  const isDoc = loc.pathname.startsWith("/doc/");

  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
      <ApprovalProvider>
        <ShellCtx.Provider value={shell}>
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded focus:bg-surface focus:px-3 focus:py-2">Vai al contenuto</a>
          <div className="flex h-full">
            <AnimatePresence>
              {menuOpen && !focus && (
                <>
                  <motion.div key="scrim" className="fixed inset-0 z-40 bg-[color-mix(in_srgb,var(--fg)_22%,transparent)] backdrop-blur-[1.5px]"
                    initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={() => setMenuOpen(false)} aria-hidden />
                  <motion.div key="drawer" id="menu" className="fixed inset-y-0 left-0 z-50 shadow-[0_0_40px_-10px_rgba(57,53,47,0.45)]"
                    initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}>
                    <Sidebar theme={theme} toggleTheme={toggle} collapsed={false} onToggle={() => setMenuOpen(false)} />
                  </motion.div>
                </>
              )}
            </AnimatePresence>
            <main id="main" className={cn("relative min-w-0 flex-1 overflow-y-auto", focus && "bg-bg")}>
              {!focus && <TopBar crumbs={crumbs} />}
              <Suspense fallback={<Loading />}>
                <motion.div key={isDoc ? "doc" : loc.pathname} className="min-h-[calc(100%-3rem)]"
                  initial={isDoc ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
                  <Routes location={loc}>
                    <Route path="/" element={<Dashboard />} />
                    <Route path="/tower/:key" element={<TowerPage />} />
                    <Route path="/castle/:slug" element={<InsidePage />} />
                    <Route path="/workshop" element={<WorkshopPage />} />
                    <Route path="/residents" element={<ResidentsPage />} />
                    <Route path="/residents/:id" element={<ResidentsPage />} />
                    <Route path="/council" element={<CouncilPage />} />
                    <Route path="/board" element={<BoardPage board="notice" />} />
                    <Route path="/quests" element={<BoardPage board="quest" />} />
                    <Route path="/chronicles" element={<ChroniclesPage />} />
                    <Route path="/garden" element={<GardenPage />} />
                    <Route path="/observatory" element={<ObservatoryPage />} />
                    <Route path="/inbox" element={<Inbox />} />
                    <Route path="/library" element={<LibraryPageView />} />
                    <Route path="/favorites" element={<LibraryPageView fixedView="favorites" />} />
                    <Route path="/projects" element={<Projects />} />
                    <Route path="/graph" element={<GraphPage />} />
                    <Route path="/timeline" element={<Timeline />} />
                    <Route path="/identity" element={<Identity />} />
                    <Route path="/import" element={<ImportPage />} />
                    <Route path="/onboarding" element={<Onboarding />} />
                    <Route path="/assistant" element={<LibrarianPage />} />
                    <Route path="/ai" element={<AISettingsPage />} />
                    <Route path="/memory" element={<MemoryPage />} />
                    <Route path="/bridge" element={<BridgePage />} />
                    <Route path="/maintenance" element={<MaintenancePage />} />
                    <Route path="/settings" element={<SettingsPage theme={theme} toggleTheme={toggle} />} />
                    <Route path="/search" element={<SearchPage />} />
                    <Route path="/doc/:id" element={<DocumentPage />} />
                    {/* Phase 1 addresses keep working */}
                    <Route path="/knowledge" element={<Navigate to="/library" replace />} />
                    <Route path="/ideas" element={<Navigate to="/library?room=ideas" replace />} />
                    <Route path="/relationships" element={<Navigate to="/library?type=person" replace />} />
                    <Route path="*" element={<div className="px-8 py-16 font-display text-[28px] text-muted">Questa pagina non esiste.</div>} />
                  </Routes>
                </motion.div>
              </Suspense>
            </main>
          </div>
          <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} theme={theme} toggleTheme={toggle} />
          <CaptureDialog open={captureOpen} onClose={() => setCaptureOpen(false)} />
          <NewDocDialog preset={newPreset} onClose={() => setNewPreset(null)} />
        </ShellCtx.Provider>
      </ApprovalProvider>
      </ToastProvider>
    </MotionConfig>
  );
}
