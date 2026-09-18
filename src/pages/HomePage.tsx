import { PawPrint } from "lucide-react";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";

export default function HomePage() {
  return (
    <>
      <TopBar title="首頁" />
      <main className="px-4">
        <EmptyState icon={PawPrint} title="還沒有寵物" description="M1 會在這裡放寵物切換列、今日摘要與快速記錄。" />
      </main>
    </>
  );
}
