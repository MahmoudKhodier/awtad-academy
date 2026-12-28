export type Language = 'ar' | 'en';
export type LearningTab = 'mushaf' | 'games' | 'board' | 'link';
export type Assignment = { surah: number; from: number; to: number };
export type MarkStatus = 'practice' | 'mastered';
export type LearningMark = {
  surah: number;
  ayah: number;
  /** One-based spoken word index, excluding standalone stop marks. Omit for the whole ayah. */
  word?: number;
  status: MarkStatus;
};
export type LearningProgress = {
  type: 'read' | 'quiz' | 'review';
  label: string;
  /** Percentage, from 0 to 100. Omitted for an ungraded reading or review. */
  score?: number;
};

export interface LearningScreenProps {
  lang: Language;
  studentId: string;
  assignment?: Assignment;
  /** Start at the assigned range on entry from a plan or report. Omit for normal reading. */
  openAssignment?: boolean;
  /** Only an explicit listening action on a valid assigned plan item opens this player. */
  openListening?: boolean;
  /** The most recent two tasks remain available when exploring another passage. */
  homework?: { assignment?: Assignment; review?: Assignment };
  /** Explicit link back to an unfinished task, separate from marking pages read. */
  planTask?: { kind: 'memorize' | 'revise' | 'listen'; open: () => void };
  teacherMarks?: readonly LearningMark[];
  /** Published reports in lesson order, oldest first. */
  markHistory?: readonly { date: string; marks: readonly LearningMark[] }[];
  initialTab?: LearningTab;
  /** A search result may select a game, but must never start or replace a round. */
  initialGame?: Game;
  studentName?: string;
  onBack: () => void;
  /** Move the containing app scroller back to the chosen passage after explicit navigation. */
  onScrollTop?: () => void;
  onTabChange?: (tab: LearningTab) => void;
  /** Open a prefilled message for the learner to review before sending it. */
  onShareDraft?: (imageDataUri: string) => void;
  onProgress?: (event: LearningProgress) => void;
}

export type Passage =
  | ({ kind: 'range' } & Assignment)
  | { kind: 'page'; page: number }
  | { kind: 'juz'; juz: number };

export type ReadingPosition = { passage: Passage; key: string };
export type ReaderSize = 'normal' | 'large' | 'larger';
export type RepeatCount = 1 | 3 | 5 | 7;
export type PracticeScene = 'lanterns' | 'flowers' | 'palms' | 'stars';
export type ReciteMode = 'single' | 'passage';
export type PlaybackPrefs = {
  reciterId: string;
  repeat: RepeatCount;
  mode: ReciteMode;
};
export type Exercise = 'missing' | 'order' | 'next' | 'listen';
export type Game = Exercise | 'match';

export type Countdown = {
  duration: number; // Whole seconds selected by the learner.
  remainingMs: number;
  endAt?: number; // Absolute time while running. Never write once per second.
};

export type QuizRound = {
  kind: 'quiz';
  exercise: Exercise;
  seed: number;
  count: number;
  keys: string[];
  wordNumbers?: Record<string, number[]>;
  retry?: number[];
  answers: number[][];
  selection: number[];
  checked: boolean;
};

export type RecallRound = {
  kind: 'recall';
  pending: string[];
  mastered: string[];
  mistakes: Record<string, number>;
  attempts: number;
  shown: boolean;
};
export type MatchSide = 'openings' | 'endings';
export type MatchRound = {
  kind: 'match';
  openings: string[];
  endings: string[];
  matched: string[];
  attempts: number;
  flipped?: { side: MatchSide; key: string };
  miss?: { openings: string; endings: string; firstSide?: MatchSide };
};
export type Practice = QuizRound | RecallRound | MatchRound;

export interface Notebook {
  version: 1;
  assignmentId: string;
  position: ReadingPosition;
  bookmarks: string[];
  difficult: string[];
  mastered: string[];
  words: LearningMark[];
  lanterns: {
    target: RepeatCount;
    scene?: PracticeScene;
    testLast?: boolean;
    /** Omitted on older notebooks, which loop until the selected goal. */
    auto?: boolean;
    pair: boolean;
    counts: Record<string, number>;
  };
  read: string[];
  boards: string[];
  size: ReaderSize;
  audio: PlaybackPrefs;
  timer: Countdown;
  practice?: Practice;
  latest?: {
    exercise: Game;
    first: string;
    last: string;
    correct: number;
    total: number;
  };
}
