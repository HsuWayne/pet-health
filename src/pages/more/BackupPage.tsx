import { useLiveQuery } from "dexie-react-hooks";
import { Download, FileUp, LoaderCircle } from "lucide-react";
import { type ChangeEvent, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { TopBar } from "@/app/TopBar";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { backupRepo, SCHEMA_VERSION } from "@/data/repos/backupRepo";
import { SETTING_KEYS, settingsRepo } from "@/data/repos/settingsRepo";
import { backupFileName, packBackup } from "@/domain/backup/pack";
import { type BackupBundle, backupDataSchema } from "@/domain/backup/schema";
import { unpackBackup } from "@/domain/backup/unpack";
import { dayKey, nowIso, timeLabel } from "@/domain/time";
import { shareOrDownload } from "@/platform/share";
import { payloadSchemasByCode } from "@/record-types";

function dateTime(iso: string): string {
  return `${dayKey(iso)} ${timeLabel(iso)}`;
}

export default function BackupPage() {
  const navigate = useNavigate();
  const lastBackupAt = useLiveQuery(() => settingsRepo.get<string | null>(SETTING_KEYS.lastBackupAt, null), []);
  const [exporting, setExporting] = useState(false);
  const [bundle, setBundle] = useState<BackupBundle>();
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [restoring, setRestoring] = useState(false);

  async function exportBackup() {
    setExporting(true);
    try {
      const { data, photos, missingPhotos } = await backupRepo.exportAll();
      // A row the restore side would refuse must never make it into a backup file.
      const check = backupDataSchema.safeParse(data);
      if (!check.success) {
        console.error(check.error);
        toast.error("資料檢查未通過,沒有產生備份檔");
        return;
      }
      const exportedAt = nowIso();
      const bytes = packBackup(data, photos, exportedAt, SCHEMA_VERSION);
      const file = new File([bytes as BlobPart], backupFileName(exportedAt), { type: "application/zip" });
      const outcome = await shareOrDownload(file);
      if (outcome === "cancelled") return;
      await settingsRepo.set(SETTING_KEYS.lastBackupAt, exportedAt);
      const done = outcome === "shared" ? "備份完成" : "已下載備份檔";
      toast.success(missingPhotos > 0 ? `${done},但有 ${missingPhotos} 張照片尚未下載,沒有包含在備份裡` : done);
    } catch (err) {
      console.error(err);
      toast.error("匯出失敗,請再試一次");
    } finally {
      setExporting(false);
    }
  }

  async function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    setBundle(undefined);
    setErrors([]);
    setWarnings([]);
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = unpackBackup(bytes, payloadSchemasByCode(), SCHEMA_VERSION);
    if (result.ok) {
      setBundle(result.bundle);
      setWarnings(result.warnings);
    } else setErrors(result.errors);
  }

  async function restore() {
    if (!bundle) return;
    setRestoring(true);
    try {
      await backupRepo.replaceAll(bundle.data, bundle.photos);
      toast.success("已還原");
      navigate("/");
    } catch (err) {
      console.error(err);
      toast.error("還原失敗,原本的資料沒有變動");
    } finally {
      setRestoring(false);
    }
  }

  return (
    <>
      <TopBar title="備份與還原" back />
      <main className="space-y-4 px-4">
        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">匯出備份</h2>
          <p className="text-sm text-muted-foreground">{lastBackupAt ? `上次備份:${dateTime(lastBackupAt)}` : "還沒有備份過。"}</p>
          <p className="text-sm text-muted-foreground">iPhone 上會開啟分享面板,選「儲存到檔案」放進 iCloud Drive;內容含所有寵物、紀錄、照片與設定。</p>
          <Button className="h-12 w-full rounded-pill text-base font-semibold" disabled={exporting} onClick={exportBackup}>
            {exporting ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <Download size={18} aria-hidden="true" />}
            匯出備份
          </Button>
        </section>

        <section className="space-y-3 rounded-card bg-card p-4 shadow-card">
          <h2 className="font-heading text-base">從備份還原</h2>
          <p className="text-sm text-muted-foreground">還原會先清空這支手機上的資料,再寫入備份檔的內容。建議先匯出一次目前資料。</p>
          <input id="restore-file" type="file" accept=".zip,application/zip" className="sr-only" onChange={pickFile} />
          <Label
            htmlFor="restore-file"
            className="flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-pill border border-border bg-card text-base font-semibold transition-colors active:bg-muted"
          >
            <FileUp size={18} aria-hidden="true" /> 選擇備份檔
          </Label>

          {errors.length > 0 && (
            <div role="alert" className="space-y-1 rounded-control bg-destructive/10 p-3 text-sm text-destructive">
              <p className="font-semibold">{errors[0].includes("不是有效的備份檔") ? "這不是有效的備份檔" : "備份檔內容有問題,沒有寫入任何資料:"}</p>
              <ul className="list-inside list-disc">
                {errors.slice(0, 5).map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
              {errors.length > 5 && <p>…另有 {errors.length - 5} 個問題</p>}
            </div>
          )}

          {bundle && (
            <div className="space-y-3 rounded-control bg-muted p-3">
              <p className="text-sm">
                匯出於 {dateTime(bundle.manifest.exportedAt)}
                <br />
                {bundle.manifest.counts.pets} 隻寵物 · {bundle.manifest.counts.records} 筆紀錄 · {bundle.manifest.counts.photos} 張照片 · {bundle.manifest.counts.schedules ?? 0} 個提醒
              </p>
              {warnings.map((w) => (
                <p key={w} className="text-sm text-muted-foreground">
                  {w}
                </p>
              ))}
              <Button variant="destructive" className="h-12 w-full rounded-pill text-base font-semibold" disabled={restoring} onClick={() => setConfirm(true)}>
                還原
              </Button>
            </div>
          )}
        </section>
      </main>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="確定要還原?"
        description="這支手機目前的所有寵物、紀錄與照片會被備份檔的內容取代,無法復原。"
        confirmLabel="確定還原"
        destructive
        onConfirm={restore}
      />
    </>
  );
}
