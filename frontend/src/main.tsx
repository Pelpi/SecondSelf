import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import { App } from "./App";
import { MetaProvider } from "./lib/meta";

// After an update, a window opened earlier may ask for page files that no longer exist.
// Reload once to pick up the new version instead of stopping on a blank screen.
window.addEventListener("vite:preloadError", (e) => {
  const last = Number(sessionStorage.getItem("ss-reloaded") || 0);
  if (Date.now() - last < 30_000) return; // already tried: let the error screen explain
  e.preventDefault();
  sessionStorage.setItem("ss-reloaded", String(Date.now()));
  location.reload();
});

/** Shows what went wrong, with a way out, instead of a blank page. */
class Crash extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" style={{ font: "15px/1.5 system-ui, sans-serif", maxWidth: "36rem", margin: "15vh auto", padding: "0 1.5rem" }}>
        <h1 style={{ fontSize: 20, marginBottom: 8 }}>SELF CASTLE si è fermato su un errore</h1>
        <p>I tuoi documenti non sono stati toccati. Ricarica la pagina; se l'errore torna, avvia <code>start.bat update</code>.</p>
        <pre style={{ whiteSpace: "pre-wrap", background: "#f6efe0", padding: 12, borderRadius: 10, fontSize: 12 }}>{error.message}</pre>
        <button onClick={() => location.assign("/")} style={{ padding: "8px 16px", borderRadius: 10, border: "1px solid #c9bfa6", background: "#fff", cursor: "pointer" }}>
          Ricarica
        </button>
      </div>
    );
  }
}

const root = document.getElementById("root")!;
createRoot(root).render(
  <StrictMode>
    <Crash>
      <BrowserRouter>
        <MetaProvider>
          <App />
        </MetaProvider>
      </BrowserRouter>
    </Crash>
  </StrictMode>,
);
