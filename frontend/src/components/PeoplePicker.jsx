import React, { useState } from "react";
import { Check, Plus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initials } from "@/lib/tasks";
import { cn } from "@/lib/utils";

export function AvatarStack({ ids, memberMap, max = 3, size = "h-6 w-6" }) {
  const shown = ids.slice(0, max);
  return (
    <span className="inline-flex -space-x-1.5">
      {shown.map((id) => {
        const m = memberMap[id];
        return (
          <Avatar key={id} className={cn(size, "ring-2 ring-card")} title={m?.name || m?.email}>
            <AvatarImage src={m?.picture} />
            <AvatarFallback className="text-[10px] bg-indigo-100 text-indigo-700">{initials(m)}</AvatarFallback>
          </Avatar>
        );
      })}
      {ids.length > max && (
        <span className={cn(size, "rounded-full bg-slate-200 text-slate-700 text-[10px] font-medium ring-2 ring-card inline-flex items-center justify-center")}>
          +{ids.length - max}
        </span>
      )}
    </span>
  );
}

// Pick any number of workspace members. Shows avatars and names of the chosen ones, or children if given.
export default function PeoplePicker({ value = [], onChange, members, placeholder = "Nobody", disabled, onOpenChange, children, ...props }) {
  const [open, setOpen] = useState(false);
  const memberMap = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const names = value.map((id) => memberMap[id]?.name || memberMap[id]?.email).filter(Boolean);

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); onOpenChange?.(o); }}>
      <PopoverTrigger asChild disabled={disabled}>
        <button type="button" className="flex min-h-9 w-full items-center gap-2 rounded-md border border-input px-3 py-1.5 text-sm text-left shadow-sm disabled:cursor-not-allowed disabled:opacity-50" {...props}>
          {children || (value.length > 0 ? (
            <>
              <AvatarStack ids={value} memberMap={memberMap} />
              <span className="truncate">{names.join(", ")}</span>
            </>
          ) : (
            <span className="text-muted-foreground flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" />{placeholder}</span>
          ))}
        </button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-72" align="start">
        <Command>
          <CommandInput placeholder="Search people…" />
          <CommandList>
            <CommandEmpty>No one found.</CommandEmpty>
            <CommandGroup>
              {members.map((m) => (
                <CommandItem key={m.user_id} value={`${m.name || ""} ${m.email}`} onSelect={() => toggle(m.user_id)}>
                  <Avatar className="h-5 w-5 mr-2"><AvatarImage src={m.picture} /><AvatarFallback className="text-[9px] bg-indigo-100 text-indigo-700">{initials(m)}</AvatarFallback></Avatar>
                  <span className="truncate">{m.name || m.email}</span>
                  <Check className={cn("ml-auto h-4 w-4", value.includes(m.user_id) ? "opacity-100" : "opacity-0")} />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
