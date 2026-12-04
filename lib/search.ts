import { PROMPT_CATEGORIES } from "./prompts.ts";
import type { ToolSummary } from "@/lib/types";

export interface IndexedTool {
  tool: ToolSummary;
  nameLower: string;
  domainLower: string;
  domainStem: string;
  canonicalLower: string;
  aliasesLower: string[];
  bodyLower: string;
  collectedTs: number;
}

export function buildSearchIndex(tools: ToolSummary[]): IndexedTool[] {
  return tools.map((tool) => {
    const domainLower = (tool.domain || "").toLowerCase();
    const domainStem = domainLower.split(".")[0] || domainLower;
    const aliasesLower = (tool.aliases || []).map((a) => a.toLowerCase());
    const categoryLabel = PROMPT_CATEGORIES.find(({ id }) => id === tool.prompt?.category)?.label;
    const bodyParts = [
      tool.tagline || "",
      tool.summary || "",
      ...(tool.features || []),
      ...(tool.useCases || []),
      tool.prompt?.text || "",
      tool.prompt?.title || "",
      tool.prompt?.category || "",
      categoryLabel || "",
    ];

    return {
      tool,
      nameLower: (tool.name || "").toLowerCase(),
      domainLower,
      domainStem,
      canonicalLower: (tool.canonicalUrl || "").toLowerCase(),
      aliasesLower,
      bodyLower: bodyParts.join(" \n ").toLowerCase(),
      collectedTs: Date.parse(tool.collectedAt || "") || 0,
    };
  });
}

function scoreSingleToken(item: IndexedTool, token: string): number {
  // Tier 1: Exact name or domain match
  if (item.nameLower === token || item.domainLower === token || item.domainStem === token) {
    return 1000;
  }

  // Exact alias match
  if (item.aliasesLower.some((alias) => alias === token)) {
    return 860;
  }

  // Tier 2: Prefix match on name or domain
  if (item.nameLower.startsWith(token) || item.domainLower.startsWith(token)) {
    return 720;
  }

  if (item.aliasesLower.some((alias) => alias.startsWith(token))) {
    return 620;
  }

  // Tier 3: Substring match on name, domain, canonical URL, or aliases
  if (item.nameLower.includes(token)) {
    return 520;
  }
  if (item.domainLower.includes(token) || item.canonicalLower.includes(token)) {
    return 460;
  }
  if (item.aliasesLower.some((alias) => alias.includes(token))) {
    return 420;
  }

  // Tier 4: Match on summary, features, and use cases (Chinese & English substring)
  if (item.bodyLower.includes(token)) {
    return 240;
  }

  return 0;
}

// Match a complete capability query before expanding it. Extra qualifiers keep
// the original keyword semantics (for example, "voice transcription pricing").
const capabilities = [
  {
    query: /^(?=.*(?:inspiration|gallery|collection|examples|合集|集合|灵感|案例|图库|库))(?:(?:ui|web|website|interface|design|设计|界面|网页|网站|灵感|案例|合集|集合|集合站|参考|图库|库|inspiration|gallery|collection|examples|curated|browse)\s*)+$/i,
    evidence: [/curated gallery|design inspiration|设计灵感|案例合集/, /searchable library of real|hand-picked websites|interface patterns/],
  },
  {
    query: /^(?=.*(?:transcri|dictation|to.text|转文字|转写|听写))(?:(?:voice|speech|audio|recording|transcription|transcribe|to|text|dictation|语音|音频|转文字|转写|听写)\s*)+$/i,
    evidence: [/transcri(?:be|pt)|speech.to.text|语音转文字|音频转写/, /speech converted to text|voice dictation|spoken words into text/],
  },
  {
    query: /^(?=.*(?:agent|智能体))(?=.*(?:orchestrat|workflow|编排|协作|工作流))(?:(?:multi|ai|agents?|team|orchestration|workflows?|多个|多|智能体|编排|协作|工作流)[\s-]*)+$/i,
    evidence: [/multi.agent|teams of agents|agent orchestration|智能体编排/, /agents? and workflows?|workflows? and agents?|agent workflows?/],
  },
  {
    query: /^(?=.*(?:agent|智能体))(?=.*(?:memory|记忆))(?:(?:agents?|memory|persistent|long.term|for|智能体|长期|记忆|给|加)\s*)+$/i,
    evidence: [/memory (?:for|infrastructure)|agent memory|long.term memory|memory layer/],
  },
  {
    query: /^(?:screen record(?:er|ing)|屏幕录制|录屏(?:工具)?|屏幕\s*recording)$/i,
    evidence: [/screen record|record (?:your |the )?screen|屏幕录制|录屏/],
  },
  {
    query: /^(?:url shortener|short links?|短链(?:接)?|链接缩短(?:工具)?)$/i,
    evidence: [/url shortener|short links?|link shortening|短链接/],
  },
];

export function searchIndexedTools(
  index: IndexedTool[],
  rawQuery: string
): ToolSummary[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return index
      .slice()
      .sort((a, b) => b.collectedTs - a.collectedTs)
      .map((entry) => entry.tool);
  }

  const promptOnly = /^(?:prompts?|提示词)$/.test(query);
  const compactQuery = query.replace(/\s+/g, "");
  const promptCategory = PROMPT_CATEGORIES.find(({ id, label }) =>
    query === `${id} prompt` || query === `${id} prompts` || query === `prompt ${id}` ||
    compactQuery === `${label}提示词`,
  );
  if (promptOnly || promptCategory) {
    return index.filter(({ tool }) => tool.prompt && (!promptCategory || tool.prompt.category === promptCategory.id))
      .sort((a, b) => b.collectedTs - a.collectedTs)
      .map(({ tool }) => tool);
  }

  const expansion = capabilities.find(({ query: pattern }) => pattern.test(query));
  const tokens = query.split(/\s+/).filter(Boolean);
  const matched: Array<{ tool: ToolSummary; score: number; collectedTs: number }> = [];

  for (let i = 0; i < index.length; i++) {
    const entry = index[i];

    // Full-phrase exact boost first
    let totalScore = 0;
    if (
      entry.nameLower === query ||
      entry.domainLower === query ||
      entry.domainStem === query
    ) {
      totalScore = Number.MAX_SAFE_INTEGER;
    } else {
      let allMatched = true;
      for (let t = 0; t < tokens.length; t++) {
        const tokenScore = scoreSingleToken(entry, tokens[t]);
        if (tokenScore === 0) {
          allMatched = false;
          break;
        }
        totalScore += tokenScore;
      }
      if (!allMatched) totalScore = 0;
      if (expansion) {
        const text = entry.nameLower + " " + entry.bodyLower;
        for (const pattern of expansion.evidence) {
          if (pattern.test(text)) totalScore += 500;
        }
      }
      if (!totalScore) continue;
    }

    matched.push({
      tool: entry.tool,
      score: totalScore,
      collectedTs: entry.collectedTs,
    });
  }

  matched.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.collectedTs - a.collectedTs;
  });

  return matched.map((m) => m.tool);
}
