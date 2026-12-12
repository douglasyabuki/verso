import type { CareerResume } from "@/types-and-constants/career";
import { defaultSettings } from "@/types-and-constants/output";

const { pageSize, fontFamily: _fontFamily, ...appearance } = defaultSettings;
void _fontFamily;

export const PHONE_WHATSAPP_LABEL = "Link phone to WhatsApp";
export const CREDENTIAL_CAPTIONS_LABEL = "Label credential dates";
export const NAME_ALIGNMENT_LABEL = "Name alignment";
export const CONTACT_ALIGNMENT_LABEL = "Contact alignment";
export const CONTACT_ITEM_GAP_LABEL = "Between contact items (pt)";

export const appLayoutDefaults = {
  ...appearance,
  contactRows: "auto",
  contactRowSizes: [],
  contactRowGap: 0,
  contactSeparator: "space",
  contactLocation: "separate",
  paper: pageSize,
  font: "inter",
  fontSize: 10,
} satisfies Omit<CareerResume["layout"], "defaults">;
