import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import {
  AlignJustify, Check, ChevronDown, ChevronUp, Eraser, Grid3X3, Highlighter, Pencil, Plus, Square, Type,
} from 'lucide-react-native';
import { Action, color, Label, Row, useUI, webPressed } from './ui';
import { themed, pick, accents } from '../ui/palette';
import {
  inks, markers, palette, papers, widths, type Ink, type Paper, type Tool, type Width,
} from './ink';

export type Brushes = {
  tool: Tool;
  pen: { ink: Ink; width: Width };
  highlighter: { ink: Ink; width: Width };
};

export const initialBrushes: Brushes = {
  tool: 'pen',
  pen: { ink: 'green', width: 6 },
  highlighter: { ink: 'ochre', width: 11 },
};

const target = 44;
const paletteWidth = palette.length * target;
const previews = [2, 4, 7, 11];

/** Arrow keys follow the visible order, including a right-to-left palette. */
function arrowKeys(ar: boolean, columns?: number) {
  if (Platform.OS !== 'web') return {};
  return {
    onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
      const next = event.key === (ar ? 'ArrowLeft' : 'ArrowRight') || event.key === 'ArrowDown';
      const previous = event.key === (ar ? 'ArrowRight' : 'ArrowLeft') || event.key === 'ArrowUp';
      if (!next && !previous) return;
      const buttons = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[aria-pressed]') ?? []);
      const current = buttons.indexOf(event.currentTarget);
      if (current < 0) return;
      event.preventDefault();
      const vertical = columns && (event.key === 'ArrowDown' || event.key === 'ArrowUp');
      const index = vertical ? (current < columns ? Math.min(current + columns, buttons.length - 1) : current - columns)
        : (current + (next ? 1 : -1) + buttons.length) % buttons.length;
      buttons[index].focus();
      buttons[index].click();
    },
  };
}

