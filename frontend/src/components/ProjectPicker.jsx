import React, { useState } from "react";
import { Check, Plus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";

const Dot = ({ color }) => <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />;

// Pick any number of projects a task also shows in, next to its main one.
export default function ProjectPicker({ value, onChange, projects, disabled, ...props }) {
  const [open, setOpen] = useState(false);
  const chosen = projects.filter((p) => value.includes(p.project_id));
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={disabled}>
        <button type="button" className="flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-md border border-input px-3 py-1.5 text-sm text-left shadow-sm disabled:cursor-not-allowed disabled:opacity-50" {...props}>
          {chosen.length ? chosen.map((p) => (
            <span key={p.project_id} className="inline-flex items-center gap-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700"><Dot color={p.color} />{p.name}</span>
          )) : <span className="text-muted-foreground flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" />Add projects</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-72" align="start">
        <Command>
          <CommandInput placeholder="Search projects…" />
          <CommandList>
            <CommandEmpty>No projects found.</CommandEmpty>
            <CommandGroup>
              {projects.map((p) => (
                <CommandItem key={p.project_id} value={`${p.name} ${p.project_id}`} onSelect={() => toggle(p.project_id)} data-testid={`pick-project-${p.project_id}`}>
                  <Dot color={p.color} /><span className="ml-2 truncate">{p.name}</span>
                  <Check className={cn("ml-auto h-4 w-4", value.includes(p.project_id) ? "opacity-100" : "opacity-0")} />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
