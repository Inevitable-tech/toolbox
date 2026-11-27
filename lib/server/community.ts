export function repository(url: string | undefined) {
  return url?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/?$/i)?.[1];
}

type Thread = {
  html_url: string; title: string; body: string | null; created_at: string;
  user: {login: string; type: string}; pull_request?: unknown;
  category?: {is_announcement?: boolean};
};

export async function githubThreads(repo: string, kind: "issues" | "discussions", since: string) {
  const url = new URL(`https://api.github.com/repos/${repo}/${kind}`);
  url.search = new URLSearchParams({ per_page: "30", ...(kind === "issues" ? {state: "all", sort: "created", direction: "desc", since} : {}) }).toString();
  const response = await fetch(url, {signal: AbortSignal.timeout(12000)});
  if (kind === "discussions" && (response.status === 404 || response.status === 410)) return [];
  if (!response.ok) throw Error("GitHub " + kind + " HTTP " + response.status);
  const threads: Thread[] = await response.json();
  return threads.filter(t => t.body?.trim() && !t.pull_request && !t.category?.is_announcement &&
    t.user?.type === "User" && t.created_at >= since).slice(0, 6).map(t => ({
    url: t.html_url, author: t.user.login, publishedDate: t.created_at,
    text: t.title + "\n\n" + t.body, title: t.title,
  }));
}
