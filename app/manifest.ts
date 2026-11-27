import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Toolbox · 个人工具库与产品更新追踪",
    short_name: "Toolbox",
    description:
      "收藏工具、离线秒搜、查看社区真实评价与每日产品更新动态的个人工作台。",
    share_target: {
      action: "/receive", method: "POST", enctype: "application/x-www-form-urlencoded",
      params: { title: "title", text: "text", url: "url" },
    },
    start_url: "/",
    display: "standalone",
    background_color: "#f1f4f8",
    theme_color: "#f1f4f8",
    lang: "zh-CN",
    orientation: "portrait-primary",
    icons: [
      {
        src: "/icons/toolbox-192-v2.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/toolbox-512-v2.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/toolbox-maskable-v2.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
