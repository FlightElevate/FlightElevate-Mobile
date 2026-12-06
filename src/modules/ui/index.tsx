import { createContext, useContext, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { GlassContainer, GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from './colors';

export { useColors } from './colors';
export { SettingsButton } from './SettingsButton';
export { SelectField, type SelectGroup, type SelectOption } from './SelectField';

/**
 * A scrolling page with app spacing. Large touch targets throughout: pilots use this in the cockpit.
 * `actions` go in a bar fixed at the bottom of the screen, aligned right for one-handed reach;
 * put the main action last so it sits furthest right. `edgeToEdge` adds the phone's bottom safe
 * area (screens that are not above the tab bar: modals, login).
 * On iPhone the native tab bar floats over the bottom of the screen, so on tab screens the bar is
 * lifted to sit just above it (otherwise the buttons end up hidden behind the tab bar). The bottom
 * safe area on a tab screen already includes the tab bar, so that is the whole lift. There the
 * actions float over the page in a Liquid Glass panel lined up with the tab bar (a solid panel
 * before iOS 26), pointing at the screen's own `tab`; the list scrolls on underneath it.
 * Android lays the tab bar out below the screen, and iPad uses our own BottomTabBar, so neither needs this.
 */
/** True inside the floating glass actions: secondary buttons drop their fill and sit on the glass. */
const OnGlass = createContext(false);

/** Extra scroll room on iPhone tab screens so the last item can move above the floating actions. */
const FLOAT_SPACE = 72;

export function Screen({
  children,
  refreshControl,
  actions,
  edgeToEdge,
  tab,
}: {
  children: ReactNode;
  refreshControl?: React.ComponentProps<typeof ScrollView>['refreshControl'];
  actions?: ReactNode;
  edgeToEdge?: boolean;
  /** Tab screens: which tab this is (0 Dashboard, 1 Logbook, 2 Aircraft, 3 Map). On iPhone the
   *  floating actions point down at it, so they read as opened from that tab. */
  tab?: number;
}) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { bottom } = insets;
  const aboveTabBar = !edgeToEdge && Platform.OS === 'ios' && !Platform.isPad;
  // Where the tab bar is a column down one side (iPhone Duo, some window sizes), iOS reports it as
  // a left or right safe area. Then the page keeps clear of it, and the actions sit in the bottom
  // corner beside it with no point (there is no tab below them to point at). A notch in landscape
  // gives equal insets on both sides, so it doesn't count.
  const sideTabs = Math.abs(insets.left - insets.right) > 20;
  const glass = aboveTabBar && isLiquidGlassAvailable(); // iOS 26+: Apple's Liquid Glass, like the tab bar
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light'; // follows the phone's Light/Dark setting
  // The panel is only as wide as its buttons, centred over this screen's tab and kept inside the
  // tab bar's edges. It stays hidden until measured so it doesn't jump into place.
  const { width: screenW } = useWindowDimensions();
  const [panelW, setPanelW] = useState(0);
  const barW = screenW - 40; // the floating tab bar is inset 20 each side
  const tabX = tab !== undefined ? (barW * (tab + 0.5)) / 4 : barW / 2;
  const panelPlace = sideTabs
    ? { alignSelf: 'flex-end' as const, opacity: panelW ? 1 : 0 }
    : {
        marginLeft: panelW ? Math.min(Math.max(tabX - panelW / 2, 0), barW - panelW) : 0,
        opacity: panelW ? 1 : 0,
      };
  const pointAtTab = tab !== undefined && !sideTabs;
  const sidePad = sideTabs ? { paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right } : null;
  const measure = (e: { nativeEvent: { layout: { width: number } } }) => setPanelW(e.nativeEvent.layout.width);
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.screen, sidePad, actions && aboveTabBar ? { paddingBottom: 48 + FLOAT_SPACE } : null]}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}>
        {children}
      </ScrollView>
      {actions && aboveTabBar ? (
        // iPhone tab screens: actions float over the page (the list stays visible underneath),
        // just above the tab bar and lined up with it, with a small point aimed at this screen's tab.
        <View pointerEvents="box-none" style={[styles.floatWrap, { bottom: bottom + 8 }, sideTabs ? { left: 16 + insets.left, right: 12 + insets.right } : null]}>
          {glass ? (
            <GlassContainer pointerEvents="box-none" spacing={12} style={styles.floatGlassGroup}>
              <GlassView glassEffectStyle="regular" colorScheme={scheme} onLayout={measure} style={[styles.floatPanel, panelPlace]}>
                <OnGlass.Provider value>{actions}</OnGlass.Provider>
              </GlassView>
              {pointAtTab ? (
                <GlassView glassEffectStyle="regular" colorScheme={scheme} style={[styles.floatPointer, { left: tabX }]} />
              ) : null}
            </GlassContainer>
          ) : (
            <>
              <View onLayout={measure} style={[styles.floatPanel, styles.floatSolid, panelPlace, { backgroundColor: c.card, borderColor: c.border }]}>
                {actions}
              </View>
              {pointAtTab ? (
                <View
                  style={[
                    styles.floatPointer,
                    styles.floatPointerSolid,
                    { left: tabX, backgroundColor: c.card, borderColor: c.border },
                  ]}
                />
              ) : null}
            </>
          )}
        </View>
      ) : actions ? (
        <View
          style={[
            styles.actionBar,
            { backgroundColor: c.card, borderTopColor: c.border, paddingBottom: 10 + (edgeToEdge ? bottom : 0) },
          ]}>
          {actions}
        </View>
      ) : null}
    </View>
  );
}

