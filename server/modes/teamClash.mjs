/**
 * Team Clash Mode:
 * Players are divided into teams (e.g. Crimson Phoenix vs. Azure Dragons).
 * Individual answers add points to their team's aggregate score.
 * Live scoreboard displays both Team standings and Individual MVP rankings.
 */
import { isCorrectAnswer } from '../schemas.mjs';

export class TeamClashEngine {
  constructor(room) {
    this.room = room;
    this.id = 'team';
    this.name = 'Team Clash';
    this.teams = [
      { id: 'crimson', name: 'Crimson Phoenix', color: '#ff795d', icon: '🔥', score: 0 },
      { id: 'azure', name: 'Azure Dragons', color: '#9bd7f5', icon: '❄️', score: 0 },
    ];
  }

  initPlayer(player, requestedTeamId) {
    player.score = 0;
    // Auto-balance teams if requested team not specified or unbalanced
    if (requestedTeamId && this.teams.some((t) => t.id === requestedTeamId)) {
      player.teamId = requestedTeamId;
    } else {
      const crimsonCount = [...this.room.players.values()].filter((p) => p.teamId === 'crimson').length;
      const azureCount = [...this.room.players.values()].filter((p) => p.teamId === 'azure').length;
      player.teamId = crimsonCount <= azureCount ? 'crimson' : 'azure';
    }
  }

  onQuestionStart() {
    // Question start
  }

  scoreAnswer(player, answerIndex, question, elapsedRatio) {
    const isCorrect = isCorrectAnswer(question, answerIndex);
    if (!isCorrect) {
      return {
        isCorrect: false,
        points: 0,
        teamScore: this.getTeamScore(player.teamId),
      };
    }

    const clampedRatio = Math.max(0, Math.min(1, elapsedRatio));
    const speedBonus = Math.round(40 * clampedRatio);
    const hintPenalty = this.room.hintsUsed[player.id] ? 20 : 0;
    const points = Math.max(0, 100 + speedBonus - hintPenalty);

    player.score += points;

    // Add to team score
    const team = this.teams.find((t) => t.id === player.teamId);
    if (team) {
      team.score += points;
    }

    return {
      isCorrect: true,
      points,
      teamId: player.teamId,
      teamScore: team ? team.score : 0,
    };
  }

  getTeamScore(teamId) {
    const team = this.teams.find((t) => t.id === teamId);
    return team ? team.score : 0;
  }

  onQuestionLock() {
    // Recalculate team scores to ensure exact sync
    for (const team of this.teams) {
      team.score = [...this.room.players.values()]
        .filter((p) => p.teamId === team.id)
        .reduce((sum, p) => sum + p.score, 0);
    }
  }

  decorateSnapshot(snapshot) {
    const teamsWithCounts = this.teams.map((team) => {
      const members = [...this.room.players.values()].filter((p) => p.teamId === team.id);
      return {
        ...team,
        memberCount: members.length,
        score: members.reduce((sum, p) => sum + p.score, 0),
      };
    }).sort((a, b) => b.score - a.score);

    snapshot.modeDetails = {
      type: 'team',
      badge: '⚔️ Team Clash',
      description: 'Your answers score points for your team! Compete for the team championship.',
      teams: teamsWithCounts,
    };
    return snapshot;
  }

  decoratePlayer(player, playerView) {
    playerView.teamId = player.teamId || 'crimson';
    const team = this.teams.find((t) => t.id === playerView.teamId);
    playerView.teamName = team ? team.name : 'Unknown';
    playerView.teamColor = team ? team.color : '#ccc';
    return playerView;
  }
}
