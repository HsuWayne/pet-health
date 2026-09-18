import { CATEGORY_CLASS, type Category } from "@/record-types/types";

export function CategoryDot({ category, size = 8 }: { category: Category; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-pill ${CATEGORY_CLASS[category].dot}`}
      style={{ width: size, height: size }}
    />
  );
}
