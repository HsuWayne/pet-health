import { Wallet } from "lucide-react";
import { TopBar } from "@/app/TopBar";
import { EmptyState } from "@/components/EmptyState";

export default function ExpensePage() {
  return (
    <>
      <TopBar title="記帳" />
      <main className="px-4">
        <EmptyState icon={Wallet} title="記帳" description="本月支出總覽(M4)" />
      </main>
    </>
  );
}
