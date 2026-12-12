import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import AnimatedButton from '../components/AnimatedButton';
import AnimatedIconButton from '../components/AnimatedIconButton';
import { MEALS, NUTRIENTS, formatAmount } from '../data/nutrition';
import { calorieGoal } from '../data/calories';
import { DIET_PHASE_OPTIONS, optionLabel } from '../data/profile';
import { getProfile } from '../db/db';
import { deleteNutritionEntry, getNutritionLog } from '../db/nutrition';
import { formatDateHeading, shiftDateStr, todayDateStr } from '../utils/date';
import AddFoodEntryModal from './addFoodEntryModal';

const MACROS = NUTRIENTS.filter(({ core, key }) => core && key !== 'kcal');

// Sums each nutrient over entries. A nutrient no entry recorded stays null
// ("unknown") rather than showing a misleading 0.
function sumNutrients(entries) {
  const totals = {};
  for (const { key } of NUTRIENTS) {
    const known = entries.filter((entry) => entry[key] != null);
    totals[key] = known.length ? known.reduce((sum, entry) => sum + entry[key], 0) : null;
  }
  return totals;
}

// Calories eaten on the left, the profile-based daily goal on the right.
function DaySummary({ kcal, profile }) {
  const goal = calorieGoal(profile);
  const phase = optionLabel(DIET_PHASE_OPTIONS, profile?.diet_phase);

  return (
    <View style={[styles.card, styles.summaryRow]}>
      <View>
        <Text style={styles.kcalLabel}>Eaten</Text>
        <Text style={styles.kcalValue}>
          {Math.round(kcal ?? 0).toLocaleString()}
          <Text style={styles.kcalUnit}> kcal</Text>
        </Text>
      </View>

      {goal.goal != null ? (
        <View style={styles.goalColumn}>
          <Text style={styles.kcalLabel}>Daily goal</Text>
          <Text style={styles.goalValue}>
            ~{goal.goal.toLocaleString()}
            <Text style={styles.kcalUnit}> kcal</Text>
          </Text>
          <Text style={styles.goalCaption}>
            {phase} · maintenance {goal.maintenance.toLocaleString()}
          </Text>
        </View>
      ) : (
        <View style={[styles.goalColumn, styles.goalMissing]}>
          <Text style={styles.kcalLabel}>Daily goal</Text>
          <Text style={styles.goalMissingText}>
            Add your {goal.missing.join(', ')} in Profile to see it.
          </Text>
        </View>
      )}
    </View>
  );
}

function EntryRow({ entry, onDelete }) {
  const amount = entry.amount != null ? `${formatAmount(entry.amount)} ${entry.unit ?? ''}`.trim() : null;
  const macros = MACROS.filter(({ key }) => entry[key] != null)
    .map(({ key, label }) => `${label[0]} ${formatAmount(entry[key])}`)
    .join(' · ');
  const subtitle = [amount, macros].filter(Boolean).join('  ·  ');

  return (
    <Pressable
      accessibilityHint="Long press to delete"
      delayLongPress={350}
      onLongPress={onDelete}
      style={styles.entryRow}
    >
      <View style={styles.entryText}>
        <Text numberOfLines={1} style={styles.entryName}>{entry.name}</Text>
        {subtitle ? <Text numberOfLines={1} style={styles.entrySubtitle}>{subtitle}</Text> : null}
      </View>
      <Text style={styles.entryKcal}>{entry.kcal != null ? formatAmount(entry.kcal) : '—'}</Text>
    </Pressable>
  );
}

function MealCard({ meal, entries, onAdd, onDeleteEntry }) {
  const kcal = sumNutrients(entries).kcal;

  return (
    <View style={styles.card}>
      <View style={styles.mealHeader}>
        <Text style={styles.mealTitle}>{meal.label}</Text>
        {entries.length > 0 && (
          <Text style={styles.mealKcal}>{kcal == null ? '—' : formatAmount(kcal)} kcal</Text>
        )}
      </View>

      {entries.map((entry) => (
        <EntryRow entry={entry} key={entry.id} onDelete={() => onDeleteEntry(entry)} />
      ))}

      <AnimatedButton onPress={onAdd} style={styles.addButton}>
        <Text style={styles.addButtonText}>+ Add food</Text>
      </AnimatedButton>
    </View>
  );
}

