import { createContext, useContext } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Link } from "react-router-dom";

// [[id]] and [[id|label]] become internal links before rendering.
const WIKI = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g;
const toLinks = (md: string) =>
  md.replace(WIKI, (_m, target: string, lbl?: string) => `[${(lbl ?? target).trim()}](wiki:${encodeURIComponent(target.trim())})`);

/** Resolve a relative link written in a document (e.g. ../99_ASSETS/pdf/2026/x.pdf) against its folder. */
function resolveVault(href: string, docPath?: string): string | null {
  if (!docPath || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("/") || href.startsWith("#")) return null;
  const parts = docPath.split("/").slice(0, -1);
  for (const seg of decodeURIComponent(href.split("#")[0]).split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

// The list item knows its source line; the checkbox inside it reads it from here.
const LineCtx = createContext<number>(-1);

/**
 * Renders Markdown with GFM (tables, checklists, code). `lineOffset` maps rendered lines back to
 * body lines so checklist items can be toggled from the preview (`onToggleTask(line, done)`).
 */
export function Markdown({ text, docPath, onToggleTask, lineOffset = 0 }: {
  text: string; docPath?: string; onToggleTask?: (line: number, done: boolean) => void; lineOffset?: number;
}) {
  return (
    <div className="prose-doc">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => (url.startsWith("wiki:") ? url : /^(https?:|mailto:|#|\/|\.)/.test(url) || !url.includes(":") ? url : "")}
        components={{
          a: ({ href, children }) => {
            if (href?.startsWith("wiki:")) return <Link to={`/doc/${href.slice(5)}`}>{children}</Link>;
            const vault = href ? resolveVault(href, docPath) : null;
            if (vault?.startsWith("99_ASSETS/")) return <a href={`/api/assets?path=${encodeURIComponent(vault)}`} target="_blank" rel="noreferrer">{children}</a>;
            return <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>;
          },
          img: ({ src, alt }) => {
            const vault = typeof src === "string" ? resolveVault(src, docPath) : null;
            return vault?.startsWith("99_ASSETS/")
              ? <img src={`/api/assets?path=${encodeURIComponent(vault)}`} alt={alt ?? ""} className="max-w-full rounded-md border border-line" />
              : <span className="text-subtle">[immagine esterna non caricata: {alt}]</span>;
          },
          li: ({ node, children, ...rest }) => (
            <LineCtx.Provider value={(node?.position?.start.line ?? 0) - 1 - lineOffset}>
              <li {...rest}>{children}</li>
            </LineCtx.Provider>
          ),
          input: ({ node: _n, checked, type, ...rest }) => {
            if (type !== "checkbox") return <input type={type} {...rest} />;
            return <TaskBox checked={!!checked} onToggle={onToggleTask} />;
          },
        }}
      >
        {toLinks(text)}
      </ReactMarkdown>
    </div>
  );
}

function TaskBox({ checked, onToggle }: { checked: boolean; onToggle?: (line: number, done: boolean) => void }) {
  const line = useContext(LineCtx);
  return (
    <input type="checkbox" checked={checked} disabled={!onToggle || line < 0}
      onChange={(e) => onToggle?.(line, e.target.checked)}
      className={onToggle ? "cursor-pointer" : undefined} aria-label="Attività" />
  );
}
