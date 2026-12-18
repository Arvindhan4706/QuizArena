/**
 * Mystery Quest Mode:
 * Questions are presented as mysteries with progressive clues.
 * Base reward starts at 200 points.
 * Each progressive clue requested deducts 35 points from the available pool.
 * Quick solves without clues earn maximum bounty.
 */
import { isCorrectAnswer } from '../schemas.mjs';

export class MysteryQuestEngine {
  constructor(room) {
    this.room = room;
    this.id = 'mystery';
    this.name = 'Mystery Quest';
    this.playerClues = new Map(); // playerId -> string[]
  }

  initPlayer(player) {
    player.score = 0;
    player.cluesUsed = 0;
  }

  onQuestionStart() {
    this.playerClues.clear();
  }

  requestClue(player, question) {
    const revealed = this.playerClues.get(player.id) || [];
    const hints = question.hints || [];
    if (revealed.length >= hints.length) {
      return { ok: false, error: 'All clues have already been revealed for this question.' };
    }

    const nextClue = hints[revealed.length];
    revealed.push(nextClue);
    this.playerClues.set(player.id, revealed);
    player.cluesUsed = (player.cluesUsed || 0) + 1;

    return {
      ok: true,
      clue: nextClue,
      clueNumber: revealed.length,
      totalClues: hints.length,
      penalty: 35,
    };
  }

  scoreAnswer(player, answerIndex, question, elapsedRatio) {
    const isCorrect = isCorrectAnswer(question, answerIndex);
    if (!isCorrect) {
      return {
        isCorrect: false,
        points: 0,
        speedBonus: 0,
        penalty: 0,
      };
    }

    const cluesRevealed = (this.playerClues.get(player.id) || []).length;
    const clueDeduction = cluesRevealed * 35;
    const clampedRatio = Math.max(0, Math.min(1, elapsedRatio));
    const speedBonus = Math.round(25 * clampedRatio);
    const points = Math.max(40, 200 - clueDeduction + speedBonus);

    player.score += points;

    return {
      isCorrect: true,
      points,
      speedBonus,
      cluesUsed: cluesRevealed,
      penalty: clueDeduction,
    };
  }

  onQuestionLock() {
    // Reveal all clues during results
  }

  decorateSnapshot(snapshot) {
    snapshot.modeDetails = {
      type: 'mystery',
      badge: '🔎 Mystery Quest',
      description: 'Request progressive clues to solve the mystery, but each clue costs 35 points!',
    };
    return snapshot;
  }

  decoratePlayer(player, playerView) {
    playerView.cluesUsed = (this.playerClues.get(player.id) || []).length;
    return playerView;
  }
}