export default function MacrosScreen() {
  const today = todayDateStr();
  const [date, setDate] = useState(today);
  const [entries, setEntries] = useState([]);
  const [addingMeal, setAddingMeal] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [profile, setProfile] = useState(null);

  // The tab remounts whenever it's opened, so profile edits made on the
  // Profile screen are picked up here.
  useEffect(() => {
    getProfile().then(setProfile);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getNutritionLog(date).then((rows) => {
      if (!cancelled) setEntries(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [date, reloadKey]);

  const reload = () => setReloadKey((key) => key + 1);
  const canGoNext = date < today;

  function confirmDelete(entry) {
    Alert.alert('Remove food?', `Remove "${entry.name}" from this day?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await deleteNutritionEntry(entry.id);
          reload();
        },
      },
    ]);
  }

  return (
    <>
      <View style={styles.dateNav}>
        <AnimatedIconButton accessibilityLabel="Previous day" hitSlop={10} onPress={() => setDate(shiftDateStr(date, -1))}>
          <Text style={styles.dateArrow}>‹</Text>
        </AnimatedIconButton>
        <View style={styles.dateBox}>
          <Text style={styles.dateLabel}>{date === today ? 'Today' : formatDateHeading(date)}</Text>
        </View>
        <AnimatedIconButton
          accessibilityLabel="Next day"
          disabled={!canGoNext}
          hitSlop={10}
          onPress={() => setDate(shiftDateStr(date, 1))}
        >
          <Text style={[styles.dateArrow, !canGoNext && styles.dateArrowDisabled]}>›</Text>
        </AnimatedIconButton>
      </View>

      <DaySummary kcal={sumNutrients(entries).kcal} profile={profile} />

      {MEALS.map((meal) => (
        <MealCard
          entries={entries.filter((entry) => entry.meal === meal.key)}
          key={meal.key}
          meal={meal}
          onAdd={() => setAddingMeal(meal.key)}
          onDeleteEntry={confirmDelete}
        />
      ))}

      <Text style={styles.hint}>Long press a food to remove it. Stored only on this device.</Text>

      <AddFoodEntryModal
        date={date}
        initialMeal={addingMeal}
        onAdded={reload}
        onClose={() => setAddingMeal(null)}
        visible={addingMeal != null}
      />
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#161616',
    borderRadius: 24,
    padding: 16,
  },

  dateNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 50,
  },

  dateBox: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: '#161616',
    borderRadius: 24,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },

  dateArrow: {
    fontSize: 30,
    color: '#8A8A8A',
    paddingHorizontal: 6,
  },

  dateArrowDisabled: {
    color: '#2F2F2F',
  },

  dateLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: '#F5F5F5',
  },

  kcalLabel: {
    fontSize: 13,
    color: '#8A8A8A',
  },

  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 16,
  },

  kcalValue: {
    fontSize: 32,
    fontWeight: '800',
    color: '#CFFF3D',
  },

  kcalUnit: {
    fontSize: 14,
    fontWeight: '600',
    color: '#8A8A8A',
  },

  goalColumn: {
    alignItems: 'flex-end',
  },

  goalValue: {
    fontSize: 32,
    fontWeight: '800',
    color: '#F5F5F5',
  },

  goalCaption: {
    fontSize: 12,
    color: '#8A8A8A',
    marginTop: 2,
  },

  goalMissing: {
    flex: 1,
  },

  goalMissingText: {
    fontSize: 13,
    color: '#B0B0B0',
    textAlign: 'right',
    marginTop: 6,
  },

  mealHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },

  mealTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#F5F5F5',
  },

  mealKcal: {
    fontSize: 14,
    fontWeight: '700',
    color: '#CFFF3D',
  },

  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#222222',
  },

  entryText: {
    flex: 1,
    marginRight: 12,
  },

  entryName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#E5E5E5',
  },

  entrySubtitle: {
    fontSize: 12,
    color: '#8A8A8A',
    marginTop: 2,
  },

  entryKcal: {
    fontSize: 15,
    fontWeight: '700',
    color: '#F5F5F5',
  },

  addButton: {
    backgroundColor: '#242424',
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 12,
  },

  addButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#CFFF3D',
  },

  hint: {
    fontSize: 12,
    color: '#8a8a8aa1',
    textAlign: 'center',
  },
});
