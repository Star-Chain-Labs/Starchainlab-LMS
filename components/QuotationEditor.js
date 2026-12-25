"use client";
import { useEffect, useRef } from "react";
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";

export function QuotationToolbar({ editor, extra = null }) {
  if (!editor) return null;
  const btn = (active, onClick, label, title) => (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`btn btn-sm py-0 px-2 ${active ? "btn-primary" : "btn-outline-secondary"}`}
      style={{ minHeight: 28, fontSize: 12 }}
    >
      {label}
    </button>
  );
  return (
    <div className="d-flex align-items-center gap-1 flex-wrap pt-2 mt-2 border-top">
      {extra}
      {extra && <span className="vr mx-1" />}
      {btn(false, () => editor.chain().focus().undo().run(), "↶", "Undo")}
      {btn(false, () => editor.chain().focus().redo().run(), "↷", "Redo")}
      <span className="vr mx-1" />
      {btn(
        editor.isActive("paragraph"),
        () => editor.chain().focus().setParagraph().run(),
        "Normal",
        "Normal Text",
      )}
      {btn(
        editor.isActive("heading", { level: 1 }),
        () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
        "H1",
        "Heading 1",
      )}
      {btn(
        editor.isActive("heading", { level: 2 }),
        () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
        "H2",
        "Heading 2",
      )}
      {btn(
        editor.isActive("heading", { level: 3 }),
        () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
        "H3",
        "Heading 3",
      )}
      <span className="vr mx-1" />
      {btn(
        editor.isActive("bold"),
        () => editor.chain().focus().toggleBold().run(),
        <b>B</b>,
        "Bold",
      )}
      {btn(
        editor.isActive("italic"),
        () => editor.chain().focus().toggleItalic().run(),
        <i>I</i>,
        "Italic",
      )}
      {btn(
        editor.isActive("underline"),
        () => editor.chain().focus().toggleUnderline().run(),
        <u>U</u>,
        "Underline",
      )}
      {btn(
        editor.isActive("strike"),
        () => editor.chain().focus().toggleStrike().run(),
        <s>S</s>,
        "Strikethrough",
      )}
      <span className="vr mx-1" />
      {btn(
        editor.isActive("bulletList"),
        () => editor.chain().focus().toggleBulletList().run(),
        "• List",
        "Bullet List",
      )}
      {btn(
        editor.isActive("orderedList"),
        () => editor.chain().focus().toggleOrderedList().run(),
        "1. List",
        "Numbered List",
      )}
      <span className="vr mx-1" />
      {btn(
        editor.isActive({ textAlign: "left" }),
        () => editor.chain().focus().setTextAlign("left").run(),
        "Left",
        "Align Left",
      )}
      {btn(
        editor.isActive({ textAlign: "center" }),
        () => editor.chain().focus().setTextAlign("center").run(),
        "Center",
        "Align Center",
      )}
      {btn(
        editor.isActive({ textAlign: "right" }),
        () => editor.chain().focus().setTextAlign("right").run(),
        "Right",
        "Align Right",
      )}
      <span className="vr mx-1" />
      {btn(
        false,
        () =>
          editor
            .chain()
            .focus()
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run(),
        "Table",
        "Insert 3x3 Table",
      )}
      {btn(
        false,
        () => editor.chain().focus().unsetAllMarks().clearNodes().run(),
        "Clear",
        "Clear Formatting",
      )}
    </div>
  );
}

const PAGE_META_KEY = "quotationPageSpacers";

const PageSpacerExtension = Extension.create({
  name: "pageSpacer",
  addProseMirrorPlugins() {
    const pluginKey = new PluginKey(PAGE_META_KEY);
    return [
      new Plugin({
        key: pluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const next = tr.getMeta(PAGE_META_KEY);
            if (Array.isArray(next)) {
              const decos = next
                .filter((s) => s.height > 0)
                .map((s) =>
                  Decoration.widget(
                    s.pos,
                    () => {
                      const el = document.createElement(
                        s.inList ? "li" : "div",
                      );
                      el.className = "sc-page-spacer";
                      el.setAttribute("data-h", String(s.height));
                      el.style.cssText = `${s.inList ? "list-style:none;margin:0;padding:0;" : ""}height:${s.height}px;pointer-events:none;user-select:none;`;
                      return el;
                    },
                    {
                      side: -1,
                      key: `sp-${s.pos}-${s.height}-${s.inList ? 1 : 0}`,
                    },
                  ),
                );
              return DecorationSet.create(tr.doc, decos);
            }
            return set.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations(state) {
            return pluginKey.getState(state);
          },
        },
      }),
    ];
  },
});

