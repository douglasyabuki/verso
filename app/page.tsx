import type { Metadata } from "next";

import { Welcome } from "@/components/welcome/welcome";

export const metadata: Metadata = {
  title: "Verso · Resume workspace",
  description:
    "Keep one career record, tailor every resume from it, and save a version of each one you send. PDFs are generated in your browser.",
};

/** Product presentation page. Visitors with a session cookie are redirected to `/app` by `proxy.ts`. */
export default function Home() {
  return <Welcome />;
}
