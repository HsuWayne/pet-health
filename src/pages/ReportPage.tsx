import { ClipboardList } from "lucide-react";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";

export default function ReportPage() {
  return (
    <>
      <TopBar title="報告" />
      <main className="px-4">
        <EmptyState icon={ClipboardList} title="報告" description="獸醫報告與趨勢圖(M4)" />
      </main>
    </>
  );
}
