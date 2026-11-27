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

type SearchIssue = Thread & {author_association: string};
export async function organizationIssues(brand: string, domain: string, since: string) {
  if (!/^[a-z0-9-]+$/i.test(brand)) return [];
  const options = () => ({signal: AbortSignal.timeout(10000)});
  const org = await fetch("https://api.github.com/orgs/" + brand, options());
  if (org.status === 404) return [];
  if (!org.ok) throw Error("GitHub organization HTTP " + org.status);
  const {blog} = await org.json();
  if (!blog || !URL.canParse(blog) || new URL(blog).hostname.replace(/^www\./,"") !== domain.replace(/^www\./,"")) return [];
  const url = new URL("https://api.github.com/search/issues");
  url.search = new URLSearchParams({q: `org:${brand} is:issue created:>=${since.slice(0,10)}`, per_page:"100",sort:"created",order:"desc"}).toString();
  const response = await fetch(url, options());
  if (!response.ok) throw Error("GitHub issue search HTTP " + response.status);
  const {items}: {items: SearchIssue[]} = await response.json();
  const authors = new Set<string>();
  // Prefer completed tests over proposals before spending the per-author review budget.
  const observed = (issue: SearchIssue) => Number(/\b(?:reproduced|we tested|i tested|i tried|we observed)\b/i.test(issue.body || ""));
  return items.sort((a,b) => observed(b) - observed(a)).filter(issue => {
    const login = issue.user.login.toLowerCase();
    if (!issue.body || issue.created_at < since || issue.user.type !== "User" ||
      !["NONE","CONTRIBUTOR","FIRST_TIME_CONTRIBUTOR","FIRST_TIMER"].includes(issue.author_association) ||
      /(?:robot|\[bot\])$/.test(login) || login.startsWith(brand + "-") || authors.has(login) ||
      !issue.body.toLowerCase().includes(brand) || /^\[(suggestion|enhancement)\]/i.test(issue.title)) return false;
    authors.add(login);
    return true;
  }).slice(0,8).map(i => ({url:i.html_url, author:i.user.login, publishedDate:i.created_at, title:i.title,text:i.body!}));
}

export async function originalDevPost(page: {url:string; author?:string; text?:string; publishedDate?:string; summary?:string}, brand:string) {
  const u = new URL(page.url);
  if (u.hostname !== "dev.to") return page;
  if (!/^\/[\w-]+\/[\w-]+\/?$/.test(u.pathname)) return null;
  const response = await fetch("https://dev.to/api/articles"+u.pathname,{signal:AbortSignal.timeout(8000)});
  if (!response.ok) return null;
  const post = await response.json();
  if (post.url !== u.origin+u.pathname || !post.user?.username || !post.body_markdown || !post.published_at ||
      [post.user.username,post.organization?.username].some(x=>x?.toLowerCase()===brand)) return null;
  return {...page,author:post.user.username,text:post.body_markdown,publishedDate:post.published_at};
}

// GitHub's author_association describes repository permissions, not employment.
// Deepgram identifies Corey Weathers as staff at https://deepgram.com/speak.
export function affiliatedReporter(domain: string, author: string) {
  return domain.replace(/^www\./,"") === "deepgram.com" && author.toLowerCase() === "dg-coreylweathers";
}
