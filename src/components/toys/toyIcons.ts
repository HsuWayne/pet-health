import { Bone, Cable, Heart, type LucideIcon, Puzzle, ToyBrick, Volleyball } from "lucide-react";
import type { ToyCategory } from "@/data/types";

export const TOY_CATEGORY_ICON: Record<ToyCategory, LucideIcon> = { chew: Bone, ball: Volleyball, rope: Cable, plush: Heart, puzzle: Puzzle, other: ToyBrick };
