import { getAyahByKey, type Ayah } from '../../packages/quran';
import { studentKey } from './storage';
import { ayahName } from './study';
import { useUI } from './ui';

export function boardKey(studentId: string, verse: Ayah) {
  return studentKey(studentId) + 'board/' + verse.key;
}

/** Inserting a verse changes the paper only. Practice and storage stay with the board. */
export function useBoardReferences(verse: Ayah, inserted?: string) {
  const { t, lang } = useUI();
  const paper = inserted && getAyahByKey(inserted);
  const name = ayahName(verse, lang);
  return {
    board: t('سبورة ', 'Board for ') + name,
    paper: paper && paper.key !== verse.key ? t('على الورقة · ', 'On paper · ') + ayahName(paper, lang) : undefined,
    preview: paper || verse,
  };
}
