import React, { createContext, useContext, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet,
  Text, TextInput, type TextInputProps, type TextStyle, useWindowDimensions,
  View, type StyleProp, type ViewStyle,
} from 'react-native';
import { AlertCircle, Check, X, type LucideIcon } from 'lucide-react-native';
import { paired, themed, pick, accents } from '../ui/palette';
import { useModalInsets } from '../ui/modalInsets';
import type { DocumentStatus } from './useDocument';
import { numberText } from './study';
import type { Language } from './types';

export const color = paired({
  paper: '#FFFEF9', white: '#FFFFFF', onSolid: '#FFFFFF', bg: '#FCFAF5', forest: '#0A514F', nav: '#073C40',
  action: '#007669', mint: '#DDF6EE', ink: '#172846', muted: '#52637A', line: '#DDE4EA',
  gold: '#FFB72F', honey: '#855008', cream: '#FFF5D9', red: '#AF3239', rose: '#FFF0EF',
  faint: '#EFF8F6', focus: '#1D58BC',
  play: '#6935D1', playInk: '#482191', lilac: '#F1EBFF', playLine: '#DCD2F6',
}, {
  paper: '#1A1F22', white: '#17222F', onSolid: '#0B1622', bg: '#0E1620', forest: '#BFE6DC', nav: '#BFEFE4',
  action: '#5ED6BF', mint: '#133C36', ink: '#ECE9DF', muted: '#A5B4C6', line: '#2E3D4E',
  gold: '#FFB72F', honey: '#F5C26B', cream: '#3A2E14', red: '#FF9C9F', rose: '#45232A',
  faint: '#1C2B35', focus: '#8DB8FF',
  play: '#C4A3FF', playInk: '#DFCEFF', lilac: '#332552', playLine: '#54437C',
});

export const LanguageContext = createContext<Language>('ar');
export const explicitFlow: ViewStyle = Platform.OS === 'web'
  ? { writingDirection: 'ltr' } as ViewStyle
  : { direction: 'ltr' };

export function webPressed(selected?: boolean) {
  return Platform.OS === 'web' && selected !== undefined ? { 'aria-pressed': selected } : {};
}

export function useUI() {
  const lang = useContext(LanguageContext);
  const ar = lang === 'ar';
  return {
    lang, ar,
    t: (arabic: string, english: string) => ar ? arabic : english,
    n: (value: number) => numberText(value, lang),
    row: ar ? 'row-reverse' as const : 'row' as const,
    align: ar ? 'right' as const : 'left' as const,
    start: ar ? 'flex-end' as const : 'flex-start' as const,
    direction: ar ? 'rtl' as const : 'ltr' as const,
  };
}

type Font = 'regular' | 'medium' | 'bold';
const families = { regular: 'Awtad', medium: 'AwtadMedium', bold: 'AwtadBold' };

export function Label({ children, size = 15, weight = 'regular', ink = color.ink,
  center, title, live, style, testID }: {
  children: ReactNode;
  size?: number;
  weight?: Font;
  ink?: string;
  center?: boolean;
  title?: boolean;
  live?: boolean;
  style?: StyleProp<TextStyle>;
  testID?: string;
}) {
  const { align, direction } = useUI();
  return (
    <Text testID={testID} accessibilityRole={title ? 'header' : undefined}
      {...(title && Platform.OS === 'web' ? { 'aria-level': 2 } : {})}
      accessibilityLiveRegion={live ? 'polite' : undefined}
      style={[{
        fontFamily: families[weight], color: ink, fontSize: size, lineHeight: Math.ceil(size * 1.6),
        writingDirection: direction, textAlign: center ? 'center' : align, flexShrink: 1,
      }, style]}>
      {children}
    </Text>
  );
}

