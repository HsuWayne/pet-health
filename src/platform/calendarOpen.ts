/** Hand a webcal:// URL to the OS; iOS opens the Calendar subscription sheet, also from a home-screen web app. */
export function openWebcal(url: string): void {
  window.location.href = url;
}

/** Clipboard write; false when the API is missing or refused (then the user copies from the field by hand). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
