import { parseDocument } from "htmlparser2";
import { getElementsByTagName, textContent } from "domutils";
import type { AnyNode } from "domhandler";

export const parseHtml = parseDocument;
export const parseXml = (xml: string) => parseDocument(xml, { xmlMode: true });
export const elements = (node: { children: AnyNode[] }, tag: string) => getElementsByTagName(tag, node.children);
export const collapse = (value: string) => value.replace(/\s+/g, " ").trim();
export const plain = (node: AnyNode) => collapse(textContent(node));

const hidden = new Set(["script", "style", "noscript", "nav", "footer"]);
export function visibleText(html: string) {
  const tree = parseHtml(html);
  const selected = elements(tree, "main")[0] ?? elements(tree, "article")[0] ?? elements(tree, "body")[0] ?? tree;
  const chunks: string[] = [];
  const stack: AnyNode[] = [selected];
  while (stack.length) {
    const next = stack.pop()!;
    if ("name" in next && hidden.has(next.name)) continue;
    if (next.type === "text") chunks.push(next.data);
    if ("children" in next) {
      for (let i = next.children.length - 1; i >= 0; i--) stack.push(next.children[i]);
    }
  }
  return collapse(chunks.join(" "));
}