export function Verse({ children, size = 25, center, ink = color.ink, style }: {
  children: ReactNode;
  size?: number;
  center?: boolean;
  ink?: string;
  style?: StyleProp<TextStyle>;
}) {
  return (
    <Text accessibilityLanguage="ar" {...(Platform.OS === 'web' ? { lang: 'ar' } : {})} style={[{
      fontFamily: 'AwtadQuran', fontSize: size, lineHeight: Math.ceil(size * 2.07),
      color: ink, writingDirection: 'rtl', textAlign: center ? 'center' : 'right',
      paddingVertical: 2, flexShrink: 1,
    }, style]}>{children}</Text>
  );
}

type Tone = 'primary' | 'plain' | 'soft' | 'quiet' | 'selected' | 'warn' | 'destructive' | 'play' | 'picked' | 'playSoft' | 'board' | 'boardSoft' | 'audio' | 'link' | 'listenOutline';
const tones = themed((): Record<Tone, { bg: string; ink: string; border: string }> => ({
  link: { bg: accents.verses.solid, ink: color.onSolid, border: accents.verses.solid },
  listenOutline: { bg: color.white, ink: accents.listen.ink, border: accents.listen.solid },
  audio: { bg: accents.listen.solid, ink: color.onSolid, border: accents.listen.solid },
  board: { bg: accents.board.solid, ink: color.onSolid, border: accents.board.solid },
  boardSoft: { bg: accents.board.soft, ink: accents.board.ink, border: accents.board.solid },
  play: { bg: color.play, ink: color.onSolid, border: color.play },
  picked: { bg: color.lilac, ink: color.playInk, border: color.play },
  playSoft: { bg: color.white, ink: color.playInk, border: color.playLine },
  primary: { bg: color.action, ink: color.onSolid, border: color.action },
  plain: { bg: color.white, ink: color.forest, border: color.line },
  soft: { bg: color.faint, ink: color.forest, border: color.faint },
  quiet: { bg: 'transparent', ink: color.action, border: 'transparent' },
  selected: { bg: color.mint, ink: color.forest, border: color.action },
  warn: { bg: color.cream, ink: color.honey, border: pick('#E8D3A8','#6A5325') },
  destructive: { bg: color.rose, ink: color.red, border: pick('#E9C9C0','#6B3B3F') },
}));

export interface ActionProps {
  label: string;
  onPress: () => void;
  icon?: LucideIcon;
  tone?: Tone;
  fill?: boolean;
  compact?: boolean;
  iconOnly?: boolean;
  disabled?: boolean;
  checked?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function Action({ label, onPress, icon: Icon, tone = 'plain', fill, compact, iconOnly,
  disabled, checked, accessibilityLabel, style, testID }: ActionProps) {
  const { row } = useUI();
  const [focus, setFocus] = useState(false);
  const [hover, setHover] = useState(false);
  const paint = tones[tone];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled, selected: checked }} {...webPressed(checked)}
      disabled={disabled} onPress={onPress} testID={testID}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      onHoverIn={() => setHover(true)} onHoverOut={() => setHover(false)}
      style={({ pressed }) => [
        styles.button,
        { flexDirection: row, backgroundColor: paint.bg, borderColor: paint.border },
        fill && styles.fill, compact && styles.compact, iconOnly && { minWidth: 44, minHeight: 44 },
        hover && !disabled && { borderColor: tone === 'primary' ? color.nav : tone === 'audio' || tone === 'listenOutline' ? accents.listen.ink :
          tone === 'link' ? accents.verses.ink : tone === 'board' || tone === 'boardSoft' ? accents.board.ink :
          tone === 'play' || tone === 'picked' || tone === 'playSoft' ? color.playInk : color.action },
        style, focus && styles.focus, disabled && styles.disabled, pressed && !disabled && styles.pressed,
      ]}>
      {Icon ? <Icon size={compact ? 17 : 19} color={paint.ink} strokeWidth={1.9} /> : null}
      {!(iconOnly && Icon) && <Label size={compact ? 14 : 15} weight={tone === 'primary' || tone === 'play' || tone === 'board' || tone === 'audio' || tone === 'link' || tone === 'listenOutline' ? 'bold' : 'medium'}
        ink={paint.ink} center>{label}</Label>}
    </Pressable>
  );
}

