import React, { useEffect, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import type Svg from 'react-native-svg';
import { BookOpen, ChevronDown, ChevronUp, Download, MailPlus, Maximize2, Redo2, Trash2, Undo2 } from 'lucide-react-native';
import type { Ayah } from '../../packages/quran';
import { themed, pick, accents } from '../ui/palette';
import type { Passage } from './types';
import { Action, AlertNote, color, Label, Row, useUI, Verse } from './ui';
import {
  boardHeight, boardWidth, clearDrawing, hasDrawing, labelLimit, strokeLimit, type Artwork, type Point,
} from './ink';
import { BoardButton, BoardTools, PaperPicker, type Brushes } from './BoardTools';
import { AyahPicker, CaptionEditor, ClearDrawing } from './BoardDialogs';
import { placeCaption, withAyah } from './BoardText';
import { useBoardReferences } from './BoardReferences';
import { NativeInkGuard } from './NativeInkGuard';
import { InkSurface } from './InkSurface';
import { captureBoard, saveBoardImage } from './BoardSave';

export type PaperView = 'left' | 'whole' | 'right';

type Props = {
  art: Artwork;
  verse: Ayah;
  passage: Passage;
  settings: Brushes;
  set: (brushes: Brushes) => void;
  showSource: boolean;
  setShowSource: (show: boolean) => void;
  paperView?: PaperView;
  setPaperView: (view: PaperView) => void;
  draw: (art: Artwork) => void;
  undo?: () => void;
  redo?: () => void;
  onEnlarge?: () => void;
  onShareDraft?: (imageDataUri: string) => void;
};

type Dialog = 'clear' | 'insert' | { index: number; at?: Point };

export function BoardCanvas({ art, verse, passage, settings, set, showSource, setShowSource,
  draw, undo, redo, onEnlarge, onShareDraft, paperView, setPaperView }: Props) {
  const { t, ar } = useUI();
  const references = useBoardReferences(verse, art.ayah);
  const { width, height, fontScale } = useWindowDimensions();
  const svg = useRef<Svg>(null);
  const [available, setAvailable] = useState(264);
  const [dialog, show] = useState<Dialog>();
  const [busy, setBusy] = useState<'save' | 'draft'>();
  const [feedback, setFeedback] = useState<'error' | 'download' | 'saved'>();
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const landscape = width > height && height < 570;
  const side = !onEnlarge && (available >= 900 || (landscape && available >= 555));
  // A finger starting on the drawing surface cannot scroll a partly hidden sheet.
  const maxCanvasWidth = !onEnlarge && landscape
    ? Math.max(260, Math.floor((height - (width < 600 ? 130 : 165)) * boardWidth / boardHeight))
    : undefined;
  const toolSpace = side ? 260 : available;
  // Scale the entire responder and SVG together. The two views overlap, even on small
  // phones. Only the outer frame clips, so the SVG and exported image stay complete.
  const zoomed = paperView && paperView !== 'whole';
  const writingHeight = Math.min(360, Math.max(320, available), height - 230);
  const writingWidth = Math.min(available * 1.9, writingHeight * boardWidth / boardHeight);
  const empty = !hasDrawing(art);
  const brush = settings.tool === 'highlighter' ? settings.highlighter : settings.pen;
  const tooManyLabels = art.labels.length >= labelLimit;
  const close = () => show(undefined);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => { setFeedback(undefined); }, [art]);

  async function exportBoard(target: 'save' | 'draft') {
    if (inFlight.current || empty || !svg.current) return;
    inFlight.current = true;
    setBusy(target);
    setFeedback(undefined);
    try {
      const image = await captureBoard(svg.current, art);
      // Never prepare a draft after leaving this student's board.
      if (!mounted.current) return;
      if (target === 'draft') {
        onShareDraft?.(image);
      } else {
        const result = await saveBoardImage(image, t('احفظ صورة السبورة', 'Save whiteboard image'));
        if (mounted.current && (result === 'saved' || result === 'download')) setFeedback(result);
      }
    } catch {
      if (mounted.current) setFeedback('error');
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(undefined);
    }
  }

  function openText(at: Point, index: number) {
    if (index === -1 && tooManyLabels) return;
    show({ index, at: art.labels[index]?.at ?? at });
  }

  const textSpace = toolSpace / Math.max(1, fontScale);
  const stacked = textSpace < (onEnlarge ? 460 : 370);
  const shortInsert = onEnlarge && textSpace < (ar ? 310 : 340);
  const insert = art.ayah ? t('تغيير الآية', 'Change ayah') : t('إدراج آية', 'Insert ayah');
  const clear = t('امسح الرسم', 'Clear drawing');
  const action = [styles.action, stacked && styles.stackedAction];
  const header = (
    <Row gap={stacked ? 4 : 8} wrap style={{ alignItems: 'stretch' }}>
      <Action label={shortInsert ? (art.ayah ? t('تغيير', 'Change') : t('إدراج', 'Insert')) : insert}
        accessibilityLabel={insert} icon={BookOpen} compact tone="boardSoft" style={action} onPress={() => show('insert')} />
      <Action icon={ar ? Redo2 : Undo2} compact label={t('تراجع', 'Undo')}
        style={action} disabled={!undo} onPress={() => undo?.()} />
      <Action icon={ar ? Undo2 : Redo2} compact label={t('إعادة', 'Redo')}
        style={action} disabled={!redo} onPress={() => redo?.()} />
      {onEnlarge && <Action label={t('تكبير', 'Enlarge')} icon={Maximize2}
        compact onPress={onEnlarge} disabled={!!busy} style={action} />}
      <Action icon={Trash2} compact label={stacked ? t('امسح', 'Clear') : clear} accessibilityLabel={clear}
        style={[action, ar ? { marginRight: 6 } : { marginLeft: 6 }]}
        tone="destructive" disabled={empty} onPress={() => show('clear')} />
    </Row>
  );
  const tools = (
    <BoardTools settings={settings} set={set} available={toolSpace}
      onAddText={tooManyLabels ? undefined : () => show({ index: -1 })} />
  );
  const paper = <PaperPicker paper={art.paper} available={toolSpace}
    onChange={paper => { if (art.paper !== paper) draw({ ...art, paper }); }} />;
  const output = (
    <View style={{ gap: 6 }}>
      <Row gap={6}>
        <Action compact fill icon={toolSpace >= 310 || !onShareDraft ? Download : undefined}
          label={busy === 'save' ? t('جارٍ الحفظ…', 'Saving…') : t('حفظ صورة', 'Save image')}
          style={{ paddingHorizontal: 4 }} disabled={!!busy || empty} onPress={() => void exportBoard('save')} />
        {onShareDraft && <Action compact fill icon={toolSpace >= 310 ? MailPlus : undefined}
          label={busy === 'draft' ? t('جارٍ التجهيز…', 'Preparing…') : t('مسوّدة للمعلّم', 'Draft for teacher')}
          style={{ flex: 1.2, paddingHorizontal: 4 }} tone="primary" disabled={!!busy || empty}
          onPress={() => void exportBoard('draft')} />}
      </Row>
      {feedback === 'error' ? <AlertNote>{t(
        'تعذّر تجهيز الصورة. تحقّق من المساحة المتاحة وحاول مرة أخرى.',
        'Could not export the image. Check the available storage and try again.',
      )}</AlertNote> : <Label live size={13} center ink={color.muted}>
        {feedback === 'saved' ? t('حُفظت الصورة في المجلد المختار.', 'Image saved to the selected folder.')
          : feedback === 'download' ? t('بدأ تنزيل الصورة.', 'Image download started.')
            : empty ? t('ارسم أو اكتب أو أدرج آية لحفظ صورة.', 'Draw, type or insert an ayah to save an image.')
              : onShareDraft ? t('ملاحظاتك خاصة. راجع الصورة قبل الإرسال.', 'Notes stay private. Review before sending.')
                : t('الصورة لا تشمل ملاحظاتك.', 'The image leaves out your private notes.')}
      </Label>}
    </View>
  );
  const surface = (
    <View style={{ gap: paperView ? 4 : 8, minWidth: 0, flex: side ? 1 : undefined }}>
      {art.strokes.length >= strokeLimit && <AlertNote warning>{t(
        'امسح بعض الخطوط لإضافة المزيد.', 'Erase some strokes to make room for more.',
      )}</AlertNote>}
      {settings.tool === 'text' && tooManyLabels && <AlertNote warning>{t(
        'احذف نصًا أو عدّله لإضافة كلمات أخرى.', 'Delete or edit a label to add more text.',
      )}</AlertNote>}
      <SourceAyah verse={verse} expanded={showSource} onChange={setShowSource} landscape={landscape} />
      {paperView && <View style={styles.views}>
        {([
          ['left', t('تكبير اليسار', 'Zoom left')],
          ['whole', t('الورقة كاملة', 'Full page')],
          ['right', t('تكبير اليمين', 'Zoom right')],
        ] as const).map(([id, label]) => (
          <Action key={id} compact fill label={label} checked={paperView === id}
            tone={paperView === id ? 'boardSoft' : 'quiet'} style={styles.action} onPress={() => setPaperView(id)} />
        ))}
      </View>}
      {references.paper && <Label live center size={14} weight="medium" ink={accents.board.ink}>
        {references.board + ' — ' + references.paper}
      </Label>}
      <View testID="learn-board-viewport" style={[styles.viewport, { maxWidth: maxCanvasWidth,
        alignItems: paperView === 'right' ? 'flex-end' : 'flex-start' }]}>
        <View style={{ width: zoomed ? Math.max(available, writingWidth) : '100%' }}>
          <NativeInkGuard>
            <InkSurface svgRef={svg} art={art} tool={settings.tool} ink={brush.ink} width={brush.width}
              onEnd={draw} onText={openText} />
          </NativeInkGuard>
        </View>
      </View>
    </View>
  );

  return (
    <View style={{ gap: paperView ? 5 : 9, minWidth: 0 }} onLayout={e => setAvailable(Math.round(e.nativeEvent.layout.width))}>
      {side ? (
        <Row gap={16} style={{ alignItems: 'flex-start' }}>
          <View style={{ width: toolSpace, gap: 9 }}>
            {header}
            {tools}
            {paper}
            {output}
          </View>
          {surface}
        </Row>
      ) : <>
        {header}
        {tools}
        {surface}
        {paper}
        {output}
      </>}
      {dialog === 'clear' && <ClearDrawing onClose={close} onConfirm={() => {
        draw(clearDrawing(art));
        close();
      }} />}
      {dialog === 'insert' && <AyahPicker passage={passage} current={verse} inserted={art.ayah}
        onClose={close} onChoose={ayah => { draw(withAyah(art, ayah)); close(); }} />}
      {typeof dialog === 'object' && <CaptionEditor existing={art.labels[dialog.index]}
        at={dialog.at ?? [boardWidth / 2, boardHeight / 2]}
        ink={settings.pen.ink} onClose={close} onSave={caption => {
          const labels = art.labels.slice();
          if (caption && dialog.index === -1) labels.push(dialog.at ? caption : placeCaption(art, caption));
          else if (caption) labels[dialog.index] = caption;
          else labels.splice(dialog.index, 1);
          draw({ ...art, labels });
          close();
        }} />}
    </View>
  );
}

