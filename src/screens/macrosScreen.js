import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import AnimatedButton from '../components/AnimatedButton';
import AnimatedIconButton from '../components/AnimatedIconButton';
import { MEALS, NUTRIENTS, formatAmount } from '../data/nutrition';
import { deleteNutritionEntry, getNutritionLog } from '../db/nutrition';
import { formatDateHeading, shiftDateStr, todayDateStr } from '../utils/date';
import AddFoodEntryModal from './addFoodEntryModal';

const CORE_NUTRIENTS = NUTRIENTS.filter(({ core }) => core);
const MACROS = CORE_NUTRIENTS.filter(({ key }) => key !== 'kcal');
const DETAIL_NUTRIENTS = NUTRIENTS.filter(({ core }) => !core);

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

function formatNutrient(value, unit) {
  return value == null ? '—' : `${formatAmount(value)}${unit === 'kcal' ? '' : ` ${unit}`}`;
}

function DaySummary({ totals }) {
  const [showDetails, setShowDetails] = useState(false);

  return (
    <View style={styles.card}>
      <Text style={styles.kcalLabel}>Calories</Text>
      <Text style={styles.kcalValue}>
        {totals.kcal == null ? '0' : formatAmount(totals.kcal)}
        <Text style={styles.kcalUnit}> kcal</Text>
      </Text>

      <View style={styles.macroRow}>
        {MACROS.map(({ key, label, unit }) => (
          <View key={key} style={styles.macroTile}>
            <Text style={styles.macroLabel}>{label}</Text>
            <Text style={styles.macroValue}>{formatNutrient(totals[key], unit)}</Text>
          </View>
        ))}
      </View>

      <Pressable hitSlop={8} onPress={() => setShowDetails((value) => !value)}>
        <Text style={styles.detailsToggle}>{showDetails ? 'Hide details ▴' : 'More nutrients ▾'}</Text>
      </Pressable>
      {showDetails &&
        DETAIL_NUTRIENTS.map(({ key, label, unit }) => (
          <View key={key} style={styles.detailRow}>
            <Text style={styles.detailLabel}>{label}</Text>
            <Text style={styles.detailValue}>{formatNutrient(totals[key], unit)}</Text>
          </View>
        ))}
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
        <Text style={styles.dateLabel}>{date === today ? 'Today' : formatDateHeading(date)}</Text>
        <AnimatedIconButton
          accessibilityLabel="Next day"
          disabled={!canGoNext}
          hitSlop={10}
          onPress={() => setDate(shiftDateStr(date, 1))}
        >
          <Text style={[styles.dateArrow, !canGoNext && styles.dateArrowDisabled]}>›</Text>
        </AnimatedIconButton>
      </View>

      <DaySummary totals={sumNutrients(entries)} />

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
    justifyContent: 'space-between',
    backgroundColor: '#161616',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },

  dateArrow: {
    fontSize: 22,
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

  kcalValue: {
    fontSize: 36,
    fontWeight: '800',
    color: '#CFFF3D',
    marginBottom: 14,
  },

  kcalUnit: {
    fontSize: 15,
    fontWeight: '600',
    color: '#8A8A8A',
  },

  macroRow: {
    flexDirection: 'row',
    gap: 8,
  },

  macroTile: {
    flex: 1,
    backgroundColor: '#1F1F1F',
    borderRadius: 14,
    padding: 12,
  },

  macroLabel: {
    fontSize: 12,
    color: '#8A8A8A',
    marginBottom: 4,
  },

  macroValue: {
    fontSize: 17,
    fontWeight: '800',
    color: '#F5F5F5',
  },

  detailsToggle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#CFFF3D',
    marginTop: 14,
  },

  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#222222',
  },

  detailLabel: {
    fontSize: 14,
    color: '#B0B0B0',
  },

  detailValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#F5F5F5',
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