export function BoardButton({ label, hint, selected, expanded, onPress, style, children, selectOnArrow, columns }: {
  label: string; hint?: string; selected?: boolean; expanded?: boolean; onPress: () => void;
  style: StyleProp<ViewStyle>; children: React.ReactNode; selectOnArrow?: boolean; columns?: number;
}) {
  const { ar } = useUI();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ selected, expanded }} aria-expanded={expanded}
      {...webPressed(selected)} {...(selectOnArrow && arrowKeys(ar, columns))}
      onPress={onPress} onBlur={() => setFocused(false)}
      onFocus={event => setFocused(Platform.OS !== 'web' || (event.currentTarget as unknown as HTMLElement).matches(':focus-visible'))}
      style={({ pressed }) => [styles.button, style, focused && styles.focus, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

export function Palette({ value, marker, onChange }: {
  value: Ink; marker?: boolean; onChange: (ink: Ink) => void;
}) {
  const { t, row } = useUI();
  const [split, setSplit] = useState(false);
  const names: Record<Ink, string> = {
    black: t('أسود', 'Black'), green: t('أخضر', 'Green'), blue: t('أزرق', 'Blue'),
    violet: t('بنفسجي', 'Purple'), red: t('أحمر', 'Red'), teal: t('فيروزي', 'Teal'),
    ochre: marker ? t('أصفر', 'Yellow') : t('ذهبي', 'Gold'),
  };
  return (
    <View style={[styles.palette, { flexDirection: row }]}
      onLayout={event => setSplit(event.nativeEvent.layout.width < paletteWidth)}>
      {palette.map(id => {
        const selected = value === id;
        const paint = (marker ? markers : inks)[id];
        return (
          <BoardButton key={id} label={names[id]} selected={selected} selectOnArrow columns={split ? 4 : undefined}
            onPress={() => onChange(id)} style={[styles.sample, split && styles.split]}>
            <View style={[styles.ring, { borderColor: selected ? pick(inks[id],'#E8EDF5') : 'transparent' }]}>
              <View style={[styles.swatch, { backgroundColor: paint }]}>
                {selected && <Check size={15} strokeWidth={3.2}
                  color={marker && id !== 'black' ? '#112D26' : '#FFFFFF'} />}
              </View>
            </View>
          </BoardButton>
        );
      })}
    </View>
  );
}

export function BoardTools({ settings, set, available, onAddText }: {
  settings: Brushes; set: (next: Brushes) => void; available: number; onAddText?: () => void;
}) {
  const { t, row } = useUI();
  const { tool } = settings;
  const brush = tool === 'highlighter' ? 'highlighter' : 'pen';
  const active = settings[brush];
  const [showWidths, setShowWidths] = useState(false);
  const stacked = available < 460;
  // Leave room for the width label, four 44px controls, and the space between groups.
  const sideBySide = available >= paletteWidth + 260;
  const sizes = [t('رفيع', 'Fine'), t('متوسط', 'Medium'), t('عريض', 'Broad'), t('عريض جدًا', 'Extra broad')];
  const activeSize = widths.indexOf(active.width);
  const WidthArrow = showWidths ? ChevronUp : ChevronDown;
  const widthName = t('السُّمك', 'Width');
  return (
    <View style={{ gap: stacked ? 0 : 3 }}>
      <Row gap={3} wrap style={[styles.bar, stacked && { padding: 3 }]}>
        {([
          ['pen', t('قلم', 'Pen'), Pencil],
          ['highlighter', t('تظليل', 'Marker'), Highlighter],
          ['text', t('نص', 'Text'), Type],
          ['eraser', t('ممحاة', 'Eraser'), Eraser],
        ] as const).map(([id, name, Icon]) => {
          const selected = tool === id;
          const ink = selected ? color.onSolid : accents.board.ink;
          return (
            <BoardButton key={id} label={name} selected={selected} selectOnArrow
              hint={id === 'highlighter' ? t('قلم تظليل شفاف', 'Translucent freehand highlighter') : undefined}
              onPress={() => set({ ...settings, tool: id })}
              style={[styles.tool, { flexDirection: stacked ? 'column' : row, gap: stacked ? 0 : 6 },
                selected && styles.active]}>
              <Icon color={ink} size={20} strokeWidth={2} />
              <Label size={14} center weight={selected ? 'bold' : 'medium'} ink={ink}>{name}</Label>
            </BoardButton>
          );
        })}
        {!sideBySide && (tool === 'pen' || tool === 'highlighter') && (
          <BoardButton label={widthName + ' · ' + sizes[activeSize]} expanded={showWidths}
            onPress={() => setShowWidths(!showWidths)}
            style={[styles.tool, styles.disclosure, { flexDirection: stacked ? 'column' : row, gap: stacked ? 0 : 5 },
              showWidths && styles.selected]}>
            <Row gap={2} style={{ height: 20 }}>
              <View style={{ width: 21, height: previews[activeSize], borderRadius: 8, backgroundColor: accents.board.ink }} />
              <WidthArrow size={14} color={accents.board.ink} />
            </Row>
            <Label size={14} weight="medium" ink={accents.board.ink} center>{widthName}</Label>
          </BoardButton>
        )}
      </Row>
      <View style={{ flexDirection: sideBySide ? row : 'column', gap: sideBySide ? 12 : 0 }}>
        <View style={{ flexDirection: row, flex: sideBySide ? 1.2 : undefined, minWidth: sideBySide ? paletteWidth : undefined }}>
          <Palette value={active.ink} marker={tool === 'highlighter'} onChange={ink => set({
            ...settings, tool: tool === 'eraser' ? 'pen' : tool, [brush]: { ...active, ink },
          })} />
        </View>
        {tool === 'text' ? (
          <Row style={{ minHeight: 44, justifyContent: 'space-between', flex: sideBySide ? 1 : undefined }}>
            <Label size={13} ink={color.muted}>
              {t('المس لتكتب أو تعدّل، واسحب للنقل.', 'Tap to type or edit. Drag to move.')}
            </Label>
            <Action compact icon={Plus} label={t('أضف نصًا', 'Add text')} tone="boardSoft"
              style={{ flexShrink: 0, paddingHorizontal: 7 }} disabled={!onAddText} onPress={() => onAddText?.()} />
          </Row>
        ) : tool === 'eraser' ? (
          <View style={{ minHeight: 44, justifyContent: 'center', flex: sideBySide ? 1 : undefined }}>
            <Label size={13} ink={color.muted}>
              {t('المس الخط لمسحه. لحذف كتابة مطبوعة، اختر «نص».', 'Touch a stroke to erase it. Choose Text to delete a label.')}
            </Label>
          </View>
        ) : (sideBySide || showWidths) && (
          <Row gap={5} style={{ flex: sideBySide ? 1 : undefined }}>
            <Label size={14} ink={color.muted} weight="medium">{widthName}</Label>
            {widths.map((width, i) => {
              const selected = active.width === width;
              return (
                <BoardButton key={width} label={sizes[i]} selected={selected} selectOnArrow
                  onPress={() => set({ ...settings, [brush]: { ...active, width } })}
                  style={styles.sample}>
                  <View style={[styles.width, selected && styles.selected]}>
                    <View style={{ width: '64%', height: previews[i], borderRadius: 8,
                      backgroundColor: selected ? accents.board.ink : color.muted }} />
                  </View>
                </BoardButton>
              );
            })}
          </Row>
        )}
      </View>
    </View>
  );
}

export function PaperPicker({ paper, onChange, available }: {
  paper: Paper; onChange: (paper: Paper) => void; available: number;
}) {
  const { t } = useUI();
  const names = [t('سادة', 'Plain'), t('مسطّر', 'Lined'), t('مربعات', 'Grid')];
  const icons = [Square, AlignJustify, Grid3X3];
  return (
    <Row gap={4}>
      {available >= 340 && <Label size={13} weight="medium" ink={color.muted}>{t('الورق', 'Paper')}</Label>}
      {papers.map((id, i) => (
        <Action key={id} fill compact checked={id === paper} tone={id === paper ? 'boardSoft' : 'plain'}
          icon={available >= 254 ? icons[i] : undefined} label={names[i]} style={{ minWidth: target, paddingHorizontal: 3, gap: 4 }}
          onPress={() => onChange(id)} />
      ))}
    </Row>
  );
}

const styles = themed(() => StyleSheet.create({
  button: { minWidth: target, minHeight: target, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  focus: { outlineWidth: 3, outlineColor: pick('#A64D00','#FFB45C'), outlineStyle: 'solid', outlineOffset: 0, zIndex: 1 },
  bar: { backgroundColor: pick('#EFF5FA','#1C2B3A'), borderRadius: 15, padding: 4, alignItems: 'stretch' },
  tool: { flex: 1, paddingVertical: 2 },
  disclosure: { borderWidth: 2, borderColor: 'transparent', paddingVertical: 0, backgroundColor: color.white },
  active: { backgroundColor: accents.board.solid },
  palette: { flex: 1, flexWrap: 'wrap', justifyContent: 'center' },
  sample: { flexGrow: 1, flexBasis: target },
  split: { flexBasis: '25%', flexGrow: 0 },
  pressed: { opacity: 0.72 },
  ring: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: pick('transparent','#8496AA'), alignItems: 'center', justifyContent: 'center' },
  width: { width: '100%', height: 36, backgroundColor: pick('#EFF5FA','#1C2B3A'), alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'transparent', borderRadius: 10 },
  selected: { borderWidth: 2, borderColor: accents.board.solid, backgroundColor: accents.board.soft },
}));
