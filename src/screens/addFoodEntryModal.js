import { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AnimatedButton from '../components/AnimatedButton';
import AnimatedIconButton from '../components/AnimatedIconButton';
import { AMOUNT_UNITS, MEALS, NUTRIENTS, defaultMealForNow, formatAmount } from '../data/nutrition';
import { addNutritionEntry, getFoods, saveFood } from '../db/nutrition';

const CORE_NUTRIENTS = NUTRIENTS.filter(({ core }) => core);
const DETAIL_NUTRIENTS = NUTRIENTS.filter(({ core }) => !core);

function emptyNutrientText() {
  return Object.fromEntries(NUTRIENTS.map(({ key }) => [key, '']));
}

function initialForm(meal) {
  return {
    meal: meal ?? defaultMealForNow(),
    name: '',
    amount: '',
    unit: 'g',
    nutrients: emptyNutrientText(),
    // The saved food this entry was picked from. While set, changing the
    // amount rescales every nutrient from the food's serving.
    baseFood: null,
    saveToFoods: false,
  };
}

// Blank → null, a number ≥ 0 → that number, anything else → undefined.
function parseNumber(text) {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

function scaledNutrientText(food, amount) {
  const factor = food.serving_amount > 0 ? amount / food.serving_amount : 1;
  return Object.fromEntries(
    NUTRIENTS.map(({ key }) => [key, food[key] == null ? '' : formatAmount(food[key] * factor)])
  );
}

function Chips({ options, selected, onSelect }) {
  return (
    <View style={styles.chipGrid}>
      {options.map(({ key, label }) => {
        const isActive = selected === key;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
            key={key}
            onPress={() => onSelect(key)}
            style={[styles.chip, isActive && styles.chipActive]}
          >
            <Text style={[styles.chipText, isActive && styles.chipTextActive]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function NutrientInput({ nutrient, value, invalid, onChangeText }) {
  return (
    <View style={styles.nutrientField}>
      <Text style={styles.fieldLabel}>{nutrient.label}</Text>
      <View style={[styles.inputRow, invalid && styles.inputRowInvalid]}>
        <TextInput
          keyboardType="decimal-pad"
          onChangeText={onChangeText}
          placeholder="—"
          placeholderTextColor="#6A6A6A"
          style={styles.input}
          value={value}
        />
        <Text style={styles.inputUnit}>{nutrient.unit}</Text>
      </View>
    </View>
  );
}

export default function AddFoodEntryModal({ date, initialMeal, onAdded, onClose, visible }) {
  const [form, setForm] = useState(() => initialForm(initialMeal));
  const [foods, setFoods] = useState([]);
  const [showMore, setShowMore] = useState(false);
  const [saving, setSaving] = useState(false);

  // Fresh form and an up-to-date food list every time the modal opens.
  useEffect(() => {
    if (!visible) return;
    setForm(initialForm(initialMeal));
    setShowMore(false);
    getFoods().then(setFoods);
  }, [visible, initialMeal]);

  function update(changes) {
    setForm((prev) => ({ ...prev, ...changes }));
  }

  function pickFood(food) {
    update({
      name: food.name,
      amount: formatAmount(food.serving_amount),
      unit: food.serving_unit,
      nutrients: scaledNutrientText(food, food.serving_amount || 1),
      baseFood: food,
      saveToFoods: false,
    });
    if (DETAIL_NUTRIENTS.some(({ key }) => food[key] != null)) setShowMore(true);
  }

  function changeAmount(text) {
    const amount = parseNumber(text);
    const { baseFood } = form;
    if (baseFood && baseFood.serving_amount > 0 && amount != null) {
      update({ amount: text, nutrients: scaledNutrientText(baseFood, amount) });
    } else {
      update({ amount: text });
    }
  }

  // Typing a nutrient, name or unit by hand means it's no longer exactly the
  // saved food, so stop rescaling from it.
  function changeNutrient(key, text) {
    update({ nutrients: { ...form.nutrients, [key]: text }, baseFood: null });
  }

  const nameQuery = form.name.trim().toLowerCase();
  const matchingFoods = form.baseFood
    ? []
    : foods.filter((food) => food.name.toLowerCase().includes(nameQuery)).slice(0, 12);

  const amount = parseNumber(form.amount);
  const nutrients = Object.fromEntries(
    NUTRIENTS.map(({ key }) => [key, parseNumber(form.nutrients[key])])
  );

  const errors = [];
  if (amount === undefined || amount === 0) errors.push('Amount must be a number above 0.');
  if (NUTRIENTS.some(({ key }) => nutrients[key] === undefined)) {
    errors.push('Nutrients must be numbers of 0 or more.');
  }
  if (form.saveToFoods && amount == null) errors.push('Enter an amount to save this as a food.');
  const canSave =
    form.name.trim() !== '' && nutrients.kcal != null && errors.length === 0 && !saving;

  async function handleSave() {
    if (!canSave) return;
    setSaving(true);
    try {
      const name = form.name.trim();
      let foodId = form.baseFood?.id ?? null;
      if (form.saveToFoods) {
        foodId = await saveFood({
          name,
          servingAmount: amount,
          servingUnit: form.unit,
          nutrients,
        });
      }
      await addNutritionEntry({
        date,
        meal: form.meal,
        name,
        amount,
        unit: amount != null ? form.unit : null,
        foodId,
        nutrients,
      });
      onAdded?.();
      onClose();
    } catch (error) {
      Alert.alert('Could not add food', error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal animationType="none" onRequestClose={onClose} transparent visible={visible}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.overlay}
      >
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Add Food</Text>
            <AnimatedIconButton accessibilityLabel="Close" hitSlop={10} onPress={onClose}>
              <Text style={styles.closeIcon}>✕</Text>
            </AnimatedIconButton>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <Text style={styles.sectionLabel}>Meal</Text>
            <Chips onSelect={(meal) => update({ meal })} options={MEALS} selected={form.meal} />

            <Text style={[styles.sectionLabel, styles.sectionLabelSpaced]}>Food</Text>
            <TextInput
              onChangeText={(name) => update({ name, baseFood: null })}
              placeholder="e.g. Chicken breast"
              placeholderTextColor="#6A6A6A"
              style={styles.nameInput}
              value={form.name}
            />
            {matchingFoods.length > 0 && (
              <>
                <Text style={styles.myFoodsLabel}>My Foods</Text>
                <ScrollView
                  contentContainerStyle={styles.foodChipRow}
                  horizontal
                  keyboardShouldPersistTaps="handled"
                  showsHorizontalScrollIndicator={false}
                >
                  {matchingFoods.map((food) => (
                    <Pressable key={food.id} onPress={() => pickFood(food)} style={styles.foodChip}>
                      <Text style={styles.foodChipName}>{food.name}</Text>
                      <Text style={styles.foodChipServing}>
                        {formatAmount(food.serving_amount)} {food.serving_unit}
                        {food.kcal != null ? ` · ${formatAmount(food.kcal)} kcal` : ''}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </>
            )}

            <Text style={[styles.sectionLabel, styles.sectionLabelSpaced]}>Amount</Text>
            <View style={styles.amountRow}>
              <View style={[styles.inputRow, styles.amountInput, amount === undefined && styles.inputRowInvalid]}>
                <TextInput
                  keyboardType="decimal-pad"
                  onChangeText={changeAmount}
                  placeholder="Optional"
                  placeholderTextColor="#6A6A6A"
                  style={styles.input}
                  value={form.amount}
                />
              </View>
              <Chips
                onSelect={(unit) => update({ unit, baseFood: null })}
                options={AMOUNT_UNITS}
                selected={form.unit}
              />
            </View>

            <Text style={[styles.sectionLabel, styles.sectionLabelSpaced]}>
              Nutrition {form.amount.trim() ? 'for this amount' : ''}
            </Text>
            <View style={styles.nutrientGrid}>
              {[...CORE_NUTRIENTS, ...(showMore ? DETAIL_NUTRIENTS : [])].map((nutrient) => (
                <NutrientInput
                  invalid={nutrients[nutrient.key] === undefined}
                  key={nutrient.key}
                  nutrient={nutrient}
                  onChangeText={(text) => changeNutrient(nutrient.key, text)}
                  value={form.nutrients[nutrient.key]}
                />
              ))}
            </View>
            <Pressable hitSlop={8} onPress={() => setShowMore((value) => !value)}>
              <Text style={styles.moreToggle}>{showMore ? 'Fewer nutrients ▴' : 'More nutrients ▾'}</Text>
            </Pressable>

            {errors.map((error) => (
              <Text key={error} style={styles.errorText}>{error}</Text>
            ))}

            {!form.baseFood && (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: form.saveToFoods }}
                onPress={() => update({ saveToFoods: !form.saveToFoods })}
                style={styles.saveFoodRow}
              >
                <View style={[styles.checkbox, form.saveToFoods && styles.checkboxOn]}>
                  {form.saveToFoods && <Text style={styles.checkboxTick}>✓</Text>}
                </View>
                <Text style={styles.saveFoodText}>Save to My Foods for next time</Text>
              </Pressable>
            )}

            <Text style={styles.hint}>
              Name and calories are required; everything else is optional. Stored only on this device.
            </Text>
          </ScrollView>

          <AnimatedButton
            disabled={!canSave}
            onPress={handleSave}
            style={[styles.saveButton, !canSave && styles.saveButtonDisabled]}
          >
            <Text style={[styles.saveButtonText, !canSave && styles.saveButtonTextDisabled]}>
              {saving ? 'Adding...' : 'Add Food'}
            </Text>
          </AnimatedButton>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: '#000000B0',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 48,
  },

  card: {
    backgroundColor: '#161616',
    borderRadius: 24,
    padding: 20,
    maxHeight: '100%',
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },

  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#F5F5F5',
  },

  closeIcon: {
    fontSize: 18,
    color: '#8A8A8A',
  },

  sectionLabel: {
    fontSize: 16,
    color: '#8A8A8A',
    marginBottom: 10,
  },

  sectionLabelSpaced: {
    marginTop: 18,
  },

  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  chip: {
    backgroundColor: '#1F1F1F',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },

  chipActive: {
    backgroundColor: '#2A331A',
    borderColor: '#CFFF3D',
  },

  chipText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#D0D0D0',
  },

  chipTextActive: {
    color: '#CFFF3D',
  },

  nameInput: {
    backgroundColor: '#1F1F1F',
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    fontSize: 15,
    color: '#F5F5F5',
  },

  myFoodsLabel: {
    fontSize: 12,
    color: '#8A8A8A',
    marginTop: 12,
    marginBottom: 8,
  },

  foodChipRow: {
    gap: 8,
  },

  foodChip: {
    backgroundColor: '#1F1F1F',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },

  foodChipName: {
    fontSize: 14,
    fontWeight: '700',
    color: '#E5E5E5',
  },

  foodChipServing: {
    fontSize: 11,
    color: '#8A8A8A',
    marginTop: 2,
  },

  amountRow: {
    gap: 10,
  },

  amountInput: {
    alignSelf: 'stretch',
  },

  nutrientGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  nutrientField: {
    flexBasis: '47%',
    flexGrow: 1,
  },

  fieldLabel: {
    fontSize: 12,
    color: '#8A8A8A',
    marginBottom: 6,
  },

  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1F1F1F',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },

  inputRowInvalid: {
    borderColor: '#FF6B5B',
  },

  input: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 14,
    color: '#F5F5F5',
  },

  inputUnit: {
    fontSize: 12,
    color: '#6A6A6A',
    marginLeft: 4,
  },

  moreToggle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#CFFF3D',
    marginTop: 12,
  },

  errorText: {
    fontSize: 12,
    color: '#FF6B5B',
    marginTop: 8,
  },

  saveFoodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
  },

  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#4A4A4A',
    alignItems: 'center',
    justifyContent: 'center',
  },

  checkboxOn: {
    backgroundColor: '#CFFF3D',
    borderColor: '#CFFF3D',
  },

  checkboxTick: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0A0A0A',
  },

  saveFoodText: {
    fontSize: 14,
    color: '#D0D0D0',
  },

  hint: {
    fontSize: 12,
    color: '#8a8a8aa1',
    marginTop: 18,
  },

  saveButton: {
    backgroundColor: '#CFFF3D',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 16,
  },

  saveButtonDisabled: {
    backgroundColor: '#2A2A2A',
  },

  saveButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0A0A0A',
  },

  saveButtonTextDisabled: {
    color: '#6A6A6A',
  },
});
