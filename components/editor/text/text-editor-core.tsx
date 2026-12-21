"use client";

import { getMarkRange } from "@tiptap/core";
import { isHistoryTransaction } from "@tiptap/pm/history";
import { EditorState, type Selection, TextSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { Bold, Italic, Link, RemoveFormatting, Unlink } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  createTextEditorExtensions,
  textAction,
  textBoundary,
} from "@/components/editor/text/text-editor-extensions";
import {
  editorContentToSpans,
  plainTextSlice,
  spansToEditorContent,
} from "@/components/editor/text/text-editor-model";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { InfoHint } from "@/components/ui/info-hint";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Toggle } from "@/components/ui/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { RichSpan } from "@/lib/career/wording";
import { urlError } from "@/lib/url-validation";
import { equivalentSpans } from "@/lib/wording/spans";
import type { EditGroup } from "@/types-and-constants/workspace";

const styles = [
  { mark: "bold", label: "Bold", key: "B", Icon: Bold },
  { mark: "italic", label: "Italic", key: "I", Icon: Italic },
] as const;

type TextStyle = (typeof styles)[number]["mark"];
type TextTool = TextStyle | "link" | "unlink" | "clear";
type Pressed = boolean | "mixed";

const toolbarLabel = "sr-only @min-[32rem]/text-editor:not-sr-only";

type LinkEdit = {
  selection: Selection;
  from: number;
  to: number;
  href: string;
  linked: boolean;
};

