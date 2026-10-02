/**
 * DOM node -> PNG file. The only place html-to-image is used; loaded on demand
 * so the library is not part of the first page load.
 */
export async function nodeToPngFile(node: HTMLElement, fileName: string, scale: number): Promise<File> {
  const { toBlob } = await import("html-to-image");
  // html-to-image copies an <svg> subtree as it is, without the computed styles it inlines for HTML elements,
  // so the classes on chart lines and labels would be lost in the image.
  for (const el of node.querySelectorAll<SVGElement>("svg *")) {
    const computed = getComputedStyle(el);
    el.style.color = computed.color;
    el.style.fontSize = computed.fontSize;
    el.style.fontWeight = computed.fontWeight;
  }
  const blob = await toBlob(node, { pixelRatio: scale });
  if (!blob) throw new Error("image export produced no data");
  return new File([blob], fileName, { type: "image/png" });
}
