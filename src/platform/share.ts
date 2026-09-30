export function canShareFiles(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.share === "function" && typeof navigator.canShare === "function";
}

/**
 * iOS: Web Share sheet ("Save to Files" -> iCloud Drive).
 * Desktop browsers without file sharing (dev / e2e only), or whose share() refuses
 * (desktop Chrome throws NotAllowedError): fall back to a download link.
 */
export async function shareOrDownload(file: File): Promise<"shared" | "downloaded" | "cancelled"> {
  if (canShareFiles() && navigator.canShare({ files: [file] })) {
    try {
      // No title: iOS "Save to Files" would store it as a separate "文字" file next to the zip.
      await navigator.share({ files: [file] });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
      // Any other failure means the share sheet is not usable here; the file is still worth saving.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "downloaded";
}

/** Invite links: the share sheet on iOS, the clipboard elsewhere. */
export async function shareText(text: string): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text });
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return "cancelled";
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}
