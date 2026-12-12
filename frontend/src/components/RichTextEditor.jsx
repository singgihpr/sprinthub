import React, { useEffect, useRef } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import {
  TextB, TextItalic, TextStrikethrough, TextHOne, TextHTwo, ListBullets, ListNumbers, ListChecks,
  Quotes, Code, LinkSimple,
} from "@phosphor-icons/react";
import { toHtml } from "@/lib/tasks";
import { cn } from "@/lib/utils";

const PROSE = [
  "min-h-[6rem] px-3 py-2 text-sm text-slate-800 focus:outline-none",
  "[&_h1]:text-xl [&_h1]:font-semibold [&_h1]:mt-3 [&_h1]:mb-1 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-3 [&_h2]:mb-1",
  "[&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5",
  "[&_blockquote]:border-l-4 [&_blockquote]:border-slate-200 [&_blockquote]:pl-3 [&_blockquote]:text-slate-600",
  "[&_pre]:bg-slate-900 [&_pre]:text-slate-100 [&_pre]:rounded-md [&_pre]:p-3 [&_pre]:text-xs [&_pre]:overflow-x-auto",
  "[&_code]:bg-slate-100 [&_code]:rounded [&_code]:px-1 [&_code]:text-[0.85em] [&_pre_code]:bg-transparent [&_pre_code]:p-0",
  "[&_a]:text-indigo-600 [&_a]:underline",
  "[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0 [&_li[data-type=taskItem]]:flex [&_li[data-type=taskItem]]:gap-2",
  "[&_li[data-type=taskItem]>label]:mt-0.5 [&_li[data-checked=true]>div]:line-through [&_li[data-checked=true]>div]:text-slate-400",
  "[&_.is-editor-empty:first-child::before]:content-[attr(data-placeholder)] [&_.is-editor-empty:first-child::before]:text-slate-400",
  "[&_.is-editor-empty:first-child::before]:float-left [&_.is-editor-empty:first-child::before]:h-0 [&_.is-editor-empty:first-child::before]:pointer-events-none",
].join(" ");

function ToolButton({ label, active, onClick, children }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={cn("h-7 w-7 inline-flex items-center justify-center rounded text-slate-600 hover:bg-slate-100", active && "bg-indigo-50 text-indigo-700")}>
      {children}
    </button>
  );
}

// WYSIWYG editor for task descriptions. Saves HTML through onSave when it loses focus.
export default function RichTextEditor({ value, onSave, editable = true, placeholder = "Add a description…" }) {
  // The editor is created once; refs give its callbacks the latest props.
  const latest = useRef({ value, onSave });
  latest.current = { value, onSave };
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: !editable, autolink: true, protocols: ["http", "https", "mailto"] } }),
      TaskList, TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder }),
    ],
    content: toHtml(value),
    editable,
    editorProps: { attributes: { class: PROSE, "data-testid": "detail-description" } },
    onBlur: ({ editor }) => {
      const html = editor.isEmpty ? "" : editor.getHTML();
      if (html !== toHtml(latest.current.value)) latest.current.onSave?.(html);
    },
  });

  // Follow outside changes (another task, a reload) unless the user is typing.
  useEffect(() => {
    if (editor && !editor.isFocused && toHtml(value) !== editor.getHTML()) {
      editor.commands.setContent(toHtml(value), { emitUpdate: false });
    }
  }, [value, editor]);

  if (!editor) return null;
  const setLink = () => {
    const prev = editor.getAttributes("link").href || "";
    const url = window.prompt("Link URL", prev);
    if (url === null) return;
    if (!url) editor.chain().focus().unsetLink().run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
  };
  const c = () => editor.chain().focus();

  return (
    <div className={cn("rounded-md border border-input", editable && "focus-within:ring-1 focus-within:ring-ring")}>
      {editable && (
        <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-100 px-1.5 py-1">
          <ToolButton label="Bold" active={editor.isActive("bold")} onClick={() => c().toggleBold().run()}><TextB size={15} /></ToolButton>
          <ToolButton label="Italic" active={editor.isActive("italic")} onClick={() => c().toggleItalic().run()}><TextItalic size={15} /></ToolButton>
          <ToolButton label="Strikethrough" active={editor.isActive("strike")} onClick={() => c().toggleStrike().run()}><TextStrikethrough size={15} /></ToolButton>
          <span className="w-px h-4 bg-slate-200 mx-1" />
          <ToolButton label="Heading 1" active={editor.isActive("heading", { level: 1 })} onClick={() => c().toggleHeading({ level: 1 }).run()}><TextHOne size={15} /></ToolButton>
          <ToolButton label="Heading 2" active={editor.isActive("heading", { level: 2 })} onClick={() => c().toggleHeading({ level: 2 }).run()}><TextHTwo size={15} /></ToolButton>
          <span className="w-px h-4 bg-slate-200 mx-1" />
          <ToolButton label="Bullet list" active={editor.isActive("bulletList")} onClick={() => c().toggleBulletList().run()}><ListBullets size={15} /></ToolButton>
          <ToolButton label="Numbered list" active={editor.isActive("orderedList")} onClick={() => c().toggleOrderedList().run()}><ListNumbers size={15} /></ToolButton>
          <ToolButton label="To-do list" active={editor.isActive("taskList")} onClick={() => c().toggleTaskList().run()}><ListChecks size={15} /></ToolButton>
          <span className="w-px h-4 bg-slate-200 mx-1" />
          <ToolButton label="Quote" active={editor.isActive("blockquote")} onClick={() => c().toggleBlockquote().run()}><Quotes size={15} /></ToolButton>
          <ToolButton label="Code block" active={editor.isActive("codeBlock")} onClick={() => c().toggleCodeBlock().run()}><Code size={15} /></ToolButton>
          <ToolButton label="Link" active={editor.isActive("link")} onClick={setLink}><LinkSimple size={15} /></ToolButton>
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
