// Every nutrient Pumpify tracks. `key` is the column name in both
// nutrition_foods and nutrition_log, so adding a nutrient here also needs a
// migration in initDatabase. `core` nutrients are always shown; the rest sit
// behind "More nutrients".
export const NUTRIENTS = [
  { key: 'kcal', label: 'Calories', unit: 'kcal', core: true },
  { key: 'protein', label: 'Protein', unit: 'g', core: true },
  { key: 'carbs', label: 'Carbs', unit: 'g', core: true },
  { key: 'fat', label: 'Fat', unit: 'g', core: true },
  { key: 'fiber', label: 'Fiber', unit: 'g' },
  { key: 'sugar', label: 'Sugar', unit: 'g' },
  { key: 'saturated_fat', label: 'Saturated fat', unit: 'g' },
  { key: 'sodium', label: 'Sodium', unit: 'mg' },
];

export const NUTRIENT_KEYS = NUTRIENTS.map(({ key }) => key);

export const MEALS = [
  { key: 'breakfast', label: 'Breakfast' },
  { key: 'lunch', label: 'Lunch' },
  { key: 'dinner', label: 'Dinner' },
  { key: 'snacks', label: 'Snacks' },
];

export const AMOUNT_UNITS = [
  { key: 'g', label: 'g' },
  { key: 'ml', label: 'ml' },
  { key: 'serving', label: 'serving' },
];

// The meal a new entry most likely belongs to, by time of day.
export function defaultMealForNow(date = new Date()) {
  const hour = date.getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 16) return 'lunch';
  if (hour < 21) return 'dinner';
  return 'snacks';
}

// Rounds for display and drops trailing ".0" (12 → "12", 12.34 → "12.3").
export function formatAmount(value) {
  return String(Math.round((value ?? 0) * 10) / 10);
}
