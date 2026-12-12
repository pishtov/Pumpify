import { ACTIVITY_OPTIONS, ageFromBirthYear } from './profile';

// Daily calorie goal from the profile.
//
// Resting energy (BMR) uses the Mifflin-St Jeor equation, which reviews of
// predictive equations (e.g. Frankenfield et al., J Am Diet Assoc 2005) found
// the most accurate for healthy adults when body-fat % isn't known:
//   10 × kg + 6.25 × cm − 5 × age + 5     (male)
//   10 × kg + 6.25 × cm − 5 × age − 161   (female)
// For "Other" the midpoint of the two constants is used.
//
// BMR × activity multiplier = maintenance (TDEE). The diet phase then
// adjusts that: a 20% deficit for a cut, a 10% surplus for a lean bulk.

const SEX_CONSTANT = { male: 5, female: -161, other: -78 };

export const PHASE_ADJUSTMENT = { cut: -0.2, maintain: 0, bulk: 0.1 };

// Profile fields the goal needs, with the names shown when they're missing.
const REQUIRED_FIELDS = [
  ['sex', 'sex'],
  ['birth_year', 'birth year'],
  ['height_cm', 'height'],
  ['weight_kg', 'weight'],
  ['activity_level', 'activity level'],
  ['diet_phase', 'diet phase'],
];

// Returns { goal, maintenance, bmr } in kcal (goal rounded to the nearest
// 10), or { missing: [...] } listing what the profile still needs.
export function calorieGoal(profile) {
  // Unknown option keys (e.g. from an odd backup) count as missing too.
  const known = {
    sex: SEX_CONSTANT[profile?.sex],
    activity_level: ACTIVITY_OPTIONS.find(({ key }) => key === profile?.activity_level)?.multiplier,
    diet_phase: PHASE_ADJUSTMENT[profile?.diet_phase],
  };
  const missing = REQUIRED_FIELDS.filter(([key]) =>
    key in known ? known[key] == null : profile?.[key] == null
  ).map(([, label]) => label);
  if (missing.length > 0) return { missing };

  const age = ageFromBirthYear(profile.birth_year);
  const bmr = 10 * profile.weight_kg + 6.25 * profile.height_cm - 5 * age + known.sex;
  const maintenance = bmr * known.activity_level;
  const goal = maintenance * (1 + known.diet_phase);

  return {
    goal: Math.round(goal / 10) * 10,
    maintenance: Math.round(maintenance),
    bmr: Math.round(bmr),
  };
}
