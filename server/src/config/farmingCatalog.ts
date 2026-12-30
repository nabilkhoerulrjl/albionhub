export type IslandCityId =
  | 'Bridgewatch'
  | 'Martlock'
  | 'Thetford'
  | 'Lymhurst'
  | 'Fort Sterling'
  | 'Caerleon'
  | 'Brecilien';

export type FarmingCategory = 'crop' | 'herb';

export interface FarmingCropSpec {
  id: string;
  name: string;
  tier: number;
  category: FarmingCategory;
  cropItemId: string;
  seedItemId: string;
  /** Base NPC Farming Merchant price per seed (before global discount) */
  npcSeedPrice: number;
  /** Base seed return % per spot WITHOUT watering/focus (0..100) */
  baseSeedReturnPct: number;
  /** Total seed return % per spot WITH watering/focus (can exceed 100%, e.g. 133 = 1 guaranteed + 33% extra seed) */
  focusSeedReturnPct: number;
  /** Average harvest yield per 9-spot plot WITH Premium (standard 9 spots * 9 avg = 81) */
  avgYieldPerPlotPremium: number;
  /** Cities granting +10% Local Production Yield Bonus for this crop/herb */
  bonusCities: IslandCityId[];
  /** Typical downstream crafting/cooking use in Albion */
  usedFor: string;
}

export const ISLAND_CITIES: IslandCityId[] = [
  'Bridgewatch',
  'Martlock',
  'Thetford',
  'Lymhurst',
  'Fort Sterling',
  'Caerleon',
  'Brecilien',
];

export const DEFAULT_ISLAND_CITY: IslandCityId = 'Bridgewatch';

export function isValidIslandCity(val: unknown): val is IslandCityId {
  return typeof val === 'string' && (ISLAND_CITIES as string[]).includes(val);
}