export function TextEditorCore({
  id,
  fieldKey,
  label,
  spans,
  error,
  multiline,
  onChange,
  disabled = false,
  resetKey = 0,
  onBoundary,
  maxLength = 2_000_000,
  extendedFormatting = false,
}: {
  id: string;
  fieldKey: string;
  label: string;
  spans: RichSpan[];
  error?: string;
  multiline: boolean;
  onChange: (spans: RichSpan[], group?: EditGroup) => void;
  disabled?: boolean;
  resetKey?: string | number;
  onBoundary?: () => void;
  maxLength?: number;
  extendedFormatting?: boolean;
}) {
  const [rejections, setRejections] = useState(0);
  const [tool, setTool] = useState<TextTool>(
    extendedFormatting ? "bold" : "italic",
  );
  const [linkEdit, setLinkEdit] = useState<LinkEdit | null>(null);
  const [linkValue, setLinkValue] = useState("");
  const [linkError, setLinkError] = useState<string>();
  const urlInput = useRef<HTMLInputElement>(null);
  const returnFocus = useRef(false);
  const epoch = useRef(resetKey);
  const acceptedSpans = useRef(spans);
  const extensions = useMemo(
    () =>
      createTextEditorExtensions(
        () => setRejections((count) => count + 1),
        maxLength,
        extendedFormatting,
      ),
    [maxLength, extendedFormatting],
  );

  const editor = useEditor({
    extensions,
    content: spansToEditorContent(spans),
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    enableInputRules: false,
    enablePasteRules: false,
    injectCSS: false,
    editorProps: {
      // ProseMirror ignores CSS scroll padding; keep the caret above sticky form actions.
      scrollThreshold: { top: 0, right: 0, bottom: 112, left: 0 },
      scrollMargin: { top: 5, right: 5, bottom: 112, left: 5 },
      attributes: {
        id,
        "data-issue-field": fieldKey,
        role: "textbox",
        "aria-label": label,
        "aria-multiline": "true",
        "aria-invalid": String(!!error),
        "aria-describedby": error ? `${id}-error` : "",
        spellcheck: "true",
        class: `w-full whitespace-pre-wrap break-words rounded-b-md px-3 py-2 text-sm outline-none ${multiline ? "min-h-24" : "min-h-16"} [&_strong]:font-bold [&_em]:italic [&_a]:text-primary [&_a]:underline`,
      },
      handleKeyDown: (_view, event) => {
        if (!_view.editable) return false;
        if (event.isComposing || event.keyCode === 229) return false;
        if ((event.metaKey || event.ctrlKey) && !event.altKey) {
          const key = event.key.toLowerCase();
          if (key === "z" || (key === "y" && !event.shiftKey)) {
            event.preventDefault();
            if (key === "y" || event.shiftKey) editor?.commands.redo();
            else editor?.commands.undo();
            // Consume empty history commands too: native contenteditable history
            // must not resurrect content from before a workspace replacement.
            return true;
          }
          if (event.shiftKey) return false;
          if (key === "k") {
            event.preventDefault();
            openLink();
            return true;
          }
          if (key === "i" || (key === "b" && extendedFormatting)) {
            event.preventDefault();
            toggleStyle(key === "b" ? "bold" : "italic");
            return true;
          }
        }
        return false;
      },
      handlePaste: (view, event) => {
        if (!view.editable) return true;
        const text = event.clipboardData?.getData("text/plain");
        if (!text) return true;
        const { state } = view;
        const marks = state.storedMarks ?? state.selection.$from.marks();
        view.dispatch(
          state.tr
            .replaceSelection(plainTextSlice(text, state.schema, marks))
            .setMeta("uiEvent", "paste")
            .scrollIntoView(),
        );
        return true;
      },
      handleDOMEvents: {
        beforeinput: (_view, event) => {
          if (!_view.editable) {
            event.preventDefault();
            return true;
          }
          if (
            !event.isComposing &&
            (event.inputType === "insertParagraph" ||
              event.inputType === "insertLineBreak")
          ) {
            event.preventDefault();
            editor?.commands.setHardBreak();
            return true;
          }
          if (
            event.inputType !== "historyUndo" &&
            event.inputType !== "historyRedo"
          )
            return false;
          event.preventDefault();
          if (event.inputType === "historyUndo") editor?.commands.undo();
          else editor?.commands.redo();
          return true;
        },
      },
      handleClick: (_view, _pos, event) => {
        if ((event.target as HTMLElement).closest("a")) event.preventDefault();
        return false;
      },
    },
    onUpdate: ({ editor, transaction }) => {
      const next = editorContentToSpans(editor.state.doc);
      if (equivalentSpans(acceptedSpans.current, next)) return;
      acceptedSpans.current = next;
      const isolated =
        transaction.getMeta(textAction) ||
        transaction.getMeta("uiEvent") ||
        isHistoryTransaction(transaction);
      const composition = transaction.getMeta("composition");
      if (transaction.getMeta(textBoundary)) onBoundary?.();
      onChange(next, {
        key:
          composition !== undefined
            ? `${fieldKey}:composition:${composition}`
            : fieldKey,
        kind: isolated
          ? "isolated"
          : composition !== undefined
            ? "composition"
            : "typing",
      });
      setRejections(0);
    },
  });

  const selection = useEditorState({
    editor,
    selector: ({
      editor,
    }): {
      linked: boolean;
      canLink: boolean;
      canClear: boolean;
      bold: Pressed;
      italic: Pressed;
    } => {
      if (!editor)
        return {
          linked: false,
          canLink: false,
          canClear: false,
          bold: false,
          italic: false,
        };
      const { from, to, empty, $from } = editor.state.selection;
      const marks = editor.state.storedMarks ?? $from.marks();
      let bold: Pressed =
        empty && marks.some((mark) => mark.type.name === "bold");
      let italic: Pressed =
        empty && marks.some((mark) => mark.type.name === "italic");
      let linked = empty && !!getMarkRange($from, editor.schema.marks.link);
      let first = true;
      if (!empty)
        editor.state.doc.nodesBetween(from, to, (node) => {
          if (!node.isInline) return;
          const isBold = node.marks.some((mark) => mark.type.name === "bold");
          const isItalic = node.marks.some(
            (mark) => mark.type.name === "italic",
          );
          bold = first || bold === isBold ? isBold : "mixed";
          italic = first || italic === isItalic ? isItalic : "mixed";
          if (node.marks.some((mark) => mark.type.name === "link"))
            linked = true;
          first = false;
        });
      return {
        linked,
        canLink: !empty || linked,
        canClear: !empty && (bold !== false || italic !== false),
        bold,
        italic,
      };
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled, false);
    editor.view.dom.setAttribute("aria-disabled", String(disabled));
  }, [editor, disabled]);

  useEffect(() => {
    if (!editor) return;
    const reset = epoch.current !== resetKey;
    epoch.current = resetKey;
    acceptedSpans.current = spans;
    if (
      !reset &&
      equivalentSpans(editorContentToSpans(editor.state.doc), spans)
    )
      return;
    const { anchor, head } = editor.state.selection;
    const doc = editor.schema.nodeFromJSON(spansToEditorContent(spans));
    const bound = (position: number) =>
      Math.max(1, Math.min(doc.content.size - 1, position));
    editor.view.updateState(
      EditorState.create({
        schema: editor.schema,
        doc,
        selection: TextSelection.create(doc, bound(anchor), bound(head)),
        plugins: editor.state.plugins,
      }),
    );
    editor.emit("transaction", {
      editor,
      transaction: editor.state.tr,
      appendedTransactions: [],
    });
    queueMicrotask(() => {
      returnFocus.current = false;
      setLinkEdit(null);
      setRejections(0);
    });
  }, [editor, spans, resetKey]);

  const enabled = !!editor?.isEditable && !disabled;
  const availableTools: Record<TextTool, boolean> = {
    bold: enabled && extendedFormatting,
    italic: enabled,
    link: enabled && !!selection?.canLink,
    unlink: enabled && !!selection?.linked,
    clear: enabled && extendedFormatting && !!selection?.canClear,
  };
  const tabStop = availableTools[tool]
    ? tool
    : extendedFormatting
      ? "bold"
      : "italic";
  const linkLabel = selection?.linked ? "Edit link" : "Add link";
  const labelClassName = extendedFormatting ? toolbarLabel : undefined;

  const toolProps = (name: TextTool) => ({
    "data-text-tool": name,
    tabIndex: tabStop === name && availableTools[name] ? 0 : -1,
    onFocus: () => setTool(name),
  });

  const currentLink = (): LinkEdit | null => {
    if (!editor) return null;
    const selection = editor.state.selection;
    const range = selection.empty
      ? getMarkRange(selection.$from, editor.schema.marks.link)
      : undefined;
    const from = range?.from ?? selection.from;
    const to = range?.to ?? selection.to;
    if (from === to) return null;
    let href = "";
    let linked = false;
    editor.state.doc.nodesBetween(from, to, (node) => {
      const mark = node.marks.find((mark) => mark.type.name === "link");
      if (mark) {
        if (!linked) href = mark.attrs.href;
        linked = true;
      }
    });
    return { selection, from, to, href, linked };
  };

  const openLink = () => {
    if (!enabled) return;
    const current = currentLink();
    if (!current) return;
    setLinkEdit(current);
    setLinkValue(current.href);
    setLinkError(undefined);
    returnFocus.current = true;
  };

  const toggleStyle = (style: TextStyle) => {
    if (!editor || !enabled) return;
    const previous = editor.state;
    const tr = editor.state.tr.setMeta(textAction, true);
    const { from, to, empty, $from } = editor.state.selection;
    const mark = editor.schema.marks[style];
    if (empty) {
      const active = (editor.state.storedMarks ?? $from.marks()).some(
        (item) => item.type === mark,
      );
      if (active) tr.removeStoredMark(mark);
      else tr.addStoredMark(mark.create());
    } else {
      let all = true;
      editor.state.doc.nodesBetween(from, to, (node) => {
        if (node.isInline && !mark.isInSet(node.marks)) all = false;
      });
      if (all) tr.removeMark(from, to, mark);
      else tr.addMark(from, to, mark.create());
    }
    editor.view.dispatch(tr);
    if (editor.state !== previous) editor.view.focus();
  };

  const clearFormatting = () => {
    if (!editor || !enabled) return;
    const previous = editor.state;
    const { from, to, empty } = previous.selection;
    if (empty) return;
    const tr = previous.tr
      .setMeta(textAction, true)
      .removeMark(from, to, editor.schema.marks.bold)
      .removeMark(from, to, editor.schema.marks.italic);
    if (!tr.docChanged) return;
    editor.view.dispatch(tr);
    if (editor.state !== previous) editor.view.focus();
  };

  const changeLink = (remove: boolean, target = linkEdit ?? currentLink()) => {
    if (!editor || !enabled || !target) return;
    if (!remove) {
      const error = !linkValue
        ? "Enter a complete link, such as https://example.com."
        : urlError(linkValue);
      if (error) {
        setLinkError(error);
        urlInput.current?.focus();
        return;
      }
    }
    const previous = editor.state;
    const tr = previous.tr.setMeta(textAction, true);
    if (remove) tr.removeMark(target.from, target.to, editor.schema.marks.link);
    else
      tr.addMark(
        target.from,
        target.to,
        editor.schema.marks.link.create({ href: linkValue }),
      );
    tr.setSelection(target.selection.map(tr.doc, tr.mapping));
    editor.view.dispatch(tr);
    // A filtered transaction leaves the exact EditorState and both history branches untouched.
    if (editor.state === previous) return;
    returnFocus.current = true;
    setLinkEdit(null);
    editor.view.focus();
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        className="form-control @container/text-editor rounded-md"
        data-slot="text-editor"
        data-appearance="content"
        data-empty={!spans.some((span) => span.text.length > 0)}
        data-disabled={!enabled}
        data-invalid={!!error}
      >
        <div
          role="toolbar"
          aria-label={`${label} formatting`}
          aria-controls={id}
          className="flex flex-wrap items-center gap-1 border-b border-field-filled p-1"
          onKeyDown={(event) => {
            const tools = [
              ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
                "[data-text-tool]:not(:disabled)",
              ),
            ];
            const index = tools.indexOf(event.target as HTMLButtonElement);
            if (index < 0) return;
            let next: number;
            if (event.key === "ArrowRight") next = (index + 1) % tools.length;
            else if (event.key === "ArrowLeft")
              next = (index - 1 + tools.length) % tools.length;
            else if (event.key === "Home") next = 0;
            else if (event.key === "End") next = tools.length - 1;
            else return;
            event.preventDefault();
            tools[next].focus();
          }}
        >
          {styles.map(({ mark, label, key, Icon }) =>
            mark === "bold" && !extendedFormatting ? null : (
              <Tooltip key={mark}>
                <TooltipTrigger
                  render={
                    <Toggle
                      size={extendedFormatting ? "default" : "sm"}
                      disabled={!availableTools[mark]}
                      pressed={selection?.[mark] === true}
                      onPressedChange={() => toggleStyle(mark)}
                    />
                  }
                  {...toolProps(mark)}
                  aria-pressed={selection?.[mark] ?? false}
                  aria-label={label}
                >
                  <Icon data-icon="inline-start" aria-hidden="true" />
                  <span className={labelClassName}>{label}</span>
                </TooltipTrigger>
                <TooltipContent>
                  {label} (Ctrl/Command+{key})
                </TooltipContent>
              </Tooltip>
            ),
          )}
          <Popover
            open={!!linkEdit}
            triggerId={`${id}-link-trigger`}
            onOpenChange={(open, details) => {
              if (open) openLink();
              else {
                returnFocus.current = details.reason === "escape-key";
                setLinkEdit(null);
              }
            }}
          >
            <Tooltip>
              <TooltipTrigger
                render={
                  <PopoverTrigger
                    id={`${id}-link-trigger`}
                    disabled={!availableTools.link}
                    render={
                      <Button
                        variant="ghost"
                        size={extendedFormatting ? "default" : "sm"}
                        className={extendedFormatting ? "ms-1" : undefined}
                      />
                    }
                  />
                }
                {...toolProps("link")}
                aria-label={linkLabel}
              >
                <Link data-icon="inline-start" aria-hidden="true" />
                <span className={labelClassName}>{linkLabel}</span>
              </TooltipTrigger>
              <TooltipContent>{linkLabel} (Ctrl/Command+K)</TooltipContent>
            </Tooltip>
            <PopoverContent
              data-preview-text-popover={id}
              initialFocus={urlInput}
              finalFocus={() =>
                returnFocus.current && editor ? editor.view.dom : false
              }
            >
              <PopoverTitle className="text-sm">
                {linkEdit?.linked ? "Edit link" : "Add link"}
              </PopoverTitle>
              <form
                className="flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  changeLink(false);
                }}
              >
                <Field data-invalid={!!linkError}>
                  <div className="flex items-center gap-2">
                    <FieldLabel htmlFor={`${id}-url`}>Link address</FieldLabel>
                    <InfoHint label="link address">
                      Use https, http, mailto, or tel.
                    </InfoHint>
                  </div>
                  <Input
                    disabled={!enabled}
                    ref={urlInput}
                    id={`${id}-url`}
                    value={linkValue}
                    maxLength={2_000}
                    onChange={(event) => {
                      setLinkValue(event.target.value);
                      setLinkError(undefined);
                    }}
                    aria-invalid={!!linkError}
                    aria-describedby={linkError ? `${id}-url-help` : undefined}
                    placeholder="https://example.com"
                    autoComplete="off"
                  />
                  {linkError && (
                    <FieldError id={`${id}-url-help`}>{linkError}</FieldError>
                  )}
                </Field>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      returnFocus.current = true;
                      setLinkEdit(null);
                    }}
                  >
                    Cancel
                  </Button>
                  {linkEdit?.linked && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!enabled}
                      onClick={() => changeLink(true)}
                    >
                      Remove link
                    </Button>
                  )}
                  <Button type="submit" size="sm" disabled={!enabled}>
                    Apply
                  </Button>
                </div>
              </form>
            </PopoverContent>
          </Popover>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size={extendedFormatting ? "default" : "sm"}
                  disabled={!availableTools.unlink}
                />
              }
              {...toolProps("unlink")}
              aria-label="Remove link"
              onClick={() => changeLink(true)}
            >
              <Unlink data-icon="inline-start" aria-hidden="true" />
              <span className={labelClassName}>Remove link</span>
            </TooltipTrigger>
            <TooltipContent>Remove link</TooltipContent>
          </Tooltip>
          {extendedFormatting && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    disabled={!availableTools.clear}
                    className="ms-1"
                  />
                }
                {...toolProps("clear")}
                aria-label="Clear formatting"
                onClick={clearFormatting}
              >
                <RemoveFormatting data-icon="inline-start" aria-hidden="true" />
                <span className={toolbarLabel}>Clear formatting</span>
              </TooltipTrigger>
              <TooltipContent>
                Clear bold and italics. Keeps links.
              </TooltipContent>
            </Tooltip>
          )}
        </div>
        <EditorContent editor={editor} />
      </div>
      <div role="status" aria-live="polite" aria-atomic="true">
        {rejections > 0 && (
          <FieldError>
            This edit adds more text formatting than the editor can support. Try
            pasting as plain text or making a smaller edit. Your text,
            selection, and undo history have been kept.
            <span className="sr-only"> Rejected edit {rejections}.</span>
          </FieldError>
        )}
      </div>
    </div>
  );
}
