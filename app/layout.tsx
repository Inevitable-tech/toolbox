import type { Metadata, Viewport } from "next";
import { Instrument_Sans, JetBrains_Mono, Newsreader } from "next/font/google";
import { AppShell } from "@/components/app-shell";
import { ToolboxProvider } from "@/components/providers/toolbox-provider";
import { Toaster } from "sonner";
import "./globals.css";

const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-instrument-sans",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  style: ["normal", "italic"],
  variable: "--font-newsreader",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Toolbox · 个人工具库与产品更新追踪",
  description:
    "个人工具档案库：网址归档、本地离线检索、社区评价核对与产品更新记录。",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Toolbox",
  },
  icons: {
    icon: [
      { url: "/icons/toolbox-32-v2.png", type: "image/png", sizes: "32x32" },
      { url: "/icons/toolbox-favicon-v2.svg", type: "image/svg+xml", sizes: "any" },
    ],
    apple: { url: "/icons/toolbox-apple-v2.png", sizes: "180x180" },
  },
};

export const viewport: Viewport = {
  themeColor: "#f1f4f8",
  width: "device-width",
  initialScale: 1,
  // Without cover, every env(safe-area-inset-*) in the app resolves to 0px.
  viewportFit: "cover",
  // Android: the keyboard shrinks the layout viewport so dvh and bottom-pinned UI react to it.
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      className={`${instrumentSans.variable} ${newsreader.variable} ${jetbrainsMono.variable}`}
    >
      <body className="antialiased selection:bg-[#cfe0fc] selection:text-[#0f1726]">
        <ToolboxProvider>
          <AppShell>{children}</AppShell>
        </ToolboxProvider>
        {/* Floating import toasts: enters from the bottom edge, swipe down to dismiss */}
        <Toaster
          position="bottom-center"
          visibleToasts={1}
          gap={8}
          offset={{ bottom: "max(1.25rem, calc(env(safe-area-inset-bottom) + 0.5rem))" }}
          mobileOffset={{
            bottom: "max(1rem, calc(env(safe-area-inset-bottom) + 0.5rem))",
            left: "1rem",
            right: "1rem",
          }}
          containerAriaLabel="通知"
          style={{ "--width": "540px" } as React.CSSProperties}
        />
      </body>
    </html>
  );
}
