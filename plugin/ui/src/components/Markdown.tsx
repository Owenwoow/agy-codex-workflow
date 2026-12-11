import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { copyText, openExternalLink, openFileLink } from "../api";
import { t } from "../i18n";
import { Icon } from "../icons";
import { parseMarkdown, type MdBlock, type MdInline, type TableAlign } from "../lib/markdown";
import { cn } from "../lib/utils";
import { pushToast } from "./Primitives";

function plainLength(inlines: MdInline[]): number {
  let len = 0;
  for (const node of inlines) {
    if (node.type === "text" || node.type === "code") len += node.value.length;
    else len += plainLength(node.children);
  }
  return len;
}

function alignClass(align: TableAlign): string | undefined {
  if (align === "center") return "md-align-center";
  if (align === "right") return "md-align-right";
  if (align === "left") return "md-align-left";
  return undefined;
}

function CodeBlockView({ lang, content }: { lang: string; content: string }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
    },
    [],
  );

  const handleCopy = async () => {
    const ok = await copyText(content);
    if (!ok) return;
    setCopied(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1200);
  };

  const copyBtn = (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={copied ? t("copiedShort") : "Copy"}
      aria-label={copied ? t("copiedShort") : "Copy"}
      className={cn(
        "inline-flex h-5 items-center gap-1 rounded-md px-1.5 font-sans text-[10.5px] font-medium transition-colors cursor-pointer outline-none",
        copied
          ? "text-[var(--ok-text)]"
          : "text-[var(--fg-subtle)] hover:bg-[var(--surface-3)] hover:text-[var(--fg)]",
      )}
    >
      <Icon name={copied ? "check" : "copy"} size={11} />
      <span>{copied ? t("copiedShort") : "Copy"}</span>
    </button>
  );

  return (
    <div className="md-codeblock group">
      {lang ? (
        <div className="md-codeblock-head">
          <span className="md-codeblock-lang">{lang}</span>
          {copyBtn}
        </div>
      ) : (
        <div className="md-codeblock-float">{copyBtn}</div>
      )}
      <pre className="md-codeblock-pre">
        <code>{content}</code>
      </pre>
    </div>
  );
}

function renderInlines(inlines: MdInline[], cwd?: string): ReactNode[] {
  return inlines.map((node, idx) => {
    switch (node.type) {
      case "text":
        return <Fragment key={idx}>{node.value}</Fragment>;
      case "code":
        return (
          <code key={idx} className="md-code">
            {node.value}
          </code>
        );
      case "strong":
        return <strong key={idx}>{renderInlines(node.children, cwd)}</strong>;
      case "em":
        return <em key={idx}>{renderInlines(node.children, cwd)}</em>;
      case "del":
        return (
          <del key={idx} className="md-del">
            {renderInlines(node.children, cwd)}
          </del>
        );
      case "link": {
        if (node.kind === "file") {
          const handleFileClick = async (e: MouseEvent<HTMLButtonElement>) => {
            e.preventDefault();
            e.stopPropagation();
            const res = await openFileLink(node.href, cwd);
            if (res.opened) pushToast(t("openedFileView"), "ok");
            else if (res.copied) pushToast(t("copied", { label: "Path" }), "info");
            else pushToast(t("clipboardUnavailable", { label: "Path", value: res.displayPath }), "err", 4000);
          };
          return (
            <button
              key={idx}
              type="button"
              title={node.href}
              onClick={(e) => void handleFileClick(e)}
              className="md-file-link"
            >
              {renderInlines(node.children, cwd)}
            </button>
          );
        }

        const isExternal = node.kind === "external";
        const handleLinkClick = (e: MouseEvent<HTMLAnchorElement>) => {
          if (!isExternal) return;
          e.preventDefault();
          void openExternalLink(node.href).then((res) => {
            if (!res.opened && res.copied) {
              pushToast(t("copied", { label: "URL" }), "info");
            }
          });
        };
        return (
          <a
            key={idx}
            href={node.href}
            target={isExternal ? "_blank" : undefined}
            rel={isExternal ? "noopener noreferrer" : undefined}
            onClick={handleLinkClick}
            className="md-link"
            title={node.href}
          >
            {renderInlines(node.children, cwd)}
          </a>
        );
      }
    }
  });
}

