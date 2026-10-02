import { Users, X } from "lucide-react";
import { useState } from "react";
import { Controller } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { payloadError } from "@/components/form/formUtils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFriendNames } from "@/hooks/useFriendNames";
import type { RecordFormProps, RecordTypeDef } from "./types";

const MAX_NAMES = 10;
const MAX_NAME_LENGTH = 20;

const schema = z.object({
  names: z.array(z.string().trim().min(1, "名字不可空白").max(MAX_NAME_LENGTH, "名字最多 20 字")).min(1, "請至少加一個朋友").max(MAX_NAMES, "最多 10 個"),
});
export type FriendPayload = z.infer<typeof schema>;

function NamesInput({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const suggestions = useFriendNames().filter((n) => !value.includes(n));
  const full = value.length >= MAX_NAMES;

  function add(raw: string) {
    const name = raw.trim();
    if (!name || full || value.includes(name)) return;
    onChange([...value, name]);
  }

  /** Takes the text from the input itself, so it does not depend on a re-render having happened. */
  function commit(raw: string) {
    add(raw);
    setDraft("");
  }

  return (
    <div className="space-y-3">
      {value.length > 0 && (
        <ul aria-label="已加入" className="flex flex-wrap gap-2">
          {value.map((n) => (
            <li key={n}>
              <button
                type="button"
                aria-label={`移除 ${n}`}
                onClick={() => onChange(value.filter((x) => x !== n))}
                className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-pill border border-primary bg-primary-soft px-4 text-sm font-semibold text-primary-foreground"
              >
                {n}
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          id="friend-name"
          value={draft}
          maxLength={MAX_NAME_LENGTH}
          className="h-12 text-base"
          placeholder={full ? "最多 10 個" : "朋友的名字"}
          disabled={full}
          onChange={(e) => setDraft(e.target.value)}
          // A name typed but not added is still meant to be saved: 儲存 blurs this input first.
          onBlur={(e) => commit(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
            e.preventDefault();
            commit(e.currentTarget.value);
          }}
        />
        <Button type="button" variant="outline" className="h-12 shrink-0 rounded-control px-4" disabled={full} onClick={() => commit(draft)}>
          加入
        </Button>
      </div>
      {suggestions.length > 0 && (
        <div role="group" aria-label="以前記過的名字" className="flex flex-wrap gap-2">
          {suggestions.map((n) => (
            <button
              key={n}
              type="button"
              // Keep the input focused so its half-typed text is not added on blur; picking a name replaces it.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commit(n)}
              className="min-h-11 cursor-pointer rounded-pill border border-border bg-card px-4 text-sm font-semibold text-foreground active:bg-muted"
            >
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FriendForm({ form }: RecordFormProps) {
  return (
    <Field label="和誰玩" htmlFor="friend-name" error={payloadError(form, "names")}>
      <Controller control={form.control} name="payload.names" render={({ field }) => <NamesInput value={(field.value as string[] | undefined) ?? []} onChange={field.onChange} />} />
    </Field>
  );
}

export const friendType: RecordTypeDef<FriendPayload> = {
  code: "friend",
  label: "朋友",
  icon: Users,
  category: "activity",
  species: ["dog"],
  payloadSchema: schema,
  defaultPayload: { names: ["朋友"] },
  formDefaults: { names: [] },
  Form: FriendForm,
  summary: (r) => `和 ${(r.payload as FriendPayload).names.join("、")} 玩`,
};
