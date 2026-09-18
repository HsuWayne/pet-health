import { CalendarDays } from "lucide-react";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";

export default function CalendarPage() {
  return (
    <>
      <TopBar title="日曆" />
      <main className="px-4">
        <EmptyState icon={CalendarDays} title="日曆" description="月曆與時間軸(M1)" />
      </main>
    </>
  );
}
