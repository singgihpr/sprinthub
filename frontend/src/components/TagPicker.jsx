import React, { useState } from "react";
import { Check, Plus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { tagColor } from "@/lib/tasks";
import { cn } from "@/lib/utils";

export function Tag({ tag, className }) {
  return <span className={cn("inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium", tagColor(tag), className)}>#{tag}</span>;
}

// Choose tags used elsewhere in the workspace, or type a new one.
export default function TagPicker({ value = [], onChange, allTags = [], disabled }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase().replace(/^#/, "");
  const options = [...new Set([...allTags, ...value])].sort();
  const toggle = (tag) => onChange(value.includes(tag) ? value.filter((x) => x !== tag) : [...value, tag]);

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); setQuery(""); }}>
      <PopoverTrigger asChild disabled={disabled}>
        <button type="button" className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border border-input px-3 py-1.5 text-sm text-left shadow-sm disabled:cursor-not-allowed disabled:opacity-50" data-testid="detail-tags">
          {value.length ? value.map((t) => <Tag key={t} tag={t} />) : <span className="text-muted-foreground flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" />Add tags</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-64" align="start">
        <Command>
          <CommandInput placeholder="Search or create a tag…" value={query} onValueChange={setQuery} data-testid="tag-input" />
          <CommandList>
            <CommandGroup>
              {q && !options.includes(q) && (
                <CommandItem value={`create ${q}`} onSelect={() => { toggle(q); setQuery(""); }}>
                  <Plus className="h-4 w-4 mr-2" /> Create <Tag tag={q} className="ml-1.5" />
                </CommandItem>
              )}
              {options.map((t) => (
                <CommandItem key={t} value={t} onSelect={() => toggle(t)}>
                  <Tag tag={t} />
                  <Check className={cn("ml-auto h-4 w-4", value.includes(t) ? "opacity-100" : "opacity-0")} />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
