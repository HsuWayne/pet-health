import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Field } from "@/components/form/Field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const schema = z.object({ name: z.string().trim().min(1, "請輸入家庭名稱").max(20, "最多 20 個字") });
type Values = z.infer<typeof schema>;

interface Props {
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
}

export function HouseholdNameForm({ submitLabel, onSubmit }: Props) {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: "" } });
  const { isSubmitting } = form.formState;
  return (
    <form className="space-y-3" onSubmit={form.handleSubmit((v) => onSubmit(v.name))}>
      <Field label="家庭名稱" htmlFor="household-name" error={form.formState.errors.name?.message} hint="例如「我們家」或「小黑的家」">
        <Input id="household-name" className="h-12" autoComplete="off" {...form.register("name")} />
      </Field>
      <Button type="submit" className="h-12 w-full rounded-pill text-base font-semibold" disabled={isSubmitting}>
        {isSubmitting && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}
        {submitLabel}
      </Button>
    </form>
  );
}