function renderLines(lines: MdInline[][], cwd?: string): ReactNode {
  return lines.map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {renderInlines(line, cwd)}
    </Fragment>
  ));
}

function renderBlocks(blocks: MdBlock[], cwd?: string): ReactNode[] {
  return blocks.map((block, idx) => {
    switch (block.type) {
      case "heading": {
        const cls = `md-h md-h${block.level}`;
        const content = renderInlines(block.inlines, cwd);
        if (block.level === 1) return <h1 key={idx} className={cls}>{content}</h1>;
        if (block.level === 2) return <h2 key={idx} className={cls}>{content}</h2>;
        if (block.level === 3) return <h3 key={idx} className={cls}>{content}</h3>;
        if (block.level === 4) return <h4 key={idx} className={cls}>{content}</h4>;
        if (block.level === 5) return <h5 key={idx} className={cls}>{content}</h5>;
        return <h6 key={idx} className={cls}>{content}</h6>;
      }

      case "paragraph":
        return <p key={idx}>{renderLines(block.lines, cwd)}</p>;

      case "code":
        return <CodeBlockView key={idx} lang={block.lang} content={block.content} />;

      case "hr":
        return <hr key={idx} className="md-hr" />;

      case "blockquote":
        return (
          <blockquote key={idx} className="md-quote">
            {renderBlocks(block.blocks, cwd)}
          </blockquote>
        );

      case "list": {
        const isTaskList = !block.ordered && block.items.some((item) => item.checked !== null);
        const items = block.items.map((item, i) => {
          const singlePara =
            item.blocks.length === 1 && item.blocks[0].type === "paragraph" ? item.blocks[0] : null;
          const body = singlePara ? renderLines(singlePara.lines, cwd) : renderBlocks(item.blocks, cwd);

          if (isTaskList) {
            const isChecked = item.checked === true;
            return (
              <li key={i} className="md-task-item">
                {item.checked !== null ? (
                  <span
                    aria-hidden="true"
                    className={cn("md-task-box", isChecked ? "md-task-box-done" : "md-task-box-todo")}
                  >
                    {isChecked && <Icon name="check" size={10} />}
                  </span>
                ) : (
                  <span className="md-task-dot" aria-hidden="true" />
                )}
                <div className={cn("min-w-0 flex-1", isChecked && "text-[var(--fg-muted)]")}>{body}</div>
              </li>
            );
          }

          return <li key={i}>{body}</li>;
        });

        if (block.ordered) {
          return (
            <ol key={idx} start={block.start !== 1 ? block.start : undefined} className="md-ol">
              {items}
            </ol>
          );
        }
        return (
          <ul key={idx} className={isTaskList ? "md-task-list" : "md-ul"}>
            {items}
          </ul>
        );
      }

      case "table": {
        const isKeyValue =
          block.headers.length === 2 &&
          block.rows.length > 0 &&
          plainLength(block.headers[0]) <= 24 &&
          block.rows.every((r) => plainLength(r[0] || []) <= 28);

        return (
          <div key={idx} className="md-table-wrap">
            <table className={cn("md-table", isKeyValue && "md-table-kv")}>
              <thead>
                <tr>
                  {block.headers.map((cell, ci) => (
                    <th key={ci} className={alignClass(block.alignments[ci] ?? null)}>
                      {renderInlines(cell, cwd)}
                    </th>
                  ))}
                </tr>
              </thead>
              {block.rows.length > 0 && (
                <tbody>
                  {block.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci} className={alignClass(block.alignments[ci] ?? null)}>
                          {renderInlines(cell, cwd)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        );
      }
    }
  });
}

export function MarkdownView({
  source,
  cwd,
  className,
}: {
  source: string;
  cwd?: string;
  className?: string;
}) {
  const blocks = useMemo(() => parseMarkdown(source || ""), [source]);
  if (!blocks.length) return null;
  return <div className={cn("md-body", className)}>{renderBlocks(blocks, cwd)}</div>;
}
