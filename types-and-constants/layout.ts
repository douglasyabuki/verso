import type { CareerResume } from "@/types-and-constants/career";
import { defaultSettings } from "@/types-and-constants/output";

const { pageSize, fontFamily: _fontFamily, ...appearance } = defaultSettings;
void _fontFamily;

export const PHONE_WHATSAPP_LABEL = "Link phone to WhatsApp";
export const CREDENTIAL_CAPTIONS_LABEL = "Label credential dates";
export const DATE_FORMAT_LABEL = "Date format";
export const SHOW_DATE_DAY_LABEL = "Show day when available";
export const NAME_ALIGNMENT_LABEL = "Name alignment";
export const CONTACT_ALIGNMENT_LABEL = "Contact alignment";
export const CONTACT_COLOR_LABEL = "Contact color";
export const CONTACT_ITEM_GAP_LABEL = "Between contact items (pt)";
export const LINK_GAP_LABEL = "Between links (pt)";
/** Side-by-side link gap. The minimum is the lowest gap whose labels stay
 * distinct and whose hit areas stay separate in every font at 10 and 12 pt
 * (see docs/reference/compilation-proof.md). Auto, stored as absence, uses one space. */
export const LINK_GAP = {
  min: 1.5,
  max: 24,
  increment: 0.5,
  starting: 6,
} as const;
export const PAGE_BREAKS_LABEL = "Page breaks";
/** Page-break choices for a section in Layout › Entries; Automatic is stored as absence. */
export const PAGE_BREAK_LABELS = {
  automatic: "Automatic",
  entries: "Keep each entry together",
  section: "Keep section together",
} as const;

export const DATE_FORMATS = ["year-first", "day-first", "month-first"] as const;
export const dateAppearanceDefaults = {
  dateFormat: "year-first",
  showDateDay: "on",
} as const;

export const appLayoutDefaults = {
  ...appearance,
  ...dateAppearanceDefaults,
  contactRows: "auto",
  contactRowSizes: [],
  contactRowGap: 0,
  contactSeparator: "space",
  contactLocation: "separate",
  paper: pageSize,
  font: "inter",
  fontSize: 10,
} satisfies Omit<CareerResume["layout"], "defaults">;