export function Row({ children, wrap, gap = 8, style }: {
  children: ReactNode; wrap?: boolean; gap?: number; style?: StyleProp<ViewStyle>;
}) {
  const { row } = useUI();
  return <View style={[{ flexDirection: row, gap, alignItems: 'center', minWidth: 0 },
    wrap && { flexWrap: 'wrap' }, style]}>{children}</View>;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Line() {
  return <View style={styles.line} />;
}

export function SmallTitle({ children }: { children: ReactNode }) {
  return <Label weight="bold" size={16} ink={color.forest} title>{children}</Label>;
}

export function Field({ label, inputRef, style, ...props }: TextInputProps & {
  label: string; inputRef?: React.Ref<TextInput>;
}) {
  const { align, direction } = useUI();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 4, flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
      <Label weight="medium" size={14}>{label}</Label>
      <TextInput accessibilityLabel={label} placeholderTextColor={color.muted}
        {...props} ref={inputRef}
        onFocus={e => { setFocused(true); props.onFocus?.(e); }}
        onBlur={e => { setFocused(false); props.onBlur?.(e); }}
        style={[styles.input, { textAlign: align, writingDirection: direction }, focused && styles.focus, style]} />
    </View>
  );
}

export function AlertNote({ children, warning = false }: { children: ReactNode; warning?: boolean }) {
  const ink = warning ? color.honey : color.red;
  return (
    <Row style={[styles.note, { backgroundColor: warning ? color.cream : color.rose }]}>
      <AlertCircle color={ink} size={19} />
      <Label weight="medium" size={14} ink={ink} live>{children}</Label>
    </Row>
  );
}

