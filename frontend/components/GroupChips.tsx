"use client";

import { UsersRound } from "lucide-react";
import type { Group } from "@/lib/types";

/** Selector de grupo del header; lo comparten planner y calendario. */
export default function GroupChips({
  groups,
  groupId,
  onSelect,
}: {
  groups: Group[] | null;
  groupId: number | null;
  onSelect: (id: number) => void;
}) {
  return (
    <div className="ml-auto flex max-w-full items-center gap-1.5 overflow-x-auto sm:max-w-[50%]">
      {groups?.map((g) => (
        <button
          key={g.id}
          onClick={() => onSelect(g.id)}
          title={`${g.members.length} miembros`}
          className={`flex flex-none cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] font-medium ${
            g.id === groupId
              ? "border-cyan/30 bg-cyan/10 font-semibold text-cyan"
              : "border-line2 bg-panel text-fg2 hover:text-fg"
          }`}
        >
          <UsersRound size={11} strokeWidth={1.75} />
          {g.name}
        </button>
      ))}
    </div>
  );
}
