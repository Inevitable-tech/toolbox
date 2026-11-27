// Only repository landing pages should acquire a repo identity and social image.
export function githubRepo(url: string) {
  const match = /^https:\/\/(?:www\.)?github\.com\/([a-z0-9-]+)\/([\w.-]+)\/?$/i.exec(url);
  if (!match || /^(?:orgs|users|topics|collections|settings|marketplace|features|enterprise|sponsors|explore|search|login|apps|site|about|security|resources|solutions|customer-stories|readme|contact)$/i.test(match[1])) return null;
  return match[1] + "/" + match[2].replace(/\.git$/i, "");
}

export function githubCover(repo: string) {
  return "https://opengraph.githubassets.com/1/" + repo;
}