export default function QuotationEditor({
  value,
  onChange,
  onReady,
  onPageCount,
  hideToolbar = false,
}) {
  const lastSigRef = useRef("");

  const layoutPages = (ed) => {
    const view = ed?.view;
    const dom = view?.dom;
    if (!view || !dom) return;

    const STRIDE = 1100; // 1080px A4 page + 20px gap
    const SAFE_H = 830; // 1080 - 124 (top header) - 126 (bottom footer + margin)
    const baseTop = dom.getBoundingClientRect().top;

    // Measure existing spacer widgets so we can compute natural positions without flicker
    const spacersInDom = [...dom.querySelectorAll(".sc-page-spacer")];
    const spacerTops = spacersInDom.map((s) => ({
      top: s.getBoundingClientRect().top,
      h: Number(s.getAttribute("data-h") || 0),
    }));

    let curPage = 0;
    let addedH = 0;
    let maxBottom = 0;
    const nextSpacers = [];

    const checkBlock = (pos, inList) => {
      const nodeDom = view.nodeDOM(pos);
      if (!nodeDom || typeof nodeDom.getBoundingClientRect !== "function")
        return;
      const r = nodeDom.getBoundingClientRect();
      const prevH = spacerTops.reduce(
        (sum, s) => (s.top <= r.top + 1 ? sum + s.h : sum),
        0,
      );
      const relTop = r.top - baseTop - prevH + addedH;
      const relBot = r.bottom - baseTop - prevH + addedH;
      const limit = curPage * STRIDE + SAFE_H;

      if (relBot > limit && relTop > curPage * STRIDE + 10) {
        curPage += 1;
        const targetTop = curPage * STRIDE;
        const extra = Math.max(0, Math.round(targetTop - relTop));
        if (extra > 0) {
          nextSpacers.push({ pos, height: extra, inList });
          addedH += extra;
          maxBottom = Math.max(maxBottom, relBot + extra);
          return;
        }
      }
      maxBottom = Math.max(maxBottom, relBot);
    };

    ed.state.doc.forEach((node, offset) => {
      if (
        (node.type.name === "bulletList" || node.type.name === "orderedList") &&
        node.childCount > 1
      ) {
        node.forEach((_, liOffset) => checkBlock(offset + 1 + liOffset, true));
      } else {
        checkBlock(offset, false);
      }
    });

    const sig = nextSpacers.map((s) => `${s.pos}:${s.height}`).join(",");
    if (
      sig !== lastSigRef.current ||
      nextSpacers.length !== spacersInDom.length
    ) {
      lastSigRef.current = sig;
      view.dispatch(ed.state.tr.setMeta(PAGE_META_KEY, nextSpacers));
    }
    const nextPages = Math.max(
      1,
      curPage + 1,
      Math.ceil((maxBottom + 124) / STRIDE),
    );
    onPageCount?.(nextPages);
  };

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Underline,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      PageSpacerExtension,
    ],
    content: value || "",
    editorProps: {
      attributes: {
        class: "sc-quot-prose",
        style:
          "outline:none;min-height:820px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:13px;line-height:1.48;color:#222222;word-break:break-word;",
      },
      transformPastedHTML: (html) =>
        String(html || "")
          .replace(/<style[\s\S]*?<\/style>/gi, "")
          .replace(/\s(?:style|class|color|face|size|bgcolor)="[^"]*"/gi, "")
          .replace(/\s(?:style|class|color|face|size|bgcolor)='[^']*'/gi, "")
          .replace(/<\/?font[^>]*>/gi, "")
          .replace(/<\/?span[^>]*>/gi, "")
          .replace(/<h4([^>]*)>/gi, "<h3$1>")
          .replace(/<\/h4>/gi, "</h3>"),
    },
    onUpdate: ({ editor: ed }) => {
      onChange?.(ed.getHTML(), ed.getText());
      requestAnimationFrame(() => layoutPages(ed));
    },
  });

  useEffect(() => {
    if (!editor) return;
    onReady?.(editor);
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => layoutPages(editor));
    };
    schedule();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(schedule)
        : null;
    if (ro && editor.view?.dom) ro.observe(editor.view.dom);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    if (typeof value === "string" && value !== editor.getHTML()) {
      lastSigRef.current = "";
      editor.commands.setContent(value || "", false);
      setTimeout(() => layoutPages(editor), 40);
    }
  }, [value, editor]);

  return (
    <div>
      {!hideToolbar && <QuotationToolbar editor={editor} />}
      <EditorContent editor={editor} />

      <style jsx global>{`
        .sc-quot-prose,
        .sc-quot-prose * {
          font-family:
            "Helvetica Neue", Helvetica, Arial, sans-serif !important;
        }
        .sc-quot-prose h1 {
          color: #5c4d9a !important;
          font-size: 23px;
          font-weight: 700;
          line-height: 1.25;
          margin: 0 0 10px;
        }
        .sc-quot-prose h2 {
          color: #5c4d9a !important;
          font-size: 18px;
          font-weight: 700;
          line-height: 1.3;
          margin: 14px 0 8px;
        }
        .sc-quot-prose h3 {
          color: #222222 !important;
          font-size: 14px;
          font-weight: 700;
          line-height: 1.35;
          margin: 10px 0 5px;
        }
        .sc-quot-prose p {
          color: #222222;
          font-size: 13px;
          line-height: 1.48;
          margin: 0 0 8px;
        }
        .sc-quot-prose strong,
        .sc-quot-prose b {
          color: #111827;
          font-weight: 700;
        }
        .sc-quot-prose ul {
          list-style: disc;
          color: #222222;
          font-size: 13px;
          line-height: 1.48;
          padding-left: 22px;
          margin: 0 0 8px;
        }
        .sc-quot-prose ol {
          list-style: decimal;
          color: #222222;
          font-size: 13px;
          line-height: 1.48;
          padding-left: 22px;
          margin: 0 0 8px;
        }
        .sc-quot-prose li {
          margin-bottom: 3px;
        }
        .sc-quot-prose table {
          width: 100%;
          border-collapse: collapse;
          margin: 10px 0;
          font-size: 13px;
          color: #222222;
        }
        .sc-quot-prose th,
        .sc-quot-prose td {
          border: 1px solid #cbd5e1;
          padding: 6px 10px;
          text-align: left;
        }
        .sc-quot-prose th {
          background: #f1f5f9;
          font-weight: 700;
          color: #111827;
        }
      `}</style>
    </div>
  );
}
