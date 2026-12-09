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

/** Anchor id for a heading; the table of contents and the rendered heading must agree. */
export function slugify(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "sezione";
}

export interface Heading { level: 2 | 3; text: string; id: string }

/** The h2/h3 headings of a Markdown text, outside code blocks, with unique ids. */
export function headingsOf(md: string): Heading[] {
  const out: Heading[] = [];
  const seen = new Map<string, number>();
  let fence = false;
  for (const line of md.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    const m = !fence && /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const text = m[2].replace(WIKI, (_x, t: string, l?: string) => (l ?? t)).replace(/[*_`]/g, "");
    const base = slugify(text);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push({ level: m[1].length as 2 | 3, text, id: n > 1 ? `${base}-${n}` : base });
  }
  return out;
}

const plainText = (node: unknown): string =>
  typeof node === "string" || typeof node === "number" ? String(node)
    : Array.isArray(node) ? node.map(plainText).join("")
      : node && typeof node === "object" && "props" in node ? plainText((node as { props: { children?: unknown } }).props.children) : "";

// The list item knows its source line; the checkbox inside it reads it from here.
const LineCtx = createContext<number>(-1);

/**
 * Renders Markdown with GFM (tables, checklists, code). `lineOffset` maps rendered lines back to
 * body lines so checklist items can be toggled from the preview (`onToggleTask(line, done)`).
 */
export function Markdown({ text, docPath, onToggleTask, lineOffset = 0 }: {
  text: string; docPath?: string; onToggleTask?: (line: number, done: boolean) => void; lineOffset?: number;
}) {
  // Same numbering as headingsOf, so anchors from the table of contents land on the right heading.
  const seen = new Map<string, number>();
  const anchor = (children: unknown) => {
    const base = slugify(plainText(children));
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base}-${n}` : base;
  };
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
          h2: ({ node: _n, children, ...rest }) => <h2 id={anchor(children)} {...rest}>{children}</h2>,
          h3: ({ node: _n, children, ...rest }) => <h3 id={anchor(children)} {...rest}>{children}</h3>,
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
