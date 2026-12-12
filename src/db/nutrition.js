import { NUTRIENT_KEYS } from '../data/nutrition';
import { getDb } from './db';

// Nutrition data access. The tables are created in initDatabase (db.js);
// everything here is stored only on this device, and is backed up by its own
// export (exportNutritionData), separate from the workout export.

const NUTRIENT_COLUMNS = NUTRIENT_KEYS.join(', ');
const NUTRIENT_PLACEHOLDERS = NUTRIENT_KEYS.map(() => '?').join(', ');

function nutrientValues(nutrients) {
  return NUTRIENT_KEYS.map((key) => (Number.isFinite(nutrients?.[key]) ? nutrients[key] : null));
}

// Entries logged on `date` ('YYYY-MM-DD'), grouped meal by meal in the order
// they were added.
export async function getNutritionLog(date) {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT id, meal, food_id, name, amount, unit, ${NUTRIENT_COLUMNS}
     FROM nutrition_log WHERE date = ? ORDER BY meal, entry_order`,
    [date]
  );
}

// nutrients is { kcal, protein, ... } for the amount actually eaten; any
// missing nutrient is stored as unknown (null), not zero.
export async function addNutritionEntry({ date, meal, name, amount, unit, foodId, nutrients }) {
  const db = await getDb();
  const countRow = await db.getFirstAsync(
    `SELECT COUNT(*) AS count FROM nutrition_log WHERE date = ? AND meal = ?`,
    [date, meal]
  );
  await db.runAsync(
    `INSERT INTO nutrition_log
       (date, meal, entry_order, food_id, name, amount, unit, ${NUTRIENT_COLUMNS}, logged_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ${NUTRIENT_PLACEHOLDERS}, ?)`,
    [
      date,
      meal,
      countRow.count,
      foodId ?? null,
      name,
      amount ?? null,
      unit ?? null,
      ...nutrientValues(nutrients),
      new Date().toISOString(),
    ]
  );
}

export async function deleteNutritionEntry(entryId) {
  const db = await getDb();
  await db.runAsync(`DELETE FROM nutrition_log WHERE id = ?`, [entryId]);
}

// The user's saved foods ("My Foods"), alphabetically.
export async function getFoods() {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT id, name, brand, serving_amount, serving_unit, ${NUTRIENT_COLUMNS}
     FROM nutrition_foods ORDER BY name`
  );
}

// Saves a food, or overwrites the saved food with the same name (ignoring
// case). nutrients are for servingAmount of servingUnit. Returns its id.
export async function saveFood({ name, brand, servingAmount, servingUnit, nutrients }) {
  const db = await getDb();
  const updates = ['brand', 'serving_amount', 'serving_unit', ...NUTRIENT_KEYS]
    .map((column) => `${column} = excluded.${column}`)
    .join(', ');
  await db.runAsync(
    `INSERT INTO nutrition_foods
       (name, brand, serving_amount, serving_unit, ${NUTRIENT_COLUMNS}, created_at)
     VALUES (?, ?, ?, ?, ${NUTRIENT_PLACEHOLDERS}, ?)
     ON CONFLICT(name) DO UPDATE SET ${updates}`,
    [name, brand ?? null, servingAmount, servingUnit, ...nutrientValues(nutrients), new Date().toISOString()]
  );
  const row = await db.getFirstAsync(`SELECT id FROM nutrition_foods WHERE name = ?`, [name]);
  return row.id;
}

export async function deleteFood(foodId) {
  const db = await getDb();
  await db.runAsync(`DELETE FROM nutrition_foods WHERE id = ?`, [foodId]);
}

// Everything nutrition-related, for the nutrition backup file.
export async function exportNutritionData() {
  const db = await getDb();
  const foods = await db.getAllAsync(
    `SELECT id, name, brand, serving_amount, serving_unit, ${NUTRIENT_COLUMNS}, created_at
     FROM nutrition_foods ORDER BY id`
  );
  const log = await db.getAllAsync(
    `SELECT date, meal, entry_order, food_id, name, amount, unit, ${NUTRIENT_COLUMNS}, logged_at
     FROM nutrition_log ORDER BY date, meal, entry_order`
  );
  return { foods, log };
}

// Fully replaces local nutrition data with an imported backup. Food ids are
// kept as exported, so each entry's food_id still points at the right food.
// Any bad row aborts the whole import and leaves the current data untouched.
export async function restoreNutritionData({ foods, log }) {
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync(`DELETE FROM nutrition_log`);
    await txn.runAsync(`DELETE FROM nutrition_foods`);
    for (const food of foods) {
      await txn.runAsync(
        `INSERT INTO nutrition_foods
           (id, name, brand, serving_amount, serving_unit, ${NUTRIENT_COLUMNS}, created_at)
         VALUES (?, ?, ?, ?, ?, ${NUTRIENT_PLACEHOLDERS}, ?)`,
        [
          food.id,
          food.name,
          food.brand ?? null,
          food.serving_amount,
          food.serving_unit,
          ...nutrientValues(food),
          food.created_at ?? new Date().toISOString(),
        ]
      );
    }
    for (const entry of log) {
      await txn.runAsync(
        `INSERT INTO nutrition_log
           (date, meal, entry_order, food_id, name, amount, unit, ${NUTRIENT_COLUMNS}, logged_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ${NUTRIENT_PLACEHOLDERS}, ?)`,
        [
          entry.date,
          entry.meal,
          entry.entry_order ?? 0,
          entry.food_id ?? null,
          entry.name,
          entry.amount ?? null,
          entry.unit ?? null,
          ...nutrientValues(entry),
          entry.logged_at ?? new Date().toISOString(),
        ]
      );
    }
  });
}
