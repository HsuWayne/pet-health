export const MEDICAL_DISCLAIMER = "本 App 的量表與紀錄僅供飼主觀察與與獸醫溝通,不構成醫療建議。";

export const ITCH_BANDS = [
  { from: 1, to: 3, text: "1–3:偶爾抓,不影響作息(非醫療建議)" },
  { from: 4, to: 6, text: "4–6:每天多次抓或舔,會被打斷(非醫療建議)" },
  { from: 7, to: 10, text: "7–10:持續抓到破皮或無法安靜(非醫療建議)" },
];

interface Part {
  code: string;
  label: string;
}

const PAWS = [
  { code: "lf", label: "左前腳" },
  { code: "rf", label: "右前腳" },
  { code: "lh", label: "左後腳" },
  { code: "rh", label: "右後腳" },
];
const WEBS = [
  { code: "inner", label: "內" },
  { code: "mid", label: "中" },
  { code: "outer", label: "外" },
];

export const BODY_PART_GROUPS: { label: string; parts: Part[] }[] = [
  {
    label: "頭頸",
    parts: [
      { code: "head", label: "頭" },
      { code: "muzzle", label: "口鼻" },
      { code: "ear_l", label: "左耳" },
      { code: "ear_r", label: "右耳" },
      { code: "neck", label: "頸" },
    ],
  },
  {
    label: "軀幹",
    parts: [
      { code: "chest", label: "胸" },
      { code: "back", label: "背" },
      { code: "flank_l", label: "左側腹" },
      { code: "flank_r", label: "右側腹" },
      { code: "belly", label: "肚子" },
      { code: "groin", label: "鼠蹊" },
      { code: "tail_base", label: "尾根" },
    ],
  },
  {
    label: "腋下",
    parts: [
      { code: "armpit_l", label: "左腋下" },
      { code: "armpit_r", label: "右腋下" },
    ],
  },
  {
    label: "趾縫",
    parts: PAWS.flatMap((paw) => WEBS.map((web) => ({ code: `paw_${paw.code}_web_${web.code}`, label: `${paw.label}趾縫(${web.label})` }))),
  },
];

export const ALL_BODY_PART_CODES: string[] = BODY_PART_GROUPS.flatMap((g) => g.parts.map((p) => p.code));

const partLabelByCode = new Map(BODY_PART_GROUPS.flatMap((g) => g.parts.map((p) => [p.code, p.label] as const)));

export function bodyPartLabel(code: string): string {
  return partLabelByCode.get(code) ?? code;
}

export const SKIN_SYMPTOMS: Part[] = [
  { code: "redness", label: "紅腫" },
  { code: "hair_loss", label: "掉毛" },
  { code: "scab", label: "結痂" },
  { code: "dandruff", label: "皮屑" },
  { code: "odor", label: "異味" },
  { code: "swelling", label: "腫脹" },
  { code: "wound", label: "傷口" },
];

const symptomLabelByCode = new Map(SKIN_SYMPTOMS.map((s) => [s.code, s.label] as const));

export function symptomLabel(code: string): string {
  return symptomLabelByCode.get(code) ?? code;
}
