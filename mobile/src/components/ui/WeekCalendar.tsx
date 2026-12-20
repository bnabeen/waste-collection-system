import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radii, spacing } from '@/theme/theme';

import { AppText } from './AppText';
import { Card } from './Card';

type Props = {
  monthLabel: string;
  weekdays: readonly string[];
  days: readonly number[];
  selected: number;
  markedDays?: readonly number[];
  onSelect: (day: number) => void;
};

/** Week calendar card (Figma Resident / Schedule 1:168). Marked days have a collection. */
export function WeekCalendar({ monthLabel, weekdays, days, selected, markedDays = [], onSelect }: Props) {
  return (
    <Card style={styles.card}>
      <AppText variant="section" accessibilityRole="header">
        {monthLabel}
      </AppText>
      <View style={styles.row}>
        {weekdays.map((d, i) => (
          <View key={i} style={styles.cell}>
            <AppText variant="weekday">{d}</AppText>
          </View>
        ))}
      </View>
      <View style={styles.row}>
        {days.map((day) => {
          const isSelected = day === selected;
          const marked = markedDays.includes(day);
          return (
            <View key={day} style={styles.cell}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${day}${marked ? ', collection day' : ''}`}
                hitSlop={8}
                onPress={() => onSelect(day)}
                style={[styles.day, isSelected && styles.daySelected]}>
                <AppText variant="day" color={isSelected ? colors.onPrimary : colors.text}>
                  {day}
                </AppText>
              </Pressable>
              {marked && !isSelected ? <View style={styles.dot} /> : <View style={styles.dotSpace} />}
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  cell: { width: 30, alignItems: 'center', gap: 3 },
  day: { minWidth: 21, minHeight: 29, paddingHorizontal: 4, borderRadius: 6, backgroundColor: colors.dayCell, alignItems: 'center', justifyContent: 'center' },
  daySelected: { backgroundColor: colors.primary },
  dot: { width: 4, height: 4, borderRadius: radii.pill, backgroundColor: colors.primary },
  dotSpace: { height: 4 },
});
