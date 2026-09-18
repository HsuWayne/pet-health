import { Ellipsis } from "lucide-react";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";

export default function MorePage() {
  return (
    <>
      <TopBar title="更多" />
      <main className="px-4">
        <EmptyState icon={Ellipsis} title="更多" description="寵物、提醒、備份與設定(M1)" />
      </main>
    </>
  );
}
