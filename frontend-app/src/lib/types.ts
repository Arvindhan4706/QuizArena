export type ModeId = "speed" | "mystery" | "survival" | "team";
export type QuestionType = "quiz" | "truefalse" | "poll" | "type_answer" | "slider" | "ordering" | "word_cloud";
export type PointsType = "standard" | "double" | "none";
export type Difficulty = "Easy" | "Medium" | "Hard";
export type TeamId = "crimson" | "cobalt";
export type AntiCheat = "standard" | "strict" | "tournament";
export type BotSkill = "easy" | "normal" | "hard";
export type DisplayMode = "smartboard_only" | "player_and_smartboard" | "smartboard_question_private_options";
export type ProgressionMode = "manual" | "auto";

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  options: string[];
  correct: number[];
  acceptedAnswers?: string[];
  sliderMin?: number;
  sliderMax?: number;
  sliderCorrect?: number;
  sliderTolerance?: number;
  explanation?: string;
  timeLimit: number;
  points: PointsType;
  clues: string[];
  media?: string; // emoji, image URL, or video URL
  mediaType?: "none" | "image" | "video";
}

export interface QuizCover {
  emoji: string;
  theme: number;
  imageUrl?: string;
}

export interface Quiz {
  id: string;
  title: string;
  description: string;
  subject: string;
  difficulty: Difficulty;
  cover: QuizCover;
  coverUrl?: string;
  questions: Question[];
  author: string;
  plays: number;
  createdAt: number;
  updatedAt: number;
  isSeed?: boolean;
  isPublished?: boolean;
  creatorId?: string | null;
}

export interface PlayerAnswer {
  choice: number;
  timeMs: number;
  correct: boolean;
}

export interface Player {
  id: string;
  name: string;
  avatar: string;
  isBot: boolean;
  team?: TeamId;
  score: number;
  streak: number;
  bestStreak: number;
  correctCount: number;
  lives: number;
  eliminated: boolean;
  eliminatedAt?: number;
  answers: Record<number, PlayerAnswer>;
  lastPoints: number;
  lastCorrect: boolean | null;
  lastBonus: string[];
  powerUps: { fifty: boolean; boost: boolean };
  boostActive: boolean;
  fiftyRemoved: number[];
  revealedClues: string[];
  rank: number;
  prevRank: number;
  joinedAt: number;
  disconnected?: boolean;
  violationCount?: number;
  warned?: boolean;
  skill?: number;
}

export interface GameSettings {
  maxPlayers: number;
  lives: number;
  antiCheat: AntiCheat;
  shuffleOptions: boolean;
  shuffleQuestions: boolean;
  bots: number;
  botSkill: BotSkill;
  displayMode?: DisplayMode;
  progressionMode?: ProgressionMode;
  smartBoardMode?: boolean;
}

export type Phase = "lobby" | "intro" | "question" | "answering" | "reveal" | "scoreboard" | "podium";

export interface ResponseBreakdownItem {
  label: string;
  count: number;
}

export interface CheatAlert {
  id: string;
  playerId: string;
  playerName: string;
  avatar?: string;
  roomCode: string;
  activityType: string;
  activityLabel: string;
  questionNumber: number;
  timestamp: string;
  previousViolations: number;
  totalViolations: number;
  status: string;
  dismissed: boolean;
  warned: boolean;
}

export interface TeacherReport {
  students: {
    rank: number;
    nickname: string;
    score: number;
    correct: number;
    totalGraded: number;
    accuracyPct: number;
    violations: number;
    status: string;
  }[];
  questions: {
    number: number;
    id: string;
    type: string;
    prompt: string;
    answered: number;
    correct: number;
    correctPct: number;
    topResponse: string;
  }[];
}

export interface PublicQuestion {
  id: string;
  type: QuestionType;
  text: string;
  options: string[];
  correct: number[] | null;
  acceptedAnswers?: string[];
  sliderMin?: number;
  sliderMax?: number;
  sliderCorrect?: number;
  sliderTolerance?: number;
  correctOrder?: string[];
  optionCounts?: number[];
  responseBreakdown?: ResponseBreakdownItem[] | null;
  explanation?: string;
  timeLimit: number;
  points: PointsType;
  clueCount: number;
  media?: string;
  mediaType?: "none" | "image" | "video";
}

export interface GameState {
  pin: string;
  quizId: string;
  quizTitle: string;
  quizCover: QuizCover;
  questions: Question[];
  mode: ModeId;
  settings: GameSettings;
  phase: Phase;
  qIndex: number;
  phaseStartedAt: number;
  phaseEndsAt: number | null;
  players: Player[];
  locked: boolean;
  teamStreak: Record<TeamId, number>;
  teamBonus: Record<TeamId, number>;
  fastestId: string | null;
  endedEarly: boolean;
  createdAt: number;
  teacherReport?: TeacherReport;
  podiumStage?: number;
  podiumAuto?: boolean;
  smartBoardMode?: boolean;
  displayMode?: DisplayMode;
  progressionMode?: ProgressionMode;
}

export interface PublicGameState {
  pin: string;
  quizTitle: string;
  mode: ModeId;
  phase: Phase;
  qIndex: number;
  totalQuestions: number;
  phaseStartedAt: number;
  phaseEndsAt: number | null;
  question: PublicQuestion | null;
  players: Player[];
  settings: GameSettings;
  locked: boolean;
  teamStreak: Record<TeamId, number>;
  teamBonus: Record<TeamId, number>;
  fastestId: string | null;
  answered?: number;
  smartBoardMode?: boolean;
  displayMode?: DisplayMode;
  progressionMode?: ProgressionMode;
  autoAdvanceDelayMs?: number;
  autoAdvanceAt?: number | null;
  resultsStage?: "graph" | "scoreboard" | null;
  resultsStageEndsAt?: number | null;
  podiumStage?: number;
  podiumAuto?: boolean;
  paused?: boolean;
  teacherReport?: TeacherReport;
}

export interface Profile {
  nickname: string;
  avatar: string;
}

export interface HistoryEntry {
  id: string;
  quizTitle: string;
  mode: ModeId;
  role: "host" | "player";
  rank: number;
  players: number;
  score: number;
  correct: number;
  total: number;
  bestStreak: number;
  playedAt: number;
}
