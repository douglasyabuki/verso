/** Read positional components from a committed date or an incomplete draft.
 * @param value Shared date fact.
 * @returns {[string, string?, string?]} Year, optional month, and optional day. Missing components before a separator are empty strings.
 * @example careerDateParts("2024--09") // ["2024", "", "09"]
 */
export function careerDateParts(value: string): [string, string?, string?] {
  const [year, month, ...day] = value.split("-");
  return [year, month, day.length ? day.join("-") : undefined];
}

/** Join visible date endpoints in chronological order.
 * @param start Formatted start date or an empty value.
 * @param end Formatted end date, current-role label, or an empty value.
 * @returns A range, a lone endpoint, or an empty string.
 * @example joinDateRange("08/2025", "Present") // "08/2025 – Present"
 */
export function joinDateRange(start = "", end = ""): string {
  return [start, end].filter(Boolean).join(" – ");
}

/** Find the first invalid date component, checking its dependencies first.
 * @param value Shared date fact, including incomplete values retained in drafts.
 * @returns {{ part: "year" | "month" | "day"; message: string } | undefined} The control and error to show, or undefined for blank or valid dates.
 * @example careerDateIssue("2024--09")?.part // "month"
 */
export function careerDateIssue(
  value: string,
): { part: "year" | "month" | "day"; message: string } | undefined {
  if (!value) return;
  const [year, month, day] = careerDateParts(value);
  const yearNumber = Number(year);
  if (!/^\d{4}$/.test(year) || yearNumber < 1)
    return {
      part: "year",
      message: "Enter a four-digit year from 0001 to 9999.",
    };
  const monthNumber = Number(month);
  if (day && !month)
    return {
      part: "month",
      message: "Choose a month for this day, or remove the day",
    };
  if (
    month !== undefined &&
    (!/^\d{2}$/.test(month) || monthNumber < 1 || monthNumber > 12)
  )
    return { part: "month", message: "Choose a valid month." };
  if (day === undefined) return;
  // UTC treats years 0–99 as 1900–1999. A 400-year offset preserves leap years.
  const calendarYear = yearNumber < 100 ? yearNumber + 400 : yearNumber;
  const lastDay = new Date(Date.UTC(calendarYear, monthNumber, 0)).getUTCDate();
  const dayNumber = Number(day);
  if (!/^\d{2}$/.test(day) || dayNumber < 1 || dayNumber > lastDay)
    return {
      part: "day",
      message: "Enter a valid day for this month and year.",
    };
}
