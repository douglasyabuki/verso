import { Combobox } from "@base-ui/react/combobox";
import { ChevronDown, Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { languageTagError } from "@/lib/career/language-tag";
import cldrTags from "@/types-and-constants/cldr-content-locales.json";

const featuredTags = [
  "en-US",
  "pt-BR",
  "es-ES",
  "fr-FR",
  "ru-RU",
  "ar-SA",
  "zh-Hans-CN",
  "zh-Hant-TW",
  "ja-JP",
  "ko-KR",
];

const customOption = { tag: "", name: "Custom language tag…" };
type LanguageOption = typeof customOption;

function createCatalog(): LanguageOption[] {
  const names = new Intl.DisplayNames("en", {
    type: "language",
    languageDisplay: "standard",
    fallback: "none",
  });
  const collator = new Intl.Collator("en");
  const seen = new Set<string>();
  const options = [];
  for (const tag of [...featuredTags, ...cldrTags]) {
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let name: string = tag;
    try {
      name = names.of(tag) ?? tag;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
    options.push({ tag, name });
  }
  return [
    ...options.slice(0, featuredTags.length),
    ...options
      .slice(featuredTags.length)
      .sort(
        (left, right) =>
          collator.compare(left.name, right.name) ||
          collator.compare(left.tag, right.tag),
      ),
  ];
}

const catalog = createCatalog();

function matchesLanguage(option: LanguageOption, search: string) {
  const query = search.trim().toLowerCase();
  return (
    option === customOption ||
    option.name.toLowerCase().includes(query) ||
    option.tag.toLowerCase().includes(query)
  );
}

function focusInput(input: HTMLInputElement | null) {
  input?.focus();
}

export function ContentLanguagePicker({
  existingTags,
  onAdd,
}: {
  existingTags: string[];
  onAdd: (tag: string) => void;
}) {
  const inputId = useId();
  const descriptionId = `${inputId}-description`;
  const [selection, setSelection] = useState<LanguageOption | null>(null);
  const [search, setSearch] = useState("");
  const [customTag, setCustomTag] = useState("");
  const [error, setError] = useState("");
  const custom = selection === customOption;
  const tag = custom ? customTag : (selection?.tag ?? "");
  const options = useMemo(() => {
    const existing = new Set(existingTags.map((tag) => tag.toLowerCase()));
    return [
      ...catalog.filter(({ tag }) => !existing.has(tag.toLowerCase())),
      customOption,
    ];
  }, [existingTags]);

  function reset() {
    setSelection(null);
    setSearch("");
    setCustomTag("");
    setError("");
  }

  function add() {
    const message = languageTagError(tag, existingTags);
    if (message) return setError(message);
    onAdd(tag);
    reset();
  }

  const addButton = (
    <InputGroupAddon align="inline-end">
      <InputGroupButton disabled={!tag.trim()} onClick={add}>
        <Plus aria-hidden="true" />
        Add language
      </InputGroupButton>
    </InputGroupAddon>
  );

  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={inputId}>
        {custom ? "Custom language tag" : "Add content language"}
      </FieldLabel>
      {custom ? (
        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="max-w-sm">
            <InputGroupInput
              ref={focusInput}
              id={inputId}
              value={customTag}
              placeholder="x-internal"
              aria-invalid={Boolean(error)}
              aria-describedby={descriptionId}
              onChange={(event) => {
                setCustomTag(event.target.value);
                setError("");
              }}
            />
            {addButton}
          </InputGroup>
          <Button variant="ghost" onClick={reset}>
            Back to language search
          </Button>
        </div>
      ) : (
        <Combobox.Root
          items={options}
          filter={matchesLanguage}
          value={selection}
          inputValue={search}
          itemToStringLabel={(item) => item.tag}
          onValueChange={(item) => {
            setSelection(item);
            setError("");
          }}
          onInputValueChange={(value, { reason }) => {
            setSearch(value);
            if (reason === "input-change") setSelection(null);
          }}
        >
          <InputGroup className="max-w-sm">
            <Combobox.Input
              render={<InputGroupInput />}
              id={inputId}
              placeholder="Search by name or tag"
              aria-invalid={Boolean(error)}
              aria-describedby={descriptionId}
            />
            <InputGroupAddon align="inline-end">
              <Combobox.Trigger
                render={<InputGroupButton size="icon-xs" />}
                aria-label="Show language options"
              >
                <ChevronDown aria-hidden="true" />
              </Combobox.Trigger>
            </InputGroupAddon>
            {addButton}
          </InputGroup>
          <Combobox.Portal>
            <Combobox.Positioner sideOffset={4} align="start" className="z-50">
              <Combobox.Popup className="w-[var(--anchor-width)] rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
                <Combobox.List className="max-h-[min(18rem,var(--available-height))] overflow-y-auto">
                  {(item: LanguageOption) => (
                    <Combobox.Item
                      key={item.tag}
                      value={item}
                      className="flex cursor-default items-baseline justify-between gap-2 rounded-md px-2 py-1.5 text-sm outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                    >
                      <span>{item.name}</span>
                      {item.tag && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {item.tag}
                        </span>
                      )}
                    </Combobox.Item>
                  )}
                </Combobox.List>
              </Combobox.Popup>
            </Combobox.Positioner>
          </Combobox.Portal>
        </Combobox.Root>
      )}
      <FieldDescription id={descriptionId}>
        {custom &&
          "Use a BCP 47 tag up to 100 characters. Spelling is kept as entered. "}
        Activate a language to create resumes in it. Any tag can produce PDFs
        once visible content has the required headings and uses supported
        characters.
      </FieldDescription>
      {error && <FieldError>{error}</FieldError>}
    </Field>
  );
}
