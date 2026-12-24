import "./globals.css";
import "pdfjs-dist/web/pdf_viewer.css";

import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { Toaster } from "@/components/ui/toast";

const geistSans = Geist({
  variable: "--font-geist-sans",
  // Subsets choose preloaded files only; latin-ext faces still load on demand.
  subsets: ["latin"],
  display: "swap",
});

// Mono appears only in a few welcome/code labels, so it loads on demand.
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  preload: false,
  display: "swap",
});

export const metadata: Metadata = {
  title: "Verso · Resume workspace",
  description:
    "Keep one career record and tailor every resume from it, with PDFs generated in your browser.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // Keeps route changes instant where the stylesheet smooths in-page links.
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(() => {
              const root = document.documentElement;
              let preference = "system";
              try {
                const saved = localStorage.getItem("verso-theme");
                if (saved === "light" || saved === "dark") preference = saved;
              } catch {}
              root.dataset.themePreference = preference;
              root.classList.toggle("dark", preference === "dark" ||
                (preference === "system" && matchMedia("(prefers-color-scheme: dark)").matches));
            })();`,
          }}
        />
      </head>
      <body className="flex min-h-full flex-col">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
