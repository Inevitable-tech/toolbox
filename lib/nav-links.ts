export type NavLink = {
  name: string;
  url: string;
  host: string;
};

// Fixed external destinations shown on /nav. Order is display order.
export const NAV_LINKS: readonly NavLink[] = [
  { name: "AI Hot News", url: "https://aihot.news/", host: "aihot.news" },
  { name: "Poche", url: "http://poche.app/", host: "poche.app" },
  { name: "BidClub", url: "https://bidclub.ai/", host: "bidclub.ai" },
];