export const FARMING_CATALOG: FarmingCropSpec[] = [
  // ---------------------------------------------------------------------------
  // CROPS (Farm Plots — T1 to T8)
  // ---------------------------------------------------------------------------
  {
    id: 'T1_CARROT',
    name: 'Carrots',
    tier: 1,
    category: 'crop',
    cropItemId: 'T1_CARROT',
    seedItemId: 'T1_FARM_CARROT_SEED',
    npcSeedPrice: 2050,
    baseSeedReturnPct: 0,
    focusSeedReturnPct: 200,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Lymhurst'],
    usedFor: 'Carrot Soup, Mount Feed',
  },
  {
    id: 'T2_BEAN',
    name: 'Beans',
    tier: 2,
    category: 'crop',
    cropItemId: 'T2_BEAN',
    seedItemId: 'T2_FARM_BEAN_SEED',
    npcSeedPrice: 3075,
    baseSeedReturnPct: 33.3,
    focusSeedReturnPct: 166.7,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Brecilien'],
    usedFor: 'Bean Salad',
  },
  {
    id: 'T3_WHEAT',
    name: 'Wheat',
    tier: 3,
    category: 'crop',
    cropItemId: 'T3_WHEAT',
    seedItemId: 'T3_FARM_WHEAT_SEED',
    npcSeedPrice: 5125,
    baseSeedReturnPct: 60,
    focusSeedReturnPct: 140,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Martlock'],
    usedFor: 'Wheat Soup, Flour / Bread, Chicken Pies',
  },
  {
    id: 'T4_TURNIP',
    name: 'Turnips',
    tier: 4,
    category: 'crop',
    cropItemId: 'T4_TURNIP',
    seedItemId: 'T4_FARM_TURNIP_SEED',
    npcSeedPrice: 7688,
    baseSeedReturnPct: 73.3,
    focusSeedReturnPct: 126.7,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Fort Sterling'],
    usedFor: 'Turnip Salad, Stew',
  },
  {
    id: 'T5_CABBAGE',
    name: 'Cabbage',
    tier: 5,
    category: 'crop',
    cropItemId: 'T5_CABBAGE',
    seedItemId: 'T5_FARM_CABBAGE_SEED',
    npcSeedPrice: 10250,
    baseSeedReturnPct: 80,
    focusSeedReturnPct: 120,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Brecilien'],
    usedFor: 'Cabbage Soup (PvE Regen), Goose Pies',
  },
  {
    id: 'T6_POTATO',
    name: 'Potatoes',
    tier: 6,
    category: 'crop',
    cropItemId: 'T6_POTATO',
    seedItemId: 'T6_FARM_POTATO_SEED',
    npcSeedPrice: 15375,
    baseSeedReturnPct: 86.7,
    focusSeedReturnPct: 113.3,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Caerleon'],
    usedFor: 'Potato Salad (Crafting Speed), Schnapps',
  },
  {
    id: 'T7_CORN',
    name: 'Corn',
    tier: 7,
    category: 'crop',
    cropItemId: 'T7_CORN',
    seedItemId: 'T7_FARM_CORN_SEED',
    npcSeedPrice: 23063,
    baseSeedReturnPct: 91.1,
    focusSeedReturnPct: 108.9,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Bridgewatch'],
    usedFor: 'Pork Omelette (CDR), Pork Pie (Gathering Yield)',
  },
  {
    id: 'T8_PUMPKIN',
    name: 'Pumpkin',
    tier: 8,
    category: 'crop',
    cropItemId: 'T8_PUMPKIN',
    seedItemId: 'T8_FARM_PUMPKIN_SEED',
    npcSeedPrice: 30750,
    baseSeedReturnPct: 93.3,
    focusSeedReturnPct: 106.7,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Brecilien'],
    usedFor: 'Beef Stew (+Damage), Pumpkin Moonshine',
  },

  // ---------------------------------------------------------------------------
  // HERBS (Herb Gardens — T2 to T8)
  // ---------------------------------------------------------------------------
  {
    id: 'T2_AGARIC',
    name: 'Arcane Agaric',
    tier: 2,
    category: 'herb',
    cropItemId: 'T2_AGARIC',
    seedItemId: 'T2_FARM_AGARIC_SEED',
    npcSeedPrice: 3075,
    baseSeedReturnPct: 33.3,
    focusSeedReturnPct: 166.7,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Thetford'],
    usedFor: 'Minor Healing & Energy Potions',
  },
  {
    id: 'T3_COMFREY',
    name: 'Brightleaf Comfrey',
    tier: 3,
    category: 'herb',
    cropItemId: 'T3_COMFREY',
    seedItemId: 'T3_FARM_COMFREY_SEED',
    npcSeedPrice: 5125,
    baseSeedReturnPct: 60,
    focusSeedReturnPct: 140,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Caerleon'],
    usedFor: 'Resistance & Gigantify Potions',
  },
  {
    id: 'T4_BURDOCK',
    name: 'Crenellated Burdock',
    tier: 4,
    category: 'herb',
    cropItemId: 'T4_BURDOCK',
    seedItemId: 'T4_FARM_BURDOCK_SEED',
    npcSeedPrice: 7688,
    baseSeedReturnPct: 73.3,
    focusSeedReturnPct: 126.7,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Lymhurst'],
    usedFor: 'Poison Potions (T4/T8), Healing Potions',
  },
  {
    id: 'T5_TEASEL',
    name: 'Dragon Teasel',
    tier: 5,
    category: 'herb',
    cropItemId: 'T5_TEASEL',
    seedItemId: 'T5_FARM_TEASEL_SEED',
    npcSeedPrice: 10250,
    baseSeedReturnPct: 80,
    focusSeedReturnPct: 120,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Bridgewatch'],
    usedFor: 'Gigantify, Resistance & Sticky Potions',
  },
  {
    id: 'T6_FOXGLOVE',
    name: 'Elusive Foxglove',
    tier: 6,
    category: 'herb',
    cropItemId: 'T6_FOXGLOVE',
    seedItemId: 'T6_FARM_FOXGLOVE_SEED',
    npcSeedPrice: 15375,
    baseSeedReturnPct: 86.7,
    focusSeedReturnPct: 113.3,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Martlock'],
    usedFor: 'Major Healing & Energy Potions',
  },
  {
    id: 'T7_MULLEIN',
    name: 'Firetouched Mullein',
    tier: 7,
    category: 'herb',
    cropItemId: 'T7_MULLEIN',
    seedItemId: 'T7_FARM_MULLEIN_SEED',
    npcSeedPrice: 23063,
    baseSeedReturnPct: 91.1,
    focusSeedReturnPct: 108.9,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Thetford'],
    usedFor: 'Major Resistance & Gigantify Potions',
  },
  {
    id: 'T8_YARROW',
    name: 'Ghoul Yarrow',
    tier: 8,
    category: 'herb',
    cropItemId: 'T8_YARROW',
    seedItemId: 'T8_FARM_YARROW_SEED',
    npcSeedPrice: 30750,
    baseSeedReturnPct: 93.3,
    focusSeedReturnPct: 106.7,
    avgYieldPerPlotPremium: 81,
    bonusCities: ['Fort Sterling'],
    usedFor: 'Invisibility Potions (Ganking/Escape), Major Poisons',
  },
];

export const FARMING_CATALOG_BY_ID: Record<string, FarmingCropSpec> = Object.fromEntries(
  FARMING_CATALOG.map((item) => [item.id, item])
);

export function getAllFarmingAodpItemIds(): string[] {
  const set = new Set<string>();
  for (const spec of FARMING_CATALOG) {
    set.add(spec.cropItemId);
    set.add(spec.seedItemId);
  }
  return Array.from(set);
}
