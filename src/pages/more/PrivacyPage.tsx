import { TopBar } from "@/app/TopBar";
import { MAINTAINER_NAME } from "@/app/config";

const SECTIONS: { title: string; body: string }[] = [
  { title: "這是誰做的", body: `這是 ${MAINTAINER_NAME} 維護的個人專案,給家人與朋友使用。會盡力維持,但不保證永遠可用;請定期匯出備份。` },
  { title: "資料存在哪裡", body: "紀錄先存在你的手機。登入並加入家庭後,文字資料會同步到 Cloudflare(亞太節點)的資料庫,照片也會上傳到 Cloudflare,讓同一個家庭的其他裝置看得到。沒有登入時,資料與照片都只在這台手機上。" },
  { title: "誰看得到", body: "只有同一個家庭的成員。維護者本人只在除錯時可能接觸到資料,不會用於其他用途。登入用 Google 帳號,只取名稱與 Email,不存密碼;也可以註冊 Face ID / Passkey,伺服器只存公鑰。" },
  { title: "怎麼帶走或刪除", body: "「備份與還原」可以匯出全部資料。「家庭與成員」可以離開家庭;最後一名成員可以刪除家庭,伺服器上的資料會一併刪除。「帳號與同步」可以清空這台手機的資料,也可以刪除帳號。" },
];

export default function PrivacyPage() {
  return (
    <>
      <TopBar title="關於與隱私" back />
      <main className="space-y-4 px-4">
        {SECTIONS.map((s) => (
          <section key={s.title} className="space-y-2 rounded-card bg-card p-4 shadow-card">
            <h2 className="font-heading text-base">{s.title}</h2>
            <p className="text-sm text-muted-foreground">{s.body}</p>
          </section>
        ))}
      </main>
    </>
  );
}
