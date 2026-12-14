import remarkFrontmatter from "remark-frontmatter";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
/** The MDX components bench shows a good and a bad example with. */
export const EXAMPLE_COMPONENTS = ["Do", "Dont"];
const dedent = (text) => {
    const lines = text.replace(/^\n+|\s+$/g, "").split("\n");
    const indent = Math.min(...lines.filter((line) => line.trim()).map((line) => /^\s*/.exec(line)?.[0].length ?? 0));
    return lines.map((line) => line.slice(indent)).join("\n");
};
/**
 * <Do> and <Dont> hold live JSX. Bench draws it and shows its source under it, so this moves the
 * JSX into an <Example> and adds the same text as a tsx code block for the highlighter.
 */
function remarkExamples() {
    return (tree, file) => {
        const source = String(file.value);
        const visit = (node) => {
            const children = node.children ?? [];
            const first = children[0]?.position?.start.offset;
            const last = children.at(-1)?.position?.end.offset;
            if (node.type === "mdxJsxFlowElement" &&
                EXAMPLE_COMPONENTS.some((name) => name === node.name) &&
                first !== undefined &&
                last !== undefined) {
                node.children = [
                    { type: "mdxJsxFlowElement", name: "Example", children },
                    {
                        type: "code",
                        lang: "tsx",
                        value: dedent(source.slice(source.lastIndexOf("\n", first) + 1, last))
                    }
                ];
                return;
            }
            children.forEach(visit);
        };
        visit(tree);
    };
}
export const mdxOptions = {
    remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter, remarkExamples]
};
const TOKEN_VAR = {
    comment: "var(--bench-code-token-comment)",
    string: "var(--bench-code-token-string)",
    keyword: "var(--bench-code-token-keyword)",
    constant: "var(--bench-code-token-constant)",
    function: "var(--bench-code-token-function)",
    punctuation: "var(--bench-code-token-punctuation)"
};
const JS_KEYWORDS = new Set([
    "as",
    "async",
    "await",
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "default",
    "delete",
    "do",
    "else",
    "enum",
    "export",
    "extends",
    "finally",
    "for",
    "from",
    "function",
    "if",
    "implements",
    "import",
    "in",
    "instanceof",
    "interface",
    "keyof",
    "let",
    "new",
    "of",
    "readonly",
    "return",
    "satisfies",
    "static",
    "switch",
    "throw",
    "try",
    "type",
    "typeof",
    "var",
    "void",
    "while"
]);
const JS_CONSTANTS = new Set(["true", "false", "null", "undefined", "NaN", "Infinity"]);
const BASH_KEYWORDS = new Set([
    "bun",
    "bunx",
    "cd",
    "cp",
    "echo",
    "export",
    "git",
    "mkdir",
    "npm",
    "npx",
    "pnpm",
    "rm",
    "yarn"
]);
const CODE_TOKEN_RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?(?:px|rem|em|%|ms|s)?\b)|(--[a-zA-Z0-9-]+|@[a-zA-Z-]+)|(<\/?[A-Za-z][A-Za-z0-9.:-]*|\/>)|([A-Za-z_$][A-Za-z0-9_$]*)|([{}()[\].,:;?=<>/+\-*!&|]+)/g;
function tokenizeCode(code, lang) {
    const normalized = lang.toLowerCase();
    const isCss = normalized === "css";
    const isBash = normalized === "bash" || normalized === "sh" || normalized === "shell";
    const isJson = normalized === "json";
    const tokens = [];
    let lastIndex = 0;
    const push = (kind, text) => {
        if (!text)
            return;
        const prev = tokens.at(-1);
        if (prev && prev.kind === kind) {
            prev.text += text;
            return;
        }
        tokens.push({ kind, text });
    };
    CODE_TOKEN_RE.lastIndex = 0;
    let match;
    while ((match = CODE_TOKEN_RE.exec(code)) !== null) {
        if (match.index > lastIndex) {
            push("plain", code.slice(lastIndex, match.index));
        }
        const [full, comment, str, num, cssSpecial, tag, ident, punct] = match;
        if (comment) {
            // Only treat `#...` as comment in bash/sh; in CSS/TS it can be hex or private field
            if (comment.startsWith("#") && !isBash) {
                push("constant", comment);
            }
            else {
                push("comment", comment);
            }
        }
        else if (str) {
            const after = code.slice(match.index + full.length).trimStart();
            push(isJson && after.startsWith(":") ? "keyword" : "string", str);
        }
        else if (num) {
            push("constant", num);
        }
        else if (cssSpecial) {
            push(cssSpecial.startsWith("@") ? "keyword" : "constant", cssSpecial);
        }
        else if (tag) {
            if (tag === "/>") {
                push("punctuation", tag);
            }
            else {
                const prefix = tag.startsWith("</") ? "</" : "<";
                push("punctuation", prefix);
                push("function", tag.slice(prefix.length));
            }
        }
        else if (ident) {
            const after = code.slice(match.index + full.length);
            if (isBash && BASH_KEYWORDS.has(ident)) {
                push("keyword", ident);
            }
            else if (isCss && /^\s*:/.test(after)) {
                push("keyword", ident);
            }
            else if (!isCss && !isBash && JS_KEYWORDS.has(ident)) {
                push("keyword", ident);
            }
            else if (!isCss && !isBash && JS_CONSTANTS.has(ident)) {
                push("constant", ident);
            }
            else if (/^\s*\(/.test(after)) {
                push("function", ident);
            }
            else {
                push("plain", ident);
            }
        }
        else if (punct) {
            push("punctuation", punct);
        }
        else {
            push("plain", full);
        }
        lastIndex = match.index + full.length;
    }
    if (lastIndex < code.length) {
        push("plain", code.slice(lastIndex));
    }
    return tokens;
}
function extractText(node) {
    if (node.type === "text")
        return node.value ?? "";
    return (node.children ?? []).map(extractText).join("");
}
/**
 * Zero-dependency rehype syntax highlighter emitting spans colored via Bench's
 * `--bench-code-token-*` CSS variables (light-dark neutral palette, 0ms cold start).
 */
function rehypeBenchHighlight() {
    return (tree) => {
        const visit = (node) => {
            if (node.type === "element" && node.tagName === "pre") {
                const codeNode = (node.children ?? []).find((child) => child.type === "element" && child.tagName === "code");
                if (codeNode) {
                    const classList = codeNode.properties?.["className"];
                    const classes = Array.isArray(classList)
                        ? classList.map(String)
                        : typeof classList === "string"
                            ? classList.split(/\s+/)
                            : [];
                    const langClass = classes.find((cls) => cls.startsWith("language-"));
                    const lang = langClass ? langClass.slice("language-".length) : "tsx";
                    const raw = extractText(codeNode).replace(/\n$/, "");
                    const tokens = tokenizeCode(raw, lang);
                    node.properties = {
                        ...(node.properties ?? {}),
                        className: ["bench-code", `language-${lang}`]
                    };
                    codeNode.children = tokens.map((token) => token.kind === "plain"
                        ? { type: "text", value: token.text }
                        : {
                            type: "element",
                            tagName: "span",
                            properties: { style: `color:${TOKEN_VAR[token.kind]}` },
                            children: [{ type: "text", value: token.text }]
                        });
                    return;
                }
            }
            for (const child of node.children ?? []) {
                visit(child);
            }
        };
        visit(tree);
    };
}
/** What the viewer compiles a doc page with: the checks' options plus zero-dep code highlighting. */
export const pageMdxOptions = {
    ...mdxOptions,
    rehypePlugins: [rehypeBenchHighlight]
};
//# sourceMappingURL=mdx-options.js.map