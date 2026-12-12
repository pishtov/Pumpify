import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Reanimated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  getAllSessionExercises,
  getProfile,
  getWorkoutBodyPartsInRange,
  restoreSessionExercises,
  saveProfile,
} from '../db/db';
import { exportNutritionData, restoreNutritionData } from '../db/nutrition';
import { BACKUP_KINDS, pickBackupFile, shareBackupFile } from '../utils/backup';
import MacrosScreen from './macrosScreen';
import { BODY_PART_COLORS } from '../data/bodyParts';
import {
  DIET_PHASE_OPTIONS,
  EXPERIENCE_OPTIONS,
  GOAL_OPTIONS,
  SEX_OPTIONS,
  ageFromBirthYear,
  bmi,
  optionLabel,
} from '../data/profile';
import AnimatedButton from '../components/AnimatedButton';
import AnimatedIconButton from '../components/AnimatedIconButton';
import { toDateStr } from '../utils/date';
import EditProfileModal from './editProfileModal';
import WorkoutSessionScreen from './workoutSessionScreen';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

// Builds a real month grid using JS Date math, so weekday alignment and days-
// in-month (including leap years) are always correct — no hardcoded layouts.
function buildMonthGrid(year, month) {
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startOffset = (firstDay.getDay() + 6) % 7; // convert Sunday-start to Monday-start
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// Set of body-part labels -> their key colors, always in legend order so a
// color keeps the same position from day to day.
function bodyPartColorsFor(parts) {
  return BODY_PART_COLORS.filter(({ label }) => parts.has(label)).map(({ color }) => color);
}

// Heatmap geometry: one column per week, one row per weekday (Mon on top).
const HEAT_CELL = 14;
const HEAT_GAP = 3;
const HEAT_STEP = HEAT_CELL + HEAT_GAP;
const MONTH_ABBR = MONTH_NAMES.map((name) => name.slice(0, 3));
const HEAT_WEEKDAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', ''];

// Week columns covering the whole year. The first column starts on the
// Monday on or before Jan 1; days outside the year are null so the grid
// stays rectangular. Also returns where each month's first day falls, for
// the month labels.
function buildYearColumns(year) {
  const jan1 = new Date(year, 0, 1);
  const cursor = new Date(year, 0, 1 - ((jan1.getDay() + 6) % 7));
  const columns = [];
  const monthLabels = [];

  while (cursor.getFullYear() <= year) {
    const week = [];
    for (let i = 0; i < 7; i++) {
      if (cursor.getFullYear() === year) {
        const month = cursor.getMonth();
        const day = cursor.getDate();
        if (day === 1) monthLabels.push({ month, column: columns.length });
        week.push({ dateStr: toDateStr(year, month, day), month, day });
      } else {
        week.push(null);
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    columns.push(week);
  }
  return { columns, monthLabels };
}

// The dots alone, as plain Views. Memoized so it only re-renders when the
// year or the logged data changes, not on scroll-position or layout updates.
const HeatGrid = memo(function HeatGrid({ columns, doneDays, todayStr }) {
  return (
    <View style={styles.heatGrid}>
      {columns.map((week, ci) => (
        <View key={ci} style={styles.heatColumn}>
          {week.map((cell, ri) => {
            if (!cell) return <View key={ri} style={styles.heatCellEmpty} />;
            const colors = doneDays.get(cell.dateStr);
            return (
              <View
                key={ri}
                style={[
                  styles.heatCell,
                  cell.dateStr > todayStr && styles.heatCellFuture,
                  cell.dateStr === todayStr && styles.heatCellToday,
                ]}
              >
                {colors &&
                  (colors.length > 0 ? (
                    colors.map((color) => (
                      <View key={color} style={[styles.heatStripe, { backgroundColor: color }]} />
                    ))
                  ) : (
                    // Workout logged, but no exercise maps to a body part.
                    <View style={[styles.heatStripe, styles.heatStripeUnknown]} />
                  ))}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
});

// GitHub-style year heatmap. Each day is a dot split into equal vertical
// stripes, one per muscle group trained that day, in the key's colors.
function RhythmHeatmap({ onSelectDay }) {
  const today = new Date();
  const todayStr = toDateStr(today.getFullYear(), today.getMonth(), today.getDate());
  const [viewYear, setViewYear] = useState(today.getFullYear());
  // 'YYYY-MM-DD' -> body-part colors trained that day.
  const [doneDays, setDoneDays] = useState(new Map());
  const [viewportWidth, setViewportWidth] = useState(0);
  const scrollRef = useRef(null);

  const { columns, monthLabels } = useMemo(() => buildYearColumns(viewYear), [viewYear]);
  const gridWidth = columns.length * HEAT_STEP - HEAT_GAP;

  useEffect(() => {
    let cancelled = false;
    getWorkoutBodyPartsInRange(`${viewYear}-01-01`, `${viewYear}-12-31`).then((byDate) => {
      if (cancelled) return;
      const days = new Map();
      for (const [date, parts] of Object.entries(byDate)) days.set(date, bodyPartColorsFor(parts));
      setDoneDays(days);
    });
    return () => {
      cancelled = true;
    };
  }, [viewYear]);

  // Open on the current week in the current year, on January otherwise.
  useEffect(() => {
    if (!viewportWidth) return;
    const todayColumn = columns.findIndex((week) => week.some((cell) => cell?.dateStr === todayStr));
    const x =
      todayColumn < 0 ? 0 : Math.max(0, (todayColumn + 3) * HEAT_STEP - viewportWidth);
    scrollRef.current?.scrollTo({ x, animated: false });
  }, [columns, viewportWidth]);

  function handleGridPress(event) {
    const { locationX, locationY } = event.nativeEvent;
    const cell = columns[Math.floor(locationX / HEAT_STEP)]?.[Math.floor(locationY / HEAT_STEP)];
    if (cell && cell.dateStr <= todayStr) onSelectDay(cell.dateStr);
  }

  return (
    <View style={styles.card}>
      <View style={styles.calendarHeaderRow}>
        <View style={styles.monthNavRow}>
          <AnimatedIconButton accessibilityLabel="Previous year" hitSlop={8} onPress={() => setViewYear((y) => y - 1)}>
            <Text style={styles.monthNavArrow}>‹</Text>
          </AnimatedIconButton>
          <Text style={styles.monthTitle}>{viewYear}</Text>
          <AnimatedIconButton accessibilityLabel="Next year" hitSlop={8} onPress={() => setViewYear((y) => y + 1)}>
            <Text style={styles.monthNavArrow}>›</Text>
          </AnimatedIconButton>
        </View>
        <Text style={styles.workoutCount}>{doneDays.size} WORKOUTS</Text>
      </View>

      <View style={styles.heatBody}>
        <View style={styles.heatWeekdayColumn}>
          {HEAT_WEEKDAY_LABELS.map((label, i) => (
            <Text key={i} style={styles.heatWeekdayText}>{label}</Text>
          ))}
        </View>

        <ScrollView
          horizontal
          onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)}
          ref={scrollRef}
          showsHorizontalScrollIndicator={false}
        >
          <View>
            <View style={[styles.heatMonthRow, { width: gridWidth }]}>
              {monthLabels.map(({ month, column }) => (
                <Text key={month} style={[styles.heatMonthText, { left: column * HEAT_STEP }]}>
                  {MONTH_ABBR[month]}
                </Text>
              ))}
            </View>

            {/* One touch handler for the whole grid: hundreds of per-cell
                Pressables made the tab slow to open. The grid itself ignores
                touches, so locationX/Y are always relative to this Pressable. */}
            <Pressable onPress={handleGridPress}>
              <View pointerEvents="none">
                <HeatGrid columns={columns} doneDays={doneDays} todayStr={todayStr} />
              </View>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

function Calendar({ onSelectDay }) {
  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDay, setSelectedDay] = useState(today.getDate());
  // day of month -> body-part colors trained that day, in legend order.
  const [doneDays, setDoneDays] = useState(new Map());

  const isCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();
  const weeks = useMemo(() => buildMonthGrid(viewYear, viewMonth), [viewYear, viewMonth]);

  const isFutureDay = (day) =>
    viewYear > today.getFullYear() ||
    (viewYear === today.getFullYear() && viewMonth > today.getMonth()) ||
    (isCurrentMonth && day > today.getDate());

  const loadMonth = useCallback(async () => {
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const start = toDateStr(viewYear, viewMonth, 1);
    const end = toDateStr(viewYear, viewMonth, daysInMonth);
    const byDate = await getWorkoutBodyPartsInRange(start, end);
    const days = new Map();
    for (const [date, parts] of Object.entries(byDate)) {
      days.set(Number(date.slice(-2)), bodyPartColorsFor(parts));
    }
    setDoneDays(days);
  }, [viewYear, viewMonth]);

  useEffect(() => {
    loadMonth();
  }, [loadMonth]);

  const workoutCount = doneDays.size;

  function changeMonth(delta) {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) { m = 11; y -= 1; }
    if (m > 11) { m = 0; y += 1; }
    setViewMonth(m);
    setViewYear(y);
    setSelectedDay(null);
  }

  function handleDayPress(day) {
    setSelectedDay(day);
    if (isFutureDay(day)) return;
    onSelectDay(toDateStr(viewYear, viewMonth, day));
  }

  return (
    <View style={styles.card}>
      <View style={styles.calendarHeaderRow}>
        <View style={styles.monthNavRow}>
          <AnimatedIconButton accessibilityLabel="Previous month" hitSlop={8} onPress={() => changeMonth(-1)}>
            <Text style={styles.monthNavArrow}>‹</Text>
          </AnimatedIconButton>
          <Text style={styles.monthTitle}>{MONTH_NAMES[viewMonth]} {viewYear}</Text>
          <AnimatedIconButton accessibilityLabel="Next month" hitSlop={8} onPress={() => changeMonth(1)}>
            <Text style={styles.monthNavArrow}>›</Text>
          </AnimatedIconButton>
        </View>
        <Text style={styles.workoutCount}>{workoutCount} WORKOUTS</Text>
      </View>

      <View style={styles.weekdayRow}>
        {WEEKDAYS.map((d, i) => (
          <Text key={i} style={styles.weekdayText}>{d}</Text>
        ))}
      </View>

      {weeks.map((week, wi) => (
        <View key={wi} style={styles.weekRow}>
          {week.map((day, di) => {
            if (!day) return <View key={di} style={styles.dayCell} />;

            const isFuture = isFutureDay(day);
            const isToday = isCurrentMonth && day === today.getDate();
            const done = doneDays.has(day);
            const dotColors = doneDays.get(day) ?? [];
            const isSelected = selectedDay === day;

            return (
              <View key={di} style={styles.dayCell}>
                <Pressable
                  accessibilityLabel={`${MONTH_NAMES[viewMonth]} ${day}`}
                  accessibilityRole="button"
                  onPress={() => handleDayPress(day)}
                  style={[
                    styles.dayPip,
                    done && styles.dayPipDone,
                    isFuture && styles.dayPipFuture,
                    isToday && styles.dayPipToday,
                    isSelected && styles.dayPipSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayText,
                      done ? styles.dayTextDone : isFuture ? styles.dayTextFuture : styles.dayTextRest,
                    ]}
                  >
                    {day}
                  </Text>
                </Pressable>
                {/* One dot per muscle group trained; the row keeps its
                    height on empty days so every week stays aligned. */}
                <View style={styles.dayDotRow}>
                  {dotColors.map((color) => (
                    <View key={color} style={[styles.dayDot, { backgroundColor: color }]} />
                  ))}
                </View>
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const HOME_VIEWS = ['Calendar', 'Rhythm', 'Summary'];
const SEGMENT_PADDING = 4;
const SEGMENT_SLIDE = { duration: 220, easing: Easing.out(Easing.cubic) };

// Segmented switcher above the calendar card. One pill slides between the
// segments rather than each segment toggling its own background.
function HomeViewTabs({ activeView, onSelect }) {
  const [rowWidth, setRowWidth] = useState(0);
  const segmentWidth = rowWidth / HOME_VIEWS.length;
  const activeIndex = HOME_VIEWS.indexOf(activeView);
  const offset = useSharedValue(0);

  useEffect(() => {
    offset.value = withTiming(activeIndex * segmentWidth, SEGMENT_SLIDE);
  }, [activeIndex, segmentWidth]);

  const pillStyle = useAnimatedStyle(() => ({
    width: segmentWidth,
    transform: [{ translateX: offset.value }],
  }));

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(event) => {
        const width = event.nativeEvent.layout.width - SEGMENT_PADDING * 2;
        // Place the pill without animating on first layout.
        if (!rowWidth) offset.value = activeIndex * (width / HOME_VIEWS.length);
        setRowWidth(width);
      }}
      style={styles.segmentRow}
    >
      {rowWidth > 0 && <Reanimated.View pointerEvents="none" style={[styles.segmentPill, pillStyle]} />}
      {HOME_VIEWS.map((view) => {
        const isActive = view === activeView;
        return (
          <Pressable
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            key={view}
            onPress={() => onSelect(view)}
            style={styles.segment}
          >
            <Text style={[styles.segmentText, isActive && styles.segmentTextActive]}>{view}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function BodyPartLegend() {
  return (
    <View style={styles.card}>
      <Text style={styles.legendTitle}>Body Part Key</Text>
      <View style={styles.setPanelDivider} />
      <View style={styles.legendGrid}>
        {BODY_PART_COLORS.map(({ label, color }) => (
          <View key={label} style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: color }]} />
            <Text style={styles.legendLabel}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

// Floating nav bar geometry. The bar hovers NAV_BAR_BOTTOM above the screen
// edge; the scroll content reserves NAV_CLEARANCE so nothing hides under it.
const NAV_BAR_HEIGHT = 74;
const NAV_BAR_PADDING = 6;
const NAV_BAR_BOTTOM = 24;
const NAV_CLEARANCE = NAV_BAR_BOTTOM + NAV_BAR_HEIGHT + 24;

// The indicator pill moves each edge on its own spring. The edge facing the
// destination is stiffer, so it leads, and the far edge catches up: the pill
// stretches toward the new tab and settles back into shape. Both are springs
// from the current value, so a tap mid-flight redirects smoothly.
const EDGE_LEAD = { stiffness: 420, damping: 34, mass: 1 };
const EDGE_TRAIL = { stiffness: 190, damping: 24, mass: 1 };
const INDICATOR_FADE = { duration: 180, easing: Easing.out(Easing.quad) };

// The icon lifts and the label rises in under it as a tab turns active.
const TAB_CONTENT = { duration: 240, easing: Easing.out(Easing.cubic) };
const ICON_LIFT = 9;
const PRESS_RELEASE = { stiffness: 420, damping: 16, mass: 1 };

// One shared pill behind the tabs, so switching moves the same shape instead
// of fading one background out and another in. activeIndex is -1 when no
// tab is active (Profile is open from the header): the pill fades out, and
// fades back in on whichever tab is picked next.
function NavIndicator({ activeIndex, tabWidth }) {
  const left = useSharedValue(0);
  const right = useSharedValue(0);
  const visible = useSharedValue(0);
  const placedIndexRef = useRef(null);
  const hiddenRef = useRef(true);

  useEffect(() => {
    if (!tabWidth) return;

    if (activeIndex < 0) {
      hiddenRef.current = true;
      visible.value = withTiming(0, INDICATOR_FADE);
      return;
    }

    const targetLeft = activeIndex * tabWidth;
    const targetRight = targetLeft + tabWidth;

    // Nothing to fly from (first render, or returning from Profile): appear
    // in place.
    if (hiddenRef.current) {
      hiddenRef.current = false;
      placedIndexRef.current = activeIndex;
      left.value = targetLeft;
      right.value = targetRight;
      visible.value = withTiming(1, INDICATOR_FADE);
      return;
    }

    const movingRight = activeIndex > placedIndexRef.current;
    placedIndexRef.current = activeIndex;
    left.value = withSpring(targetLeft, movingRight ? EDGE_TRAIL : EDGE_LEAD);
    right.value = withSpring(targetRight, movingRight ? EDGE_LEAD : EDGE_TRAIL);
  }, [activeIndex, tabWidth]);

  const animatedStyle = useAnimatedStyle(() => ({
    width: Math.max(0, right.value - left.value),
    opacity: visible.value,
    transform: [{ translateX: left.value }, { scale: 0.85 + 0.15 * visible.value }],
  }));

  return <Reanimated.View pointerEvents="none" style={[styles.navIndicator, animatedStyle]} />;
}

function BottomNav({ activeTab, onSelect }) {
  const [rowWidth, setRowWidth] = useState(0);
  const activeIndex = TABS.findIndex((tab) => tab.label === activeTab);

  return (
    <View pointerEvents="box-none" style={styles.bottomNavWrap}>
      <View style={styles.bottomNav}>
        <View
          onLayout={(event) => setRowWidth(event.nativeEvent.layout.width)}
          style={styles.bottomNavRow}
        >
          <NavIndicator activeIndex={activeIndex} tabWidth={rowWidth / TABS.length} />
          {TABS.map((tab) => (
            <NavTabButton
              isActive={activeTab === tab.label}
              key={tab.label}
              onPress={() => onSelect(tab.label)}
              tab={tab}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

function NavTabButton({ tab, isActive, onPress }) {
  const active = useSharedValue(isActive ? 1 : 0);
  const pressed = useSharedValue(0);

  useEffect(() => {
    active.value = withTiming(isActive ? 1 : 0, TAB_CONTENT);
  }, [isActive]);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - 0.12 * pressed.value }],
  }));
  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -ICON_LIFT * active.value }],
  }));
  const iconOnStyle = useAnimatedStyle(() => ({ opacity: active.value }));
  const iconOffStyle = useAnimatedStyle(() => ({ opacity: 0.7 * (1 - active.value) }));
  const labelStyle = useAnimatedStyle(() => ({
    opacity: active.value,
    transform: [
      { translateY: 8 * (1 - active.value) },
      { scale: 0.8 + 0.2 * active.value },
    ],
  }));

  return (
    <Pressable
      accessibilityLabel={tab.label}
      accessibilityRole="tab"
      accessibilityState={{ selected: isActive }}
      onPress={onPress}
      onPressIn={() => {
        pressed.value = withTiming(1, { duration: 90 });
      }}
      onPressOut={() => {
        pressed.value = withSpring(0, PRESS_RELEASE);
      }}
      style={styles.navTab}
    >
      <Reanimated.View style={[styles.navTabContent, contentStyle]}>
        <Reanimated.View style={[styles.navIconWrap, iconStyle]}>
          <Reanimated.Image
            fadeDuration={0}
            source={tab.iconOff}
            style={[styles.navIcon, iconOffStyle]}
          />
          <Reanimated.Image
            fadeDuration={0}
            source={tab.iconOn}
            style={[styles.navIcon, iconOnStyle]}
          />
        </Reanimated.View>
        <Reanimated.Text numberOfLines={1} style={[styles.navLabel, labelStyle]}>
          {tab.label}
        </Reanimated.Text>
      </Reanimated.View>
    </Pressable>
  );
}

const TABS = [
  {
    label: 'Home',
    iconOn: require('../../assets/icons/house_on.png'),
    iconOff: require('../../assets/icons/house_off.png'),
  },
  {
    label: 'Workouts',
    iconOn: require('../../assets/icons/dumbbell_on.png'),
    iconOff: require('../../assets/icons/dumbbell_off.png'),
  },
  {
    label: 'Progress',
    iconOn: require('../../assets/icons/chart_on.png'),
    iconOff: require('../../assets/icons/chart_off.png'),
  },
  {
    label: 'Macros',
    iconOn: require('../../assets/icons/macros_on.png'),
    iconOff: require('../../assets/icons/macros_off.png'),
  },
];

// TEMPORARY PLACEHOLDER — Workouts/Progress/Macros screens don't exist yet.
function PlaceholderScreen({ label }) {
  return (
    <View style={styles.card}>
      <Text style={styles.placeholderText}>{label}</Text>
    </View>
  );
}

// Rounds for display and drops trailing ".0" (80 → "80", 80.25 → "80.3").
function formatNumber(value) {
  return String(Math.round(value * 10) / 10);
}

function StatTile({ label, value, unit }) {
  return (
    <View style={styles.statTile}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, value == null && styles.statValueEmpty]}>
        {value ?? '—'}
        {value != null && unit ? <Text style={styles.statUnit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

function ProfileStatsCard({ profile, onEdit }) {
  if (!profile) {
    return (
      <View style={styles.card}>
        <Text style={styles.profileSectionTitle}>Your Profile</Text>
        <Text style={styles.profileSectionSubtitle}>
          Add your body stats and training goal. No account needed — it stays on this device
          and is included in your data export.
        </Text>
        <AnimatedButton onPress={onEdit} style={styles.profileButton}>
          <Text style={styles.profileButtonText}>Create profile</Text>
        </AnimatedButton>
      </View>
    );
  }

  const age = ageFromBirthYear(profile.birth_year);
  const bmiValue = bmi(profile.height_cm, profile.weight_kg);
  const tags = [
    optionLabel(SEX_OPTIONS, profile.sex),
    optionLabel(GOAL_OPTIONS, profile.goal),
    optionLabel(EXPERIENCE_OPTIONS, profile.experience),
    optionLabel(DIET_PHASE_OPTIONS, profile.diet_phase),
  ].filter(Boolean);

  return (
    <View style={styles.card}>
      <View style={styles.profileHeaderRow}>
        <Text style={styles.profileName}>{profile.name || 'Your Profile'}</Text>
        <AnimatedIconButton accessibilityLabel="Edit profile" hitSlop={10} onPress={onEdit}>
          <Text style={styles.profileEditText}>Edit</Text>
        </AnimatedIconButton>
      </View>

      {tags.length > 0 && (
        <View style={styles.profileTagRow}>
          {tags.map((tag) => (
            <View key={tag} style={styles.profileTag}>
              <Text style={styles.profileTagText}>{tag}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={styles.statGrid}>
        <StatTile label="Age" value={age} unit="yrs" />
        <StatTile
          label="Height"
          value={profile.height_cm != null ? formatNumber(profile.height_cm) : null}
          unit="cm"
        />
        <StatTile
          label="Weight"
          value={profile.weight_kg != null ? formatNumber(profile.weight_kg) : null}
          unit="kg"
        />
        <StatTile label="BMI" value={bmiValue != null ? formatNumber(bmiValue) : null} />
      </View>
    </View>
  );
}

function ProfileScreen() {
  const [profile, setProfile] = useState(null);
  const [editing, setEditing] = useState(false);

  const loadProfile = useCallback(async () => {
    setProfile(await getProfile());
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  async function handleExport() {
    try {
      const savedTo = await shareBackupFile(
        'workouts',
        {
          kind: BACKUP_KINDS.workouts,
          exportedAt: new Date().toISOString(),
          profile: await getProfile(),
          sessionExercises: await getAllSessionExercises(),
        },
        'Export workout data'
      );
      if (savedTo) Alert.alert('Export ready', `Saved to ${savedTo}`);
    } catch (error) {
      Alert.alert('Export failed', error.message);
    }
  }

  async function handleImport() {
    try {
      const data = await pickBackupFile();
      if (!data) return;

      if (data.kind === BACKUP_KINDS.nutrition) {
        throw new Error('This is a nutrition backup. Use "Import nutrition data" instead.');
      }
      // Older workout backups have no kind, so they're recognized by shape.
      if (!Array.isArray(data.sessionExercises)) {
        throw new Error('This file is not a valid Pumpify workout backup.');
      }

      await restoreSessionExercises(data.sessionExercises);
      // Backups made before profiles existed have no profile key — keep the
      // current profile rather than wiping it.
      if (data.profile) {
        await saveProfile({
          name: data.profile.name,
          sex: data.profile.sex,
          birthYear: data.profile.birth_year,
          heightCm: data.profile.height_cm,
          weightKg: data.profile.weight_kg,
          goal: data.profile.goal,
          experience: data.profile.experience,
          // Backups from before these fields existed don't have them; keep
          // the current values instead of clearing them.
          dietPhase: 'diet_phase' in data.profile ? data.profile.diet_phase : profile?.diet_phase,
          activityLevel:
            'activity_level' in data.profile ? data.profile.activity_level : profile?.activity_level,
        });
        await loadProfile();
      }
      Alert.alert('Import complete', `Restored ${data.sessionExercises.length} logged exercises.`);
    } catch (error) {
      Alert.alert('Import failed', error.message);
    }
  }

  async function handleNutritionExport() {
    try {
      const { foods, log } = await exportNutritionData();
      const savedTo = await shareBackupFile(
        'nutrition',
        { kind: BACKUP_KINDS.nutrition, version: 1, exportedAt: new Date().toISOString(), foods, log },
        'Export nutrition data'
      );
      if (savedTo) Alert.alert('Export ready', `Saved to ${savedTo}`);
    } catch (error) {
      Alert.alert('Export failed', error.message);
    }
  }

  async function handleNutritionImport() {
    try {
      const data = await pickBackupFile();
      if (!data) return;

      if (data.kind !== BACKUP_KINDS.nutrition) {
        throw new Error(
          Array.isArray(data.sessionExercises)
            ? 'This is a workout backup. Use "Import workout data" instead.'
            : 'This file is not a valid Pumpify nutrition backup.'
        );
      }
      if (!Array.isArray(data.foods) || !Array.isArray(data.log)) {
        throw new Error('This nutrition backup is incomplete.');
      }

      Alert.alert(
        'Replace nutrition data?',
        `This replaces your current food log and saved foods with the backup's ${data.log.length} logged items and ${data.foods.length} saved foods.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Replace',
            style: 'destructive',
            onPress: async () => {
              try {
                await restoreNutritionData(data);
                Alert.alert('Import complete', 'Nutrition data restored.');
              } catch (error) {
                Alert.alert('Import failed', error.message);
              }
            },
          },
        ]
      );
    } catch (error) {
      Alert.alert('Import failed', error.message);
    }
  }

  return (
    <>
      <ProfileStatsCard onEdit={() => setEditing(true)} profile={profile} />
      <EditProfileModal
        onClose={() => setEditing(false)}
        onSaved={loadProfile}
        profile={profile}
        visible={editing}
      />
      <View style={styles.card}>
        <Text style={styles.profileSectionTitle}>Workout Backup</Text>
        <Text style={styles.profileSectionSubtitle}>
          Your workouts and profile are stored only on this device. Export them to keep a copy,
          or import a previous workout backup.
        </Text>

        <Pressable onPress={handleExport} style={styles.profileButton}>
          <Text style={styles.profileButtonText}>Export workout data</Text>
        </Pressable>

        <Pressable onPress={handleImport} style={[styles.profileButton, styles.profileButtonSecondary]}>
          <Text style={[styles.profileButtonText, styles.profileButtonTextSecondary]}>
            Import workout data
          </Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.profileSectionTitle}>Nutrition Backup</Text>
        <Text style={styles.profileSectionSubtitle}>
          Your food log and saved foods are stored only on this device, in a backup file of their
          own, separate from your workouts.
        </Text>

        <Pressable onPress={handleNutritionExport} style={styles.profileButton}>
          <Text style={styles.profileButtonText}>Export nutrition data</Text>
        </Pressable>

        <Pressable
          onPress={handleNutritionImport}
          style={[styles.profileButton, styles.profileButtonSecondary]}
        >
          <Text style={[styles.profileButtonText, styles.profileButtonTextSecondary]}>
            Import nutrition data
          </Text>
        </Pressable>
      </View>
    </>
  );
}

export default function HomeScreen() {
  const [activeTab, setActiveTab] = useState('Home');
  const [viewingDate, setViewingDate] = useState(null);
  const [homeView, setHomeView] = useState('Calendar');
  const [visitedViews, setVisitedViews] = useState(() => new Set(['Calendar']));

  function selectHomeView(view) {
    setHomeView(view);
    setVisitedViews((prev) => (prev.has(view) ? prev : new Set(prev).add(view)));
  }

  if (viewingDate) {
    return (
      <WorkoutSessionScreen
        date={viewingDate}
        onBack={() => setViewingDate(null)}
        onChangeDate={setViewingDate}
      />
    );
  }

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <View style={styles.logoBar} />
        <Text style={styles.logoText}>PUMPIFY</Text>
        {/* Profile lives up here instead of in the bottom nav; while it's
            open, no bottom tab is highlighted. */}
        <AnimatedIconButton
          accessibilityLabel="Profile"
          accessibilityRole="button"
          accessibilityState={{ selected: activeTab === 'Profile' }}
          hitSlop={10}
          onPress={() => setActiveTab('Profile')}
          style={[styles.headerProfileButton, activeTab === 'Profile' && styles.headerProfileButtonActive]}
        >
          <Image
            fadeDuration={0}
            source={
              activeTab === 'Profile'
                ? require('../../assets/icons/profile_on.png')
                : require('../../assets/icons/profile_off.png')
            }
            style={styles.headerProfileIcon}
          />
        </AnimatedIconButton>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {activeTab === 'Home' && (
          <>
            <HomeViewTabs activeView={homeView} onSelect={selectHomeView} />
            {/* A view mounts on its first visit and then stays mounted, only
                hidden, so switching back to it doesn't rebuild it. */}
            {visitedViews.has('Calendar') && (
              <View style={homeView !== 'Calendar' && styles.hidden}>
                <Calendar onSelectDay={setViewingDate} />
              </View>
            )}
            {visitedViews.has('Rhythm') && (
              <View style={homeView !== 'Rhythm' && styles.hidden}>
                <RhythmHeatmap onSelectDay={setViewingDate} />
              </View>
            )}
            {/* TEMPORARY PLACEHOLDER — the Summary view doesn't exist yet. */}
            {homeView === 'Summary' && <PlaceholderScreen label={homeView} />}
            {homeView !== 'Summary' && <BodyPartLegend />}
          </>
        )}
        {activeTab === 'Profile' && <ProfileScreen />}
        {activeTab === 'Macros' && <MacrosScreen />}
        {(activeTab === 'Workouts' || activeTab === 'Progress') && (
          <PlaceholderScreen label={activeTab} />
        )}
      </ScrollView>

      {/* Fades content out as it scrolls under the floating nav. */}
      <LinearGradient
        colors={['#0A0A0A00', '#0A0A0AE6']}
        pointerEvents="none"
        style={styles.bottomFade}
      />
      <BottomNav activeTab={activeTab} onSelect={setActiveTab} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#0A0A0A',
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 56,
    paddingHorizontal: 20,
    paddingBottom: 16,
  },

  logoBar: {
    width: 4,
    height: 20,
    borderRadius: 2,
    backgroundColor: '#CFFF3D',
  },

  logoText: {
    flex: 1,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: '#F5F5F5',
  },

  headerProfileButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#161616',
    borderWidth: 1,
    borderColor: '#242424',
  },

  headerProfileButtonActive: {
    backgroundColor: '#2A331A',
    borderColor: '#CFFF3D',
  },

  headerProfileIcon: {
    width: 20,
    height: 20,
    resizeMode: 'contain',
  },

  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: NAV_CLEARANCE,
    gap: 16,
  },

  hidden: {
    display: 'none',
  },

  segmentRow: {
    flexDirection: 'row',
    padding: SEGMENT_PADDING,
    borderRadius: 16,
    backgroundColor: '#161616',
  },

  segmentPill: {
    position: 'absolute',
    top: SEGMENT_PADDING,
    bottom: SEGMENT_PADDING,
    left: SEGMENT_PADDING,
    borderRadius: 12,
    backgroundColor: '#CFFF3D1F',
    borderWidth: 1,
    borderColor: '#CFFF3D47',
  },

  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
  },

  segmentText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#8A8A8A',
  },

  segmentTextActive: {
    color: '#CFFF3D',
  },

  legendTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#CFFF3D',
    marginBottom: 12,
  },

  setPanelDivider: {
    height: 2,
    backgroundColor: '#4747475d',
    marginBottom: 14,
  },

  legendGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: '20%',
  },

  legendDot: {
    width: 12,
    height: 12,
    borderRadius: 5,
  },

  legendLabel: {
    fontSize: 16,
    fontWeight: '600',
    color: '#D0D0D0',
  },

  card: {
    backgroundColor: '#161616',
    borderRadius: 24,
    padding: 16,
  },

  placeholderText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#8A8A8A',
    textAlign: 'center',
    paddingVertical: 40,
  },

  profileSectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#F5F5F5',
    marginBottom: 8,
  },

  profileSectionSubtitle: {
    fontSize: 13,
    color: '#8A8A8A',
    lineHeight: 18,
    marginBottom: 20,
  },

  profileButton: {
    backgroundColor: '#CFFF3D',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 12,
  },

  profileButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0A0A0A',
  },

  profileButtonSecondary: {
    backgroundColor: '#242424',
  },

  profileButtonTextSecondary: {
    color: '#F5F5F5',
  },

  profileHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },

  profileName: {
    flex: 1,
    fontSize: 22,
    fontWeight: '800',
    color: '#F5F5F5',
  },

  profileEditText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#CFFF3D',
  },

  profileTagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },

  profileTag: {
    backgroundColor: '#2A331A',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },

  profileTagText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#CFFF3D',
  },

  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  statTile: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: '#1F1F1F',
    borderRadius: 14,
    padding: 14,
  },

  statLabel: {
    fontSize: 12,
    color: '#8A8A8A',
    marginBottom: 4,
  },

  statValue: {
    fontSize: 22,
    fontWeight: '800',
    color: '#F5F5F5',
  },

  statValueEmpty: {
    color: '#4A4A4A',
  },

  statUnit: {
    fontSize: 13,
    fontWeight: '600',
    color: '#8A8A8A',
  },

  calendarHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },

  monthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },

  monthNavArrow: {
    fontSize: 18,
    color: '#8A8A8A',
    paddingHorizontal: 4,
  },

  monthTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#F5F5F5',
  },

  workoutCount: {
    fontSize: 14,
    fontWeight: '700',
    color: '#CFFF3D',
  },

  weekdayRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },

  weekdayText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14,
    color: '#8A8A8A',
  },

  weekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },

  dayCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },

  dayPip: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#3A3A3A',
  },

  dayPipDone: {
    backgroundColor: '#CFFF3D',
    boxShadow: '0px 0px 6px #CFFF3D',
  },

  dayPipFuture: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#242424',
  },

  dayPipToday: {
    borderWidth: 2,
    borderColor: '#CFFF3D',
  },

  dayPipSelected: {
    borderWidth: 2,
    borderColor: '#F5F5F5',
  },

  heatBody: {
    flexDirection: 'row',
  },

  heatWeekdayColumn: {
    // Starts below the month label row so labels line up with grid rows.
    paddingTop: 18,
    gap: HEAT_GAP,
    marginRight: 6,
  },

  heatWeekdayText: {
    height: HEAT_CELL,
    lineHeight: HEAT_CELL,
    fontSize: 10,
    color: '#8A8A8A',
  },

  heatMonthRow: {
    height: 14,
    marginBottom: 4,
  },

  heatMonthText: {
    position: 'absolute',
    top: 0,
    fontSize: 11,
    fontWeight: '600',
    color: '#8A8A8A',
  },

  heatGrid: {
    flexDirection: 'row',
    gap: HEAT_GAP,
  },

  heatColumn: {
    gap: HEAT_GAP,
  },

  heatCell: {
    width: HEAT_CELL,
    height: HEAT_CELL,
    borderRadius: HEAT_CELL / 2,
    overflow: 'hidden',
    flexDirection: 'row',
    backgroundColor: '#2A2A2A',
  },

  heatCellEmpty: {
    width: HEAT_CELL,
    height: HEAT_CELL,
  },

  heatCellFuture: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#242424',
  },

  heatCellToday: {
    borderWidth: 1.5,
    borderColor: '#CFFF3D',
  },

  heatStripe: {
    flex: 1,
  },

  heatStripeUnknown: {
    backgroundColor: '#CFFF3D',
  },

  dayDotRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 2,
    width: 40,
    minHeight: 5,
    marginTop: 4,
  },

  dayDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },

  dayText: {
    fontSize: 16,
    fontWeight: '700',
  },

  dayTextDone: {
    color: '#0A0A0A',
  },

  dayTextFuture: {
    color: '#8A8A8A',
    fontWeight: '400',
  },

  dayTextRest: {
    color: '#9A9A9A',
  },

  bottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: NAV_CLEARANCE,
  },

  bottomNavWrap: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: NAV_BAR_BOTTOM,
    alignItems: 'center',
  },

  bottomNav: {
    width: '100%',
    maxWidth: 440,
    height: NAV_BAR_HEIGHT,
    padding: NAV_BAR_PADDING,
    borderRadius: NAV_BAR_HEIGHT / 2,
    backgroundColor: '#161616F2',
    borderWidth: 1,
    borderColor: '#2A2A2A',
    boxShadow: '0px 12px 32px rgba(0, 0, 0, 0.6)',
  },

  bottomNavRow: {
    flex: 1,
    flexDirection: 'row',
  },

  navIndicator: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: (NAV_BAR_HEIGHT - NAV_BAR_PADDING * 2) / 2,
    backgroundColor: '#CFFF3D1F',
    borderWidth: 1,
    borderColor: '#CFFF3D47',
  },

  navTab: {
    flex: 1,
  },

  navTabContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  navIconWrap: {
    width: 22,
    height: 22,
  },

  navIcon: {
    position: 'absolute',
    width: 22,
    height: 22,
    resizeMode: 'contain',
  },

  navLabel: {
    position: 'absolute',
    bottom: 6,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
    color: '#CFFF3D',
  },
});