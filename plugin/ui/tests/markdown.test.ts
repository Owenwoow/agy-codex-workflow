import assert from "node:assert/strict";
import test from "node:test";
import { formatStepLabel, parseInline, parseMarkdown, splitTableRow, stripMarkdownLine } from "../src/lib/markdown.ts";

test("renders screenshot-like acceptance summary with GFM table (with and without blank lines)", () => {
  const tight = [
    "**结果 完成**",
    "| 验收项 | 结果 |",
    "|---|---|",
    "| [AC-1] 复习轮回炉 | 通过。首答保留遮词三按钮，五词小窗满后先回炉。 |",
    "| [AC-4] 睡前回顾 | 通过。完成写入 `evening: v2`。 |",
    "| [AC-6] 全量验证与范围 | 通过。仅修改白名单中的 5 个文件。 |",
    '**验证** `node --test "tests/*.test.js"`、`python pipeline/validate.py` (40 课，0 错误)、`python -m py_compile`',
  ].join("\n");

  const blocks = parseMarkdown(tight);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, "paragraph");
  assert.deepEqual(blocks[0].lines[0], [{ type: "strong", children: [{ type: "text", value: "结果 完成" }] }]);

  assert.equal(blocks[1].type, "table");
  assert.equal(blocks[1].headers.length, 2);
  assert.deepEqual(blocks[1].alignments, [null, null]);
  assert.equal(blocks[1].rows.length, 3);
  assert.deepEqual(blocks[1].rows[1][1], [
    { type: "text", value: "通过。完成写入 " },
    { type: "code", value: "evening: v2" },
    { type: "text", value: "。" },
  ]);

  assert.equal(blocks[2].type, "paragraph");
  const verifyLine = blocks[2].lines[0];
  assert.equal(verifyLine[0].type, "strong");
  assert.equal(verifyLine.filter((n) => n.type === "code").length, 3);
});

test("table parsing handles alignment, escaped pipes, inline code pipes, short delimiters, and uneven rows", () => {
  const md = [
    "Item | Status | Detail",
    ":---|:---:|---:",
    "Alpha | OK | `a | b` and \\| literal",
    "Beta | WARN",
    "Gamma | ERR | part1 | part2",
  ].join("\n");

  const blocks = parseMarkdown(md);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, "table");
  assert.deepEqual(blocks[0].alignments, ["left", "center", "right"]);
  assert.equal(blocks[0].rows.length, 3);

  // Row 0: code pipe preserved, escaped pipe unescaped
  assert.deepEqual(blocks[0].rows[0][2], [
    { type: "code", value: "a | b" },
    { type: "text", value: " and | literal" },
  ]);
  // Row 1: padded empty cell
  assert.deepEqual(blocks[0].rows[1][2], []);
  // Row 2: extra pipe merged losslessly into last column
  assert.deepEqual(blocks[0].rows[2][2], [{ type: "text", value: "part1 | part2" }]);

  assert.deepEqual(splitTableRow("|a|b|"), ["a", "b"]);
  const shortDelim = parseMarkdown("| A | B |\n|-|-|\n| 1 | 2 |");
  assert.equal(shortDelim.length, 1);
  assert.equal(shortDelim[0].type, "table");
});

test("headings H1-H6, horizontal rules, and recursive blockquotes", () => {
  const md = [
    "# Title H1",
    "#### Section `H4` ####",
    "---",
    "> Quote line 1",
    "> > Nested **quote**",
    "> - bullet inside quote",
  ].join("\n");

  const blocks = parseMarkdown(md);
  assert.equal(blocks.length, 4);
  assert.equal(blocks[0].type, "heading");
  assert.equal(blocks[0].level, 1);
  assert.equal(blocks[1].type, "heading");
  assert.equal(blocks[1].level, 4);
  assert.deepEqual(blocks[1].inlines, [
    { type: "text", value: "Section " },
    { type: "code", value: "H4" },
  ]);
  assert.equal(blocks[2].type, "hr");
  assert.equal(blocks[3].type, "blockquote");
  assert.equal(blocks[3].blocks.length, 3);
  assert.equal(blocks[3].blocks[1].type, "blockquote");
  assert.equal(blocks[3].blocks[2].type, "list");
});

