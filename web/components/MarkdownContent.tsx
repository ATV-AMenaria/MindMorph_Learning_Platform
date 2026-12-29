"use client";

import dynamic from "next/dynamic";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import "highlight.js/styles/tokyo-night-dark.css";
import type { GroundingInfo } from "@/lib/types";
import { citedText } from "./EvidenceSources";

const MermaidDiagram = dynamic(
  () => import("./MermaidDiagram").then((m) => m.MermaidDiagram),
  {
    ssr: false,
    loading: () => (
      <div className="skeleton-block my-4 flex h-44 items-center justify-center rounded-xl text-xs text-text-muted">
        Rendering diagram…
      </div>
    ),
  },
);

// rehype-highlight runs before these component overrides and only colorizes languages it
// recognizes; `ignoreMissing` makes it skip the ```mermaid fence untouched (no such grammar), so
// this override still sees the raw diagram source as a plain string. Route mermaid fences to a
// real diagram renderer; everything else falls through to react-markdown's (now highlighted)
// default code rendering.
const rehypeHighlightPlugins: [typeof rehypeHighlight, { ignoreMissing: boolean }][] = [
  [rehypeHighlight, { ignoreMissing: true }],
];

const markdownComponents: Components = {
  code(props) {
    const { className, children } = props;
    if (/\blanguage-mermaid\b/.test(className ?? "")) {
      return <MermaidDiagram code={String(children).trim()} />;
    }
    return <code className={className}>{children}</code>;
  },
  table({ children }) {
    return (
      <div className="my-4 overflow-x-auto">
        <table>{children}</table>
      </div>
    );
  },
  a({ href, children }) {
    const external = typeof href === "string" && /^https?:\/\//i.test(href);
    return (
      <a
        href={href}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        className="accent-ring rounded underline-offset-2"
      >
        {children}
      </a>
    );
  },
};

function normalizeHtmlBreaks(markdown: string): string {
  // Replace raw <br> tags outside fenced/inline code blocks so react-markdown never renders literal "<br>".
  return markdown
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((chunk, idx) => {
      if (idx % 2 === 1) return chunk;
      return chunk
        .split("\n")
        .map((line) =>
          line.trimStart().startsWith("|")
            ? line.replace(/<br\s*\/?>/gi, "; ")
            : line.replace(/<br\s*\/?>/gi, "  \n")
        )
        .join("\n");
    })
    .join("");
}

export function MarkdownContent({
  content,
  grounding,
  compact = false,
  className = "",
}: {
  content: string;
  grounding?: GroundingInfo | null;
  compact?: boolean;
  className?: string;
}) {
  const baseClass = compact
    ? "prose prose-invert prose-sm lesson-prose max-w-none break-words [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 [&_ul:last-child]:mb-0 [&_ol:last-child]:mb-0 [&_pre]:my-2 [&_pre]:max-w-full [&_pre]:overflow-x-auto"
    : "prose prose-invert lesson-prose max-w-none";

  return (
    <div className={className ? `${baseClass} ${className}` : baseClass}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={rehypeHighlightPlugins}
        components={markdownComponents}
      >
        {normalizeHtmlBreaks(citedText(content, grounding))}
      </ReactMarkdown>
    </div>
  );
}
