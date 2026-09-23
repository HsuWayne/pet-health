import type { Species } from "@/data/types";

export interface Breed {
  zh: string;
  en: string;
}

export const BREEDS: Record<Species, Breed[]> = {
  dog: [
    { zh: "米克斯", en: "Mixed" },
    { zh: "柴犬", en: "Shiba Inu" },
    { zh: "貴賓犬", en: "Poodle" },
    { zh: "博美犬", en: "Pomeranian" },
    { zh: "吉娃娃", en: "Chihuahua" },
    { zh: "馬爾濟斯", en: "Maltese" },
    { zh: "臘腸犬", en: "Dachshund" },
    { zh: "法國鬥牛犬", en: "French Bulldog" },
    { zh: "柯基犬", en: "Pembroke Welsh Corgi" },
    { zh: "黃金獵犬", en: "Golden Retriever" },
    { zh: "拉布拉多", en: "Labrador Retriever" },
    { zh: "哈士奇", en: "Siberian Husky" },
    { zh: "邊境牧羊犬", en: "Border Collie" },
    { zh: "雪納瑞", en: "Schnauzer" },
    { zh: "比熊犬", en: "Bichon Frise" },
    { zh: "西施犬", en: "Shih Tzu" },
    { zh: "約克夏", en: "Yorkshire Terrier" },
    { zh: "巴哥犬", en: "Pug" },
    { zh: "米格魯", en: "Beagle" },
    { zh: "傑克羅素㹴", en: "Jack Russell Terrier" },
    { zh: "台灣犬", en: "Taiwan Dog" },
    { zh: "秋田犬", en: "Akita Inu" },
    { zh: "薩摩耶", en: "Samoyed" },
    { zh: "杜賓犬", en: "Doberman Pinscher" },
    { zh: "德國牧羊犬", en: "German Shepherd" },
    { zh: "羅威納", en: "Rottweiler" },
    { zh: "阿拉斯加雪橇犬", en: "Alaskan Malamute" },
    { zh: "鬆獅犬", en: "Chow Chow" },
    { zh: "大白熊犬", en: "Great Pyrenees" },
    { zh: "伯恩山犬", en: "Bernese Mountain Dog" },
    { zh: "聖伯納犬", en: "St. Bernard" },
    { zh: "大丹犬", en: "Great Dane" },
    { zh: "惠比特", en: "Whippet" },
    { zh: "靈緹", en: "Greyhound" },
    { zh: "可卡犬", en: "Cocker Spaniel" },
    { zh: "喜樂蒂牧羊犬", en: "Shetland Sheepdog" },
    { zh: "澳洲牧羊犬", en: "Australian Shepherd" },
    { zh: "澳洲牧牛犬", en: "Australian Cattle Dog" },
    { zh: "波士頓㹴", en: "Boston Terrier" },
    { zh: "英國鬥牛犬", en: "English Bulldog" },
    { zh: "比利時瑪利諾犬", en: "Belgian Malinois" },
    { zh: "蝴蝶犬", en: "Papillon" },
    { zh: "迷你品犬", en: "Miniature Pinscher" },
    { zh: "西高地白㹴", en: "West Highland White Terrier" },
    { zh: "法老王獵犬", en: "Pharaoh Hound" },
  ],
  cat: [
    { zh: "米克斯", en: "Mixed" },
    { zh: "美國短毛貓", en: "American Shorthair" },
    { zh: "英國短毛貓", en: "British Shorthair" },
    { zh: "蘇格蘭摺耳貓", en: "Scottish Fold" },
    { zh: "布偶貓", en: "Ragdoll" },
    { zh: "波斯貓", en: "Persian" },
    { zh: "暹羅貓", en: "Siamese" },
    { zh: "緬因貓", en: "Maine Coon" },
    { zh: "俄羅斯藍貓", en: "Russian Blue" },
    { zh: "孟加拉貓", en: "Bengal" },
    { zh: "阿比西尼亞貓", en: "Abyssinian" },
    { zh: "挪威森林貓", en: "Norwegian Forest Cat" },
    { zh: "異國短毛貓", en: "Exotic Shorthair" },
    { zh: "曼赤肯", en: "Munchkin" },
    { zh: "斯芬克斯無毛貓", en: "Sphynx" },
    { zh: "金吉拉", en: "Chinchilla Persian" },
    { zh: "孟買貓", en: "Bombay" },
    { zh: "緬甸貓", en: "Burmese" },
    { zh: "東奇尼貓", en: "Tonkinese" },
    { zh: "伯曼貓", en: "Birman" },
    { zh: "土耳其安哥拉貓", en: "Turkish Angora" },
    { zh: "西伯利亞貓", en: "Siberian" },
    { zh: "埃及貓", en: "Egyptian Mau" },
    { zh: "日本短尾貓", en: "Japanese Bobtail" },
    { zh: "康沃爾捲毛貓", en: "Cornish Rex" },
    { zh: "德文捲毛貓", en: "Devon Rex" },
    { zh: "塞爾凱克捲毛貓", en: "Selkirk Rex" },
    { zh: "喜馬拉雅貓", en: "Himalayan" },
  ],
};

/** Matches zh (contains) or en (contains, case-insensitive); empty query returns the first `limit`. */
export function searchBreeds(species: Species, query: string, limit = 8): Breed[] {
  const list = BREEDS[species];
  const trimmed = query.trim();
  if (trimmed === "") return list.slice(0, limit);
  const q = trimmed.toLowerCase();
  return list.filter((b) => b.zh.includes(trimmed) || b.en.toLowerCase().includes(q)).slice(0, limit);
}
