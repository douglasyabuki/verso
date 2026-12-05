import Image from "next/image";

import { Folder } from "@/components/ui/folder";

/** Headers of PDFs that the integration proof rendered and checked
 * (`tools/compiler-proof/multiscript/welcome-examples.py`, sources in `public/welcome/SOURCES.json`). */
const examples = [
  { tag: "en-US", label: "English" },
  { tag: "ar-SA", label: "Arabic, right to left" },
  { tag: "ja-JP", label: "Japanese" },
  { tag: "zh-Hant-TW", label: "Traditional Chinese" },
  { tag: "ko-KR", label: "Korean" },
  { tag: "ru-RU", label: "Russian" },
] as const;

/* Papers are passed as `content` objects, not bare elements: elements crossing
 * from this server component may arrive as lazy nodes, which the Folder would
 * draw as its placeholder card. Each tag floats above its paper while that
 * paper rests outside the folder (`data-outside` on the Folder item) and on
 * every paper while the folder is open (`data-open` on the Folder root); a
 * zoomed paper (`data-zoomed`) highlights its tag. */
const languagePapers = examples.map(({ tag, label }) => ({
  title: tag.toUpperCase(),
  content: (
    <div className="relative h-full">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-full left-1/2 mb-[calc(6px*var(--folder-scale))] -translate-x-1/2 font-mono text-[calc(13px*var(--folder-scale))] leading-none font-medium tracking-[0.08em] whitespace-nowrap text-muted-foreground opacity-0 transition-[opacity,color] duration-200 group-data-open/folder:opacity-100 in-data-outside:opacity-100 in-data-zoomed:text-primary"
      >
        {tag.toUpperCase()}
      </span>
      <Image
        src={`/welcome/resume-${tag}.png`}
        lang={tag}
        dir={tag === "ar-SA" ? "rtl" : "ltr"}
        alt={`The top of a fictional resume PDF in ${label}.`}
        width={640}
        height={397}
        sizes="200px"
        loading="eager"
        draggable={false}
        className="pointer-events-none h-auto w-full [-webkit-user-drag:none]"
      />
    </div>
  ),
}));

/** Folder of example PDFs in several content languages; each paper shows the
 * top of a verified PDF. Hidden when scripting is unavailable.
 * @returns The language folder.
 * @example <LanguageFolder />
 */
export function LanguageFolder() {
  return (
    <div className="welcome-language-folder mx-auto min-w-0 pt-14">
      <Folder
        className="[--folder-paper-radius:0px] **:data-[slot=folder-item]:overflow-visible"
        items={languagePapers}
        triggerLabel="PDF languages"
        mode="flap"
        variant="matte"
        color="var(--primary)"
        paperColor="var(--paper)"
        tabPosition="left"
        layout="row"
        size={1.2}
        openOn="click"
        draggable
        zoomOnClick={true}
        peek={true}
        intro={false}
        tilt={0.4}
        bounce={0.5}
        speed={1.5}
        closeOnOutsideClick={false}
      />
    </div>
  );
}
