/**
 * Speed Rush Mode:
 * Fast-paced timed questions with speed decay bonus.
 * Correct answers earn 100 base points + up to 50 speed bonus.
 * Hints deduct 25 points.
 */
import { isCorrectAnswer } from '../schemas.mjs';

export class SpeedRushEngine {
  constructor(room) {
    this.room = room;
    this.id = 'speed';
    this.name = 'Speed Rush';
  }

  initPlayer(player) {
    player.score = 0;
    player.speedBonuses = 0;
  }

  onQuestionStart() {
    // Standard initialization per question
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

    const clampedRatio = Math.max(0, Math.min(1, elapsedRatio));
    const speedBonus = Math.round(50 * clampedRatio);
    const hintPenalty = this.room.hintsUsed[player.id] ? 25 : 0;
    const points = Math.max(0, 100 + speedBonus - hintPenalty);

    player.score += points;
    player.speedBonuses += speedBonus;

    return {
      isCorrect: true,
      points,
      speedBonus,
      penalty: hintPenalty,
    };
  }

  onQuestionLock() {
    // Nothing special needed on lock
  }

  decorateSnapshot(snapshot) {
    snapshot.modeDetails = {
      type: 'speed',
      badge: '⚡ Speed Rush',
      description: 'Faster correct answers earn up to 50 extra points!',
    };
    return snapshot;
  }

  decoratePlayer(player, playerView) {
    playerView.speedBonuses = player.speedBonuses || 0;
    return playerView;
  }
}
