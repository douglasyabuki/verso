import type { RichText } from "@/lib/career/wording";
import type { HexColor } from "@/lib/output/colors";
import type {
  FontWeight,
  TemplateSettings,
} from "@/types-and-constants/output";

/** Literal text, optionally formatted, exactly as the renderer receives it. */
export type RendererRich = RichText;

export type RendererLink = {
  url: string;
  label: string;
  /** Bundled icon face and code point, when the section shows link icons. */
  glyph?: [string, number];
};

/** One detail value. Direction "auto" follows its first strong character. */
export type RendererText = {
  text: string;
  direction?: "auto" | "ltr";
  /** Natural-direction wording before the value, using the same style and color. */
  caption?: string;
  /** Keep the value together on one line, including the dash in a date range. */
  keepTogether?: true;
  /** Destination for a clickable value; a blank label shows the URL. */
  url?: string;
  /** Uppercase field color; present only when the field overrides its style color. */
  color?: HexColor;
  /** Explicit field weight after resolving section and entry overrides. */
  weight?: FontWeight;
};

export type RendererEntry = {
  title?: string;
  /** Uppercase field color for the title, present only when overridden. */
  titleColor?: HexColor;
  titleWeight?: FontWeight;
  subtitle?: string;
  /** Uppercase field color for the subtitle, present only when overridden. */
  subtitleColor?: HexColor;
  subtitleWeight?: FontWeight;
  /** A bold lead before the details, used by spoken languages. */
  lead?: string;
  /** Uppercase field color for the lead, present only when overridden. */
  leadColor?: HexColor;
  leadWeight?: FontWeight;
  details?: RendererText[];
  achievements?: RendererRich[];
  links?: RendererLink[];
  /** Small indented lines beneath the entry, such as attached certificates. */
  notes?: RendererText[][];
  /** Present for custom arrangements, in logical row and group order. */
  rows?: RendererEntryRow[];
};

export type RendererEntryGroup = {
  separator: "space" | "dot" | "bar" | "comma";
  fields: (RendererText & { style: "title" | "subtitle" | "secondary" })[];
};

export type RendererEntryRow =
  | {
      type: "inline";
      alignment: "start" | "center" | "end" | "paired";
      start: RendererEntryGroup;
      end?: RendererEntryGroup;
    }
  | { type: "details"; items: RendererRich[] }
  | { type: "evidence"; items: RendererText[][] }
  | { type: "links"; items: RendererLink[] };

export type RendererContact = {
  kind: "email" | "phone" | "place" | "link";
  text: string;
  url?: string;
  /** Icon face and code point; omitted uses the kind's default icon. */
  icon?: [string, number];
};

/** The renderer's whole input for one resume. Everything visible is resolved:
 * wording, casing, dates, numbers, directions, links, and Han forms. */
export type RendererResume = {
  /** Stored BCP 47 tag, written to /Lang unchanged. */
  language: string;
  form: "sc" | "tc" | "jp" | "kr" | null;
  direction: "ltr" | "rtl";
  numbering?: "arabic";
  settings: TemplateSettings;
  layout: {
    contactAlignment?: "left" | "center" | "right" | "space-between";
    /** Uppercase color for every contact and separator; omitted follows body text. */
    contactColor?: HexColor;
    contactItemGap?: number;
    contactSeparator: "dot" | "bar" | "space";
    /** Contacts per row in order; the last row takes any remainder. */
    contactRows: number[];
    contactRowGap: number;
  };
  name: string;
  revision: number | null;
  summary?: { heading: string; text: RendererRich };
  sections: {
    heading: string;
    /** Spoken languages use the compact entry gap. */
    compact?: boolean;
    /** Keep each entry, or the whole section, on one page when it fits; omitted
     * for Automatic, where pages break wherever the text reaches the margin. */
    keep?: "entries" | "section";
    /** Pack visible Links blocks in order. Omitted stacks each link. */
    linkArrangement?: "side-by-side";
    /** Points between side-by-side links on one line. Omitted for Auto, one
     * space, and whenever no Links block has two visible links. */
    linkGapPt?: number;
    entries: RendererEntry[];
  }[];
  contacts: RendererContact[];
  /** Headings are already cased with pinned Unicode data. */
  headingsCased: true;
  /** Page labels are numeric; `of` separates the page from the total. */
  labels: { page: string; of: string };
};

/** A kept block taller than one page, which the renderer let break. Names the
 * printed section heading and, for an entry, its 1-based position and printed
 * label (title, lead, or first row field) when it has one. */
export type KeepOverflow = {
  section: string;
  position?: number;
  entry?: string;
};
