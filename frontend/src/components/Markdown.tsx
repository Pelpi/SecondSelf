import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Link } from "react-router-dom";

// [[id]] and [[id|label]] become internal links before rendering.
const WIKI = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g;
const toLinks = (md: string) =>
  md.replace(WIKI, (_m, target: string, lbl?: string) => `[${(lbl ?? target).trim()}](wiki:${encodeURIComponent(target.trim())})`);

export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-doc">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => (url.startsWith("wiki:") ? url : /^(https?:|mailto:|#|\/|\.)/.test(url) || !url.includes(":") ? url : "")}
        components={{
          a: ({ href, children }) =>
            href?.startsWith("wiki:") ? (
              <Link to={`/doc/${href.slice(5)}`}>{children}</Link>
            ) : (
              <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>
            ),
          img: ({ alt }) => <span className="text-subtle">[immagine: {alt}]</span>,
        }}
      >
        {toLinks(text)}
      </ReactMarkdown>
    </div>
  );
}