export function SaveNotice({ status, retry, keepTemporary, board }: {
  status: DocumentStatus; retry: () => void; keepTemporary: () => void; board?: boolean;
}) {
  const { t } = useUI();
  if (status === 'ready') return null;
  if (status === 'loading') return (
    <Row style={{ justifyContent: 'center', paddingVertical: 22 }}>
      <ActivityIndicator color={color.action} />
      <Label>{t('نفتح دفتر الطالب…', 'Opening your notebook…')}</Label>
    </Row>
  );
  if (status === 'temporary') return (
    <AlertNote warning>{t('تغييراتك مؤقتة ولن تبقى بعد الخروج.', 'Changes are temporary and will be lost when you leave.')}</AlertNote>
  );
  if (status === 'conflict' || status === 'reload-error') {
    const reason = status === 'reload-error'
      ? t('تعذّر فتح النسخة المحفوظة.', 'Could not open the saved copy.')
      : board ? t('تغيّرت هذه السبورة في تبويب آخر.', 'Another tab changed this board.')
        : t('تغيّر هذا الدفتر في تبويب آخر.', 'Another tab changed this notebook.');
    return (
      <View style={{ gap: 8 }}>
        <AlertNote>{reason + ' ' + t(
          'تعديلاتك هنا غير محفوظة. ستفقدها إذا فتحت النسخة المحفوظة أو أغلقت التبويب أو حدّثت الصفحة.',
          'Your edits here are unsaved. Opening the saved copy, closing this tab or refreshing will discard them.',
        )}</AlertNote>
        <Action label={board ? t('فتح السبورة المحفوظة', 'Open saved board') : t('فتح الدفتر المحفوظ', 'Open saved notebook')}
          onPress={retry} compact />
      </View>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      <AlertNote>{status === 'read-error'
        ? t('تعذّر فتح الدفتر. حاول مرة أخرى أو أكمل من دون حفظ.', 'Your notebook could not open. Retry or continue without saving.')
        : t('لم تُحفظ التغييرات. تأكّد من وجود مساحة على جهازك ثم أعد المحاولة.', 'Changes are unsaved. Check free space on this device and retry.')}</AlertNote>
      <Row wrap>
        <Action label={t('إعادة المحاولة', 'Retry')} onPress={retry} compact />
        {status === 'read-error' && <Action label={t('متابعة من دون حفظ', 'Continue without saving')}
          onPress={keepTemporary} tone="quiet" compact />}
      </Row>
    </View>
  );
}

/** Scroll the body independently of the close action and optional primary action. */
export function Sheet({ title, children, onClose, onBack, headerAction, footer, width = 640, full, reading, scrollRef, subheading, gameArt }: {
  title: string;
  gameArt?: ReactNode;
  subheading?: string;
  children: ReactNode;
  onClose: () => void;
  onBack?: () => void;
  headerAction?: ReactNode;
  footer?: ReactNode;
  width?: number;
  full?: boolean;
  reading?: boolean;
  scrollRef?: React.Ref<ScrollView>;
}) {
  const { t } = useUI();
  const dim = useWindowDimensions();
  const narrow = dim.width < 600;
  const short = dim.height < 500;
  const edge = reading && narrow ? 0 : short ? 6 : narrow ? 10 : 24;
  const safe = useModalInsets();
  const maxHeight = Math.max(0, dim.height - 2 * edge - safe.top - safe.bottom);
  return (
    <Modal transparent visible statusBarTranslucent navigationBarTranslucent accessibilityLabel={title} onRequestClose={onBack ?? onClose} animationType="fade"
      supportedOrientations={['portrait', 'landscape']}>
      <KeyboardAvoidingView style={[styles.overlay, {
        paddingTop: edge + safe.top, paddingBottom: edge + safe.bottom,
        paddingLeft: edge + safe.left, paddingRight: edge + safe.right,
      }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View accessibilityViewIsModal style={[styles.sheet, {
          maxWidth: width, maxHeight, height: full ? maxHeight : undefined,
        }, reading && narrow && { borderRadius: 0 }]}>
          <Row style={[styles.sheetHeader, !!gameArt && { backgroundColor: color.lilac, borderColor: color.playLine },
            dim.width < 360 && { paddingHorizontal: 10 },
            short && { paddingVertical: 5 }, reading && { paddingVertical: 3, paddingHorizontal: 9 }]}>
            {dim.width >= 370 && !short && gameArt}
            <View style={{ flex: 1 }}>
              <Label size={dim.width < 360 ? 17 : 18} weight="bold" ink={gameArt ? color.playInk : color.forest} title>{title}</Label>
              {subheading && <Label size={13} ink={color.muted} live={!!gameArt}>{subheading}</Label>}
            </View>
            {headerAction}
            <Action icon={X} label={t('إغلاق', 'Close')} onPress={onClose} tone={gameArt ? 'playSoft' : 'soft'} compact />
          </Row>
          <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" nestedScrollEnabled
            tabIndex={Platform.OS === 'web' ? 0 : undefined}
            style={{ flexShrink: 1 }} contentContainerStyle={[styles.sheetBody, { padding: reading && narrow ? 6 : short ? 10 : narrow ? 14 : 20 }]}>
            {children}
          </ScrollView>
          {footer && <View style={[styles.sheetFooter, short && { padding: 7, gap: 5 }, reading && { padding: 5, gap: 4 }]}>{footer}</View>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Choice({ title, subtitle, selected, onPress, icon: Icon, gameArt, link, accessibilityLabel }: {
  title: string; subtitle?: string; selected: boolean; onPress: () => void; icon?: LucideIcon;
  gameArt?: ReactNode; link?: boolean; accessibilityLabel?: string;
}) {
  const [focus, setFocus] = useState(false);
  const { row, ar } = useUI();
  const keyboard = Platform.OS === 'web' ? {
    tabIndex: selected ? 0 as const : -1 as const,
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      const list = e.currentTarget.closest('[role="radiogroup"]');
      const items = Array.from(list?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []);
      const index = items.indexOf(e.currentTarget);
      if (index === -1) return;
      const forward = e.key === 'ArrowDown' || e.key === (ar ? 'ArrowLeft' : 'ArrowRight');
      const backward = e.key === 'ArrowUp' || e.key === (ar ? 'ArrowRight' : 'ArrowLeft');
      if (!forward && !backward && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
        : (index + (forward ? 1 : -1) + items.length) % items.length;
      items[next].focus();
      items[next].click();
    },
  } : {};
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} aria-checked={selected}
      accessibilityLabel={accessibilityLabel ?? title} accessibilityValue={link && subtitle ? { text: subtitle } : undefined}
      onPress={onPress} {...keyboard}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      style={({ pressed }) => [
        styles.choice, { flexDirection: row }, selected && styles.chosen,
        !!gameArt && styles.gameChoice, !!gameArt && selected && styles.gameChosen,
        link && styles.linkChoice, link && selected && styles.linkChosen, focus && styles.focus,
        pressed && styles.pressed,
      ]}>
      {gameArt || (Icon && <Icon color={link ? accents.verses.solid : color.action} size={21} />)}
      <View style={{ flex: 1 }}>
        <Label weight={gameArt || link && selected ? 'bold' : 'medium'} size={gameArt ? 16 : link ? 14 : 15}
          ink={selected && gameArt ? color.playInk : selected && link ? accents.verses.ink : color.ink}>{title}</Label>
        {subtitle && <Label ink={selected && link ? accents.verses.ink : color.muted} size={link ? 13 : 14} live={link && selected}>{subtitle}</Label>}
      </View>
      <View style={[styles.check, selected && { backgroundColor: color.action, borderColor: color.action },
        link && { borderColor: selected ? accents.verses.solid : pick('#9A7473','#B98F8C'), backgroundColor: selected ? accents.verses.solid : color.white },
        !!gameArt && { borderColor: selected ? color.play : pick('#9886C2','#8A78B8'), backgroundColor: selected ? color.play : color.white }]}>
        {selected && <Check size={14} strokeWidth={3} color={color.onSolid} />}
      </View>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  button: {
    paddingHorizontal: 15, paddingVertical: 9, minHeight: 46, borderRadius: 13, borderWidth: 1,
    justifyContent: 'center', alignItems: 'center', gap: 7, minWidth: 0, flexShrink: 1, maxWidth: '100%',
  },
  compact: { paddingVertical: 7, paddingHorizontal: 10, minHeight: 44, gap: 6 },
  fill: { flex: 1 },
  focus: { borderColor: color.focus },
  disabled: { opacity: 0.53 },
  pressed: { opacity: 0.75 },
  card: {
    minWidth: 0, borderRadius: 20, borderWidth: 1, borderColor: color.line,
    backgroundColor: color.white, padding: 16, gap: 12,
  },
  input: {
    paddingVertical: 8, paddingHorizontal: 12, minHeight: 46, borderRadius: 12, borderWidth: 1,
    borderColor: pick('#B7CAC0','#4A5F5A'), backgroundColor: color.white, fontFamily: 'Awtad',
    fontSize: 16, color: color.ink,
  },
  line: { height: 1, backgroundColor: color.line },
  note: { borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  overlay: { flex: 1, ...explicitFlow, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(17, 29, 54, 0.46)' },
  sheet: {
    ...explicitFlow, backgroundColor: color.white, borderRadius: 22, overflow: 'hidden',
    width: '100%', flexShrink: 1,
  },
  sheetHeader: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: color.line },
  sheetBody: { gap: 12 },
  sheetFooter: { padding: 12, borderTopWidth: 1, borderColor: color.line, gap: 8 },
  choice: {
    gap: 10, alignItems: 'center', minHeight: 50, paddingHorizontal: 12, paddingVertical: 9,
    borderRadius: 13, borderWidth: 1, borderColor: color.line, backgroundColor: color.white,
  },
  chosen: { borderColor: color.action, backgroundColor: color.mint },
  linkChoice: { flex: 1, minWidth: 0, paddingHorizontal: 6, paddingVertical: 4, gap: 4 },
  linkChosen: { borderColor: accents.verses.solid, backgroundColor: accents.verses.soft },
  gameChoice: { borderColor: color.playLine, paddingHorizontal: 10, paddingVertical: 5, gap: 8 },
  gameChosen: { borderColor: color.play, backgroundColor: color.lilac },
  check: { width: 21, height: 21, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: pick('#95ADA1','#6B857B') },
}));
