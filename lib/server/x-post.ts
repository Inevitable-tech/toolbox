type Post = {
  id: string;
  text?: string;
  author?: { userName?: string };
  extendedEntities?: { media?: { media_url_https?: string }[] };
};

export async function readXPost(id: string) {
  const key = process.env.TWITTERAPI_IO_KEY;
  if (!key) throw Error("TWITTERAPI_IO_KEY missing");
  const url = new URL("https://api.twitterapi.io/twitter/tweets");
  url.searchParams.set("tweet_ids", id);
  const response = await fetch(url, {
    headers: { "X-API-Key": key },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!response.ok) throw Error("TwitterAPI.io HTTP " + response.status);
  const data: { tweets?: Post[]; status?: string } = await response.json();
  if (data.status === "error") throw Error("TwitterAPI.io could not read the post");
  const post = data.tweets?.find(tweet => tweet.id === id);
  const text = post?.text?.trim();
  if (!text) throw Error("Public X post text unavailable");
  const author = post?.author?.userName;
  const image = URL.parse(post?.extendedEntities?.media?.[0]?.media_url_https ?? "");
  return {
    name: author && /^[\w]{1,15}$/.test(author) ? `@${author} · X` : "X",
    detail: {
      promptText: text,
      tagline: text.replace(/\s+/g, " ").slice(0, 180),
      xUrl: `https://x.com/i/status/${id}`,
      bannerUrl: image?.origin === "https://pbs.twimg.com" && image.pathname.startsWith("/media/") ? image.href : null,
    },
  };
}
