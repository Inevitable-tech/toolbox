import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Nodes } from "mdast";

const parser = unified().use(remarkParse).use(remarkGfm, { singleTilde: false });

function visibleText(node: Nodes): string {
  if (node.type === "break") return "\n";
  if (node.type === "image" || node.type === "imageReference") return node.alt ?? "";
  if (node.type === "definition" || node.type === "thematicBreak") return "";
  if ("value" in node) return node.value;
  if (!("children" in node)) return "";
  const separator = node.type === "tableRow" ? "\t" :
    ["root", "blockquote", "list", "listItem", "table"].includes(node.type) ? "\n" : "";
  return node.children.map(visibleText).filter(Boolean).join(separator);
}

export function reviewText(source: string): string {
  return visibleText(parser.parse(source));
}