/** A reading aid beside the pen, separate from the contents of the exported drawing. */
function SourceAyah({ verse, expanded, onChange, landscape }: {
  verse: Ayah; expanded: boolean; onChange: (show: boolean) => void; landscape: boolean;
}) {
  const { t, row } = useUI();
  const { width, fontScale } = useWindowDimensions();
  const [textHeight, setTextHeight] = useState(0);
  const lineHeight = width < 540 ? 38 : 42;
  const maxHeight = (landscape ? 1 : 3) * Math.ceil(lineHeight * Math.max(1, fontScale)) + 4;
  const scrollable = textHeight > maxHeight;
  const label = expanded ? t('إخفاء النص المرجعي', 'Hide reference text') : t('إظهار النص المرجعي', 'Show reference text');
  const Icon = expanded ? ChevronUp : ChevronDown;
  return (
    <View style={styles.source}>
      <View style={{ alignItems: 'center', flex: expanded ? undefined : 1 }}>
        <BoardButton label={label} expanded={expanded} onPress={() => onChange(!expanded)}
          style={expanded ? styles.hide : { flexDirection: row, width: '100%', gap: 6 }}>
          <Icon size={18} color={accents.board.ink} />
          <Label center size={14} weight="medium" ink={accents.board.ink}>
            {label}
          </Label>
        </BoardButton>
        {expanded && scrollable && !landscape && (
          <Label center size={13} ink={color.muted}>{t('مرّر ↕', 'Scroll ↕')}</Label>
        )}
      </View>
      {expanded && (
        <ScrollView nestedScrollEnabled persistentScrollbar testID="learn-board-source" role="region"
          accessibilityLabel={t('النص المرجعي', 'Reference text')}
          tabIndex={Platform.OS === 'web' && scrollable ? 0 : undefined}
          onContentSizeChange={(_, h) => setTextHeight(h)}
          style={{ flex: 1, maxHeight }} contentContainerStyle={{ paddingHorizontal: 8 }}>
          <Verse size={width < 540 ? 21 : 22} style={{ lineHeight }}>{verse.text}</Verse>
        </ScrollView>
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  action: { flexGrow: 1, paddingHorizontal: 3, gap: 3, minWidth: 44 },
  views: { flexDirection: 'row', gap: 3 },
  viewport: { width: '100%', alignSelf: 'center', overflow: 'hidden', borderRadius: 14 },
  stackedAction: { flexDirection: 'column', paddingHorizontal: 2, paddingVertical: 1, gap: 0 },
  // Keep the Arabic source at the right edge even inside the English interface.
  source: { flexDirection: 'row', alignItems: 'center', borderRadius: 12,
    backgroundColor: pick('#EFF5FA','#1C2B3A'), borderRightColor: accents.board.solid, borderRightWidth: 3 },
  hide: { paddingHorizontal: 5, maxWidth: 100 },
}));
