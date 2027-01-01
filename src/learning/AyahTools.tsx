import React, { useMemo, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Eye, EyeOff, LibraryBig } from 'lucide-react-native';
import { getTafsir, spokenWords, type Ayah } from '../../packages/quran';
import { Action, AlertNote, Card, color, Label, Line, Row, useUI, Verse, webPressed } from './ui';
import { themed, pick } from '../ui/palette';

export function TafsirPane({ ayah, size }: { ayah: Ayah; size: number }) {
  const { ar, lang, t } = useUI();
  const [failedUrl, setFailedUrl] = useState<string>();
  const info = getTafsir(ayah.surah, ayah.ayah, lang);
  if (!info) return <AlertNote>{t('تعذّر عرض تفسير الآية.', 'The commentary could not load.')}</AlertNote>;
  const link = Platform.OS === 'web'
    ? { href: info.url, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } }
    : { onPress: () => {
        setFailedUrl(undefined);
        void Linking.openURL(info.url).catch(() => setFailedUrl(info.url));
      } };
  // The bundled commentary and footnotes remain Arabic in both interfaces.
  const arabic = Platform.OS === 'web' ? { lang: 'ar' } : { accessibilityLanguage: 'ar' };
  const fontSize = Math.min(25, Math.max(18, size - 6));
  return (
    <Card style={styles.commentary}>
      <Row gap={7}>
        <LibraryBig size={20} color={color.honey} />
        <Label size={17} weight="bold" title ink={color.honey}>{ar ? info.titleAr : info.titleEn}</Label>
      </Row>
      <Text selectable {...arabic} testID="learn-tafsir"
        style={[styles.explanation, { fontSize, lineHeight: Math.ceil(fontSize * 1.9) }]}>{info.text}</Text>
      {info.footnotes && <Text selectable {...arabic}
        style={[styles.explanation, { color: color.muted, fontSize: 16, lineHeight: 29 }]}>{info.footnotes}</Text>}
      <Line />
      <Text accessibilityRole="link" {...link}
        style={[styles.attribution, { textAlign: ar ? 'right' : 'left', writingDirection: ar ? 'rtl' : 'ltr' }]}>
        {(ar ? info.sourceAr : info.sourceEn) + ' · ' + info.version}
      </Text>
      {failedUrl === info.url && <AlertNote>{t('تعذّر فتح المصدر. الرابط هو ', 'Could not open the source at ') + info.url}</AlertNote>}
    </Card>
  );
}

/** A separate cover for each spoken word. Its hidden text measures the exact
 * glyph run so revealing one word never moves the remaining touch targets. */
export function HiddenWords({ ayah, size }: { ayah: Ayah; size: number }) {
  const { t, n } = useUI();
  const [visible, setVisible] = useState<Set<number>>(() => new Set());
  const tokens = useMemo(() => spokenWords(ayah), [ayah]);
  const numbers = tokens.flatMap(w => w.number ? [w.number] : []);
  const all = visible.size === numbers.length;
  const next = numbers.find(i => !visible.has(i));
  function toggle(id: number) {
    setVisible(previous => {
      const chosen = new Set(previous);
      if (chosen.has(id)) chosen.delete(id);
      else chosen.add(id);
      return chosen;
    });
  }
  return (
    <View style={{ gap: 11 }}>
      <Row style={{ justifyContent: 'space-between' }} gap={10}>
        <Label weight="medium" ink={color.forest}>{t('المس كل غطاء لتكشف الكلمة.', 'Tap a cover to reveal a word.')}</Label>
        <Label weight="bold" ink={color.action} live>{n(visible.size) + t(' من ', ' / ') + n(numbers.length)}</Label>
      </Row>
      <Row style={{ alignItems: 'stretch' }}>
        <Action compact fill icon={Eye} label={t('الكلمة التالية', 'Next word')} disabled={!next}
          onPress={() => { if (next) toggle(next); }} />
        <Action compact fill icon={all ? EyeOff : Eye} label={all ? t('أخفِ الكل', 'Hide all') : t('أظهر الكل', 'Show all')}
          onPress={() => setVisible(new Set(all ? [] : numbers))} />
      </Row>
      {ayah.bismillah && <Verse center size={Math.max(21, size - 2)} ink={color.forest}>{ayah.bismillah}</Verse>}
      <View style={styles.tiles}>
        {tokens.map(({ number, text }, index) => {
          if (!number) return <Verse key={index} size={size}>{text}</Verse>;
          const shown = visible.has(number);
          const title = shown ? t('أخفِ الكلمة ', 'Hide word ') + n(number) + ' · ' + text
            : t('اكشف الكلمة ', 'Reveal word ') + n(number);
          return (
            <Pressable key={index} accessibilityRole="button" accessibilityLabel={title} testID={'learn-cover-' + number}
              accessibilityState={{ selected: shown }} {...webPressed(shown)} onPress={() => toggle(number)}
              style={({ pressed }) => [styles.word, !shown && styles.cover, pressed && { opacity: 0.68 }]}>
              <View accessibilityElementsHidden={!shown} aria-hidden={!shown}
                importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'} style={{ opacity: shown ? 1 : 0 }}>
                <Verse size={size} center>{text}</Verse>
              </View>
              {!shown && <View pointerEvents="none" style={styles.number}>
                <Label size={15} ink={color.forest} center weight="medium">{n(number)}</Label>
              </View>}
            </Pressable>
          );
        })}
      </View>
      {all && (
        <>
          <Line />
          <Verse center size={size}>{ayah.text}</Verse>
        </>
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  commentary: { borderColor: pick('#E6D6B1','#4A4230'), backgroundColor: pick('#FFFCF3','#211F18'), gap: 9, padding: 15 },
  explanation: { writingDirection: 'rtl', textAlign: 'right', fontFamily: 'Awtad', color: color.ink },
  attribution: { color: color.action, fontFamily: 'AwtadMedium', fontSize: 14, lineHeight: 23,
    textDecorationLine: 'underline', paddingVertical: 4 },
  tiles: { flexDirection: 'row-reverse', flexWrap: 'wrap', justifyContent: 'center', gap: 6, alignItems: 'center' },
  word: {
    minHeight: 51, minWidth: 52, maxWidth: '100%', paddingHorizontal: 8, justifyContent: 'center',
    alignItems: 'center', borderWidth: 1, borderRadius: 12, borderColor: color.line, backgroundColor: color.paper,
  },
  cover: { borderStyle: 'dashed', borderColor: pick('#91BBA9','#4F7A6B'), backgroundColor: pick('#E8F4ED','#18352E') },
  number: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
}));