test("fenced code blocks support language tags, tildes, 4-backtick nests, and unclosed fences", () => {
  const md = [
    "````markdown",
    "```ts",
    "const x = 1;",
    "```",
    "````",
    "",
    "~~~bash",
    "echo hi",
  ].join("\n");

  const blocks = parseMarkdown(md);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, "code");
  assert.equal(blocks[0].lang, "markdown");
  assert.equal(blocks[0].content, "```ts\nconst x = 1;\n```");

  assert.equal(blocks[1].type, "code");
  assert.equal(blocks[1].lang, "bash");
  assert.equal(blocks[1].content, "echo hi");
});

test("lists distinguish ordered vs unordered, preserve start, support nesting and task checkboxes", () => {
  const md = [
    "- [x] Done task",
    "- [ ] Pending task",
    "  - Nested bullet",
    "",
    "3. Third item",
    "4. Fourth item",
    "   ```js",
    "   console.log(4);",
    "   ```",
  ].join("\n");

  const blocks = parseMarkdown(md);
  assert.equal(blocks.length, 2);

  assert.equal(blocks[0].type, "list");
  assert.equal(blocks[0].ordered, false);
  assert.equal(blocks[0].items.length, 2);
  assert.equal(blocks[0].items[0].checked, true);
  assert.equal(blocks[0].items[1].checked, false);
  assert.equal(blocks[0].items[1].blocks.length, 2);
  assert.equal(blocks[0].items[1].blocks[1].type, "list");

  assert.equal(blocks[1].type, "list");
  assert.equal(blocks[1].ordered, true);
  assert.equal(blocks[1].start, 3);
  assert.equal(blocks[1].items.length, 2);
  assert.equal(blocks[1].items[1].blocks[1].type, "code");
});

test("inline parsing is CJK-safe, snake_case-safe, and rejects unsafe link protocols", () => {
  // CJK punctuation adjacent to bold
  const cjk = parseInline("完成**“双回顾”**与**[AC-1]**功能");
  assert.deepEqual(cjk, [
    { type: "text", value: "完成" },
    { type: "strong", children: [{ type: "text", value: "“双回顾”" }] },
    { type: "text", value: "与" },
    { type: "strong", children: [{ type: "text", value: "[AC-1]" }] },
    { type: "text", value: "功能" },
  ]);

  // snake_case & math stars must stay plain text
  const codeLike = parseInline("local_test_server.py and py_compile and 2 * 3 = 6 * 1");
  assert.deepEqual(codeLike, [
    { type: "text", value: "local_test_server.py and py_compile and 2 * 3 = 6 * 1" },
  ]);

  // Nested inline + strikethrough + bold-italic
  const nested = parseInline("**结果 `v2`** ~~旧版~~ ***重点***");
  assert.equal(nested[0].type, "strong");
  assert.equal(nested[2].type, "del");
  assert.equal(nested[4].type, "strong");

  // Links: safe external, balanced parens, file link, unsafe javascript rejected
  const links = parseInline(
    "[wiki](https://en.wikipedia.org/wiki/Foo_(bar)) [bad](javascript:alert(1)) [file](site/study.js) https://example.com/path。",
  );
  const linkNodes = links.filter((n) => n.type === "link");
  assert.equal(linkNodes.length, 3);
  assert.equal(linkNodes[0].href, "https://en.wikipedia.org/wiki/Foo_(bar)");
  assert.equal(linkNodes[0].kind, "external");
  assert.equal(linkNodes[1].href, "site/study.js");
  assert.equal(linkNodes[1].kind, "file");
  assert.equal(linkNodes[2].href, "https://example.com/path");
  assert.equal(linkNodes[2].kind, "external");
});

test("stripMarkdownLine and formatStepLabel clean markdown labels without corrupting shell commands", () => {
  assert.equal(stripMarkdownLine("**结果 完成**"), "结果 完成");
  assert.equal(stripMarkdownLine("### 验收结果 `v2`"), "验收结果 v2");
  assert.equal(stripMarkdownLine("| 验收项 | 结果 |"), "验收项 · 结果");

  assert.equal(formatStepLabel("**结果 完成**", "agentMessage"), "结果 完成");
  assert.equal(formatStepLabel("**Checking `study.js`**", "reasoning"), "Checking study.js");
  assert.equal(formatStepLabel("**结果 完成**"), "结果 完成");
  assert.equal(
    formatStepLabel('Run node --test "tests/*.test.js"', "commandExecution"),
    'Run node --test "tests/*.test.js"',
  );
  assert.equal(formatStepLabel('Run node --test "tests/*.test.js"'), 'Run node --test "tests/*.test.js"');
  assert.equal(formatStepLabel("Search for **/*.ts", "search"), "Search for **/*.ts");
  assert.equal(formatStepLabel("Search for **/*.ts"), "Search for **/*.ts");
});
