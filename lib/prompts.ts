export type PromptCategory = "general" | "design" | "coding" | "writing" | "research" | "image" | "video";

export const PROMPT_CATEGORIES: { id: PromptCategory; label: string }[] = [
  { id: "general", label: "通用" },
  { id: "design", label: "设计" },
  { id: "coding", label: "编程" },
  { id: "writing", label: "写作" },
  { id: "research", label: "研究" },
  { id: "image", label: "图像" },
  { id: "video", label: "视频" },
];

export function isPromptCategory(value: unknown): value is PromptCategory {
  return PROMPT_CATEGORIES.some(({ id }) => id === value);
}

export function extractPrompt(post: string) {
  const text = post.trim().replace(/\r\n/g, "\n");
  const marker = /^\s*(?:\*\*)?(?:(?:the )?prompt|提示词)\s*(?:\*\*)?[:：](?:\*\*)?\s*/im.exec(text);
  const candidate = marker ? text.slice(marker.index + marker[0].length).trim() : text;
  const fenced = /^```(?:text|txt|markdown|md)?[ \t]*\n([\s\S]+?)\n```[ \t]*(?:\n|$)/i.exec(candidate);
  if (fenced && (marker || !candidate.slice(fenced[0].length).trim())) return fenced[1].trim() || text;
  return candidate || text;
}
