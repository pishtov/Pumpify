// Stored values are the keys; labels are only for display, so they can be
// reworded later without touching saved profiles or old backups.

export const SEX_OPTIONS = [
  { key: 'male', label: 'Male' },
  { key: 'female', label: 'Female' },
  { key: 'other', label: 'Other' },
];

export const GOAL_OPTIONS = [
  { key: 'build_muscle', label: 'Build Muscle' },
  { key: 'lose_fat', label: 'Lose Fat' },
  { key: 'strength', label: 'Get Stronger' },
  { key: 'endurance', label: 'Endurance' },
  { key: 'general', label: 'Stay Fit' },
];

export const EXPERIENCE_OPTIONS = [
  { key: 'beginner', label: 'Beginner' },
  { key: 'intermediate', label: 'Intermediate' },
  { key: 'advanced', label: 'Advanced' },
];

// What the user is eating for right now; shifts the daily calorie goal
// (see data/calories.js).
export const DIET_PHASE_OPTIONS = [
  { key: 'cut', label: 'Cut' },
  { key: 'maintain', label: 'Maintain' },
  { key: 'bulk', label: 'Bulk' },
];

// Standard activity multipliers applied to resting energy to estimate total
// daily burn. Descriptions are shown under the chips when one is picked.
export const ACTIVITY_OPTIONS = [
  { key: 'sedentary', label: 'Sedentary', multiplier: 1.2, description: 'Desk job, little or no exercise' },
  { key: 'light', label: 'Light', multiplier: 1.375, description: 'Training 1–3 days a week' },
  { key: 'moderate', label: 'Moderate', multiplier: 1.55, description: 'Training 3–5 days a week' },
  { key: 'very_active', label: 'Very Active', multiplier: 1.725, description: 'Hard training 6–7 days a week' },
  { key: 'extra_active', label: 'Athlete', multiplier: 1.9, description: 'Training twice a day, or a physical job plus training' },
];

export function optionLabel(options, key) {
  return options.find((option) => option.key === key)?.label ?? null;
}

// Birth year rather than age is stored so the number never goes stale.
// This can be off by one before the user's birthday — fine for a profile.
export function ageFromBirthYear(birthYear) {
  if (birthYear == null) return null;
  return new Date().getFullYear() - birthYear;
}

export function bmi(heightCm, weightKg) {
  if (!heightCm || !weightKg) return null;
  const meters = heightCm / 100;
  return weightKg / (meters * meters);
}
