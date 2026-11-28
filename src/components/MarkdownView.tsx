import ReactMarkdown from "react-markdown";

export function MarkdownView({ content }: { content: string }) {
  return (
    <div className="markdown-content min-w-0 text-sm leading-relaxed text-neutral-700">
      <ReactMarkdown>{content.replace(/[\u2028\u2029]/g, "\n")}</ReactMarkdown>
    </div>
  );
}