export function Title({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const c = useColors();
  return (
    <View style={styles.titleRow}>
      <Text style={[styles.title, { color: c.text, flex: 1 }]}>{children}</Text>
      {right}
    </View>
  );
}

export function Heading({ children }: { children: ReactNode }) {
  const c = useColors();
  return <Text style={[styles.heading, { color: c.muted }]}>{children}</Text>;
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: TextStyle }) {
  const c = useColors();
  return <Text style={[styles.body, { color: muted ? c.muted : c.text }, style]}>{children}</Text>;
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const c = useColors();
  return <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }, style]}>{children}</View>;
}

export function Banner({ children, tone = 'warning' }: { children: ReactNode; tone?: 'warning' | 'info' }) {
  const c = useColors();
  const bg = tone === 'warning' ? c.warningBg : c.chip;
  const fg = tone === 'warning' ? c.warning : c.text;
  return (
    <View style={[styles.banner, { backgroundColor: bg }]}>
      <Text style={[styles.body, { color: fg }]}>{children}</Text>
    </View>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  size = 'regular',
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  /** `small`: for a row of several buttons (e.g. a tab screen's action bar). Still a 44pt touch target. */
  size?: 'regular' | 'small';
}) {
  const c = useColors();
  const onGlass = useContext(OnGlass);
  // On the floating glass only the main action keeps a fill, like Apple's own glass toolbars.
  const bg = variant === 'primary' ? c.accent : onGlass ? 'transparent' : c.chip;
  const fg = variant === 'primary' ? c.accentText : variant === 'danger' ? c.danger : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [styles.button, size === 'small' && styles.buttonSmall, { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }]}>
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, size === 'small' && styles.buttonTextSmall, { color: fg }]} numberOfLines={1}>{title}</Text>}
    </Pressable>
  );
}

/**
 * A labelled text box. Inside a Row, fields share the width; give `minWidth` to let them wrap
 * into a grid (e.g. 140 = two per row on a phone, more on iPad).
 */
export function Field({ label, hint, minWidth, ...input }: TextInputProps & { label: string; hint?: string; minWidth?: number }) {
  const c = useColors();
  return (
    <View style={[styles.field, minWidth ? { minWidth, flexBasis: minWidth } : null]}>
      <Text style={[styles.label, { color: c.muted }]} numberOfLines={1}>
        {label}
      </Text>
      <TextInput
        placeholderTextColor={c.muted}
        {...input}
        style={[styles.input, { color: c.text, backgroundColor: c.card, borderColor: c.border }, input.style]}
      />
      {hint ? <Text style={[styles.hint, { color: c.muted }]}>{hint}</Text> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, { backgroundColor: selected ? c.accent : c.chip }]}>
      <Text style={[styles.chipText, { color: selected ? c.accentText : c.text }]}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  const c = useColors();
  if (!children) return null;
  return <Text style={[styles.body, { color: c.danger }]}>{children}</Text>;
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12, paddingBottom: 48 },
  title: { fontSize: 28, fontWeight: '700', marginBottom: 4 },
  heading: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 8 },
  body: { fontSize: 16, lineHeight: 22 },
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 6 },
  banner: { borderRadius: 12, padding: 12 },
  button: { minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  buttonText: { fontSize: 17, fontWeight: '600' },
  buttonSmall: { minHeight: 44, borderRadius: 22, paddingHorizontal: 12 },
  buttonTextSmall: { fontSize: 15 },
  field: { gap: 6, flex: 1 },
  label: { fontSize: 13, fontWeight: '600' },
  input: { minHeight: 48, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 17 },
  hint: { fontSize: 12 },
  chip: { minHeight: 40, borderRadius: 20, paddingHorizontal: 14, justifyContent: 'center' },
  chipText: { fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  actionBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 10,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // iPhone tab screens: floating over the page, same side inset as the native floating tab bar.
  floatWrap: { position: 'absolute', left: 20, right: 20, paddingBottom: 6 },
  floatGlassGroup: { paddingBottom: 6, marginBottom: -6 },
  floatPanel: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    padding: 6,
    borderRadius: 28,
  },
  floatSolid: {
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
  },
  floatPointer: {
    position: 'absolute',
    bottom: 0,
    width: 14,
    height: 14,
    marginLeft: -7,
    borderRadius: 3,
    transform: [{ rotate: '45deg' }],
  },
  floatPointerSolid: { borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
});
