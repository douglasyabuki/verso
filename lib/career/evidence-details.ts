import { sameDestination, uniqueLinks } from "@/lib/career/link-icons";
import type {
  CareerEntry,
  CareerResume,
  EvidenceDetailKey,
} from "@/types-and-constants/career";
import { EVIDENCE_DETAIL_KEYS } from "@/types-and-constants/career";

type Selection = CareerResume["selection"][number];

/** Store one attachment's omissions and remove empty records when defaults are restored.
 * @param selection Configured Languages section, including hidden entries.
 * @param attachmentId Identity of the attachment being edited.
 * @param key Detail controlled by the checkbox.
 * @param included Whether the detail should print.
 * @returns {Selection} Updated section with a sparse map of omitted details.
 * @example setEvidenceDetail(selection, attachment.id, "organization", false)
 */
export function setEvidenceDetail(
  selection: Selection,
  attachmentId: string,
  key: EvidenceDetailKey,
  included: boolean,
): Selection {
  const { hiddenEvidenceDetails, ...rest } = selection;
  const omissions = { ...hiddenEvidenceDetails?.[attachmentId] };
  if (included) delete omissions[key];
  else omissions[key] = true;
  const next = { ...hiddenEvidenceDetails, [attachmentId]: omissions };
  if (!Object.keys(omissions).length) delete next[attachmentId];
  return Object.keys(next).length
    ? { ...rest, hiddenEvidenceDetails: next }
    : rest;
}

/** Resolve the fields and links used by one included language attachment in print order.
 * @param record The attachment's shared certification.
 * @param hidden Optional omitted details for this attachment in the resume.
 * @returns {{name: CareerEntry["fields"][number] | undefined, fields: CareerEntry["fields"], links: CareerEntry["links"]}} Name, visible details including a distinct Website, and deduplicated verification links.
 * @example resolveEvidenceDetails(certification, { organization: true })
 */
export function resolveEvidenceDetails(
  record: CareerEntry,
  hidden: NonNullable<Selection["hiddenEvidenceDetails"]>[string] | undefined,
) {
  const name = record.fields.find(({ key }) => key === "title");
  const fields = EVIDENCE_DETAIL_KEYS.flatMap((key) => {
    if (key === "links" || hidden?.[key]) return [];
    const field = record.fields.find((item) => item.key === key);
    return field ? [field] : [];
  });
  const links = hidden?.links
    ? []
    : uniqueLinks(record.links.filter((link) => !link.archived && link.url));
  const website = hidden?.links
    ? undefined
    : record.fields.find(({ key }) => key === "url");
  if (
    website?.fact &&
    !links.some(({ url }) => sameDestination(url, website.fact))
  )
    fields.push(website);
  return { name, fields, links };
}
