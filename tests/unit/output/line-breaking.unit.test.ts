import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { lineBreakOffsets } from "@/tools/compiler-proof/renderer/linebreak.mjs";

/** The Unicode 17.0.0 LineBreakTest.txt cases, as text and expected offsets. */
function conformanceCases() {
  const fixture = gunzipSync(
    readFileSync("tests/fixtures/unicode/line-break-test-17.0.0.txt.gz"),
  ).toString("utf8");
  return fixture
    .split("\n")
    .filter((line) => /^[×÷]/.test(line))
    .map((line) => {
      const tokens = line.split(/\s+/);
      let text = "";
      const offsets: number[] = [];
      for (let index = 1; index < tokens.length; index += 2) {
        text += String.fromCodePoint(parseInt(tokens[index], 16));
        if (tokens[index + 1] === "÷") offsets.push(text.length);
      }
      return { line, text, offsets };
    });
}

describe("UAX #14 line breaking", () => {
  it("matches every Unicode 17 conformance case", () => {
    const cases = conformanceCases();
    expect(cases).toHaveLength(19338);
    const failures = cases
      .filter(({ text, offsets }) => {
        const actual = lineBreakOffsets(text);
        return actual.join() !== offsets.join();
      })
      .map(({ line }) => line);
    expect(failures).toEqual([]);
  });

  it("reports UTF-16 offsets that end at the text length", () => {
    expect(lineBreakOffsets("")).toEqual([]);
    expect(lineBreakOffsets("ab  ")).toEqual([4]);
    expect(lineBreakOffsets("a\r\nb")).toEqual([3, 4]);
    expect(lineBreakOffsets("😀😀")).toEqual([2, 4]);
    expect(lineBreakOffsets("e\u0301 x")).toEqual([3, 4]);
    expect(lineBreakOffsets("a\u00a0b c")).toEqual([4, 5]);
    expect(lineBreakOffsets("한국어 이력서")).toEqual([1, 2, 4, 5, 6, 7]);
  });
});
