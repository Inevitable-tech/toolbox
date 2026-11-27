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
    const bodyParts = [
      tool.tagline || "",
      tool.summary || "",
      ...(tool.features || []),
      ...(tool.useCases || []),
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
      totalScore = 1500;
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
      if (!allMatched) continue;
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
