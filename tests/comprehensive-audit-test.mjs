import assert from 'node:assert/strict';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { localStore } from '../server/db.mjs';

// Cryptographic primitives mirror server/auth.mjs for node-native execution
function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = scryptSync(password, salt, 64);
  return `${salt}:${derivedKey.toString('hex')}`;
}

function verifyPassword(password, combinedHash) {
  try {
    const [salt, key] = combinedHash.split(':');
    if (!salt || !key) return false;
    const keyBuffer = Buffer.from(key, 'hex');
    const derivedKey = scryptSync(password, salt, 64);
    return timingSafeEqual(keyBuffer, derivedKey);
  } catch {
    return false;
  }
}

function generateSessionToken() {
  return randomBytes(32).toString('hex');
}

/**
 * Quiz Arena Comprehensive Unit & Security Test Suite
 * Evaluates core cryptographic, persistence, scoring, and security guarantees.
 */

async function runComprehensiveTests() {
  console.log('\n======================================================');
  console.log('  QUIZ ARENA COMPREHENSIVE PLATFORM VERIFICATION TEST');
  console.log('======================================================\n');

  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try {
      fn();
      console.log(`  ✓ ${name}`);
      passed += 1;
    } catch (err) {
      console.error(`  ✗ ${name}: ${err.message}`);
      failed += 1;
    }
  }

  // --- 1. Cryptography & Password Hashing ---
  console.log('1. Verifying Cryptography & Authentication Primitives:');
  test('Password hash produces unique salt and scrypt digest', () => {
    const pw = 'SecureStudentPass2026!';
    const hash1 = hashPassword(pw);
    const hash2 = hashPassword(pw);
    assert.notEqual(hash1, hash2, 'Salts must be unique per invocation');
    assert.equal(verifyPassword(pw, hash1), true, 'Valid password verification');
    assert.equal(verifyPassword('WrongPass', hash1), false, 'Wrong password rejected');
  });

  test('Session tokens are cryptographically random 64-char hex strings', () => {
    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    assert.equal(t1.length, 64);
    assert.notEqual(t1, t2);
  });

  // --- 2. Database & LocalStore Operations ---
  console.log('\n2. Verifying Authoritative Data Persistence Layer:');
  const testEmail = `testuser_${Date.now()}@arena.test`;
  let createdUser = null;

  test('User creation and profile initialization', () => {
    createdUser = localStore.createUser({
      email: testEmail,
      passwordHash: hashPassword('TestPass123'),
      name: 'Verification Bot',
      role: 'user',
    });
    assert.ok(createdUser.id);
    assert.equal(createdUser.email, testEmail);

    const profile = localStore.getUserProfile(createdUser.id);
    assert.ok(profile);
    assert.equal(profile.xp, 0);
    assert.equal(profile.level, 1);
  });

  test('XP ledger awards and automatic level calculation', () => {
    assert.ok(createdUser);
    localStore.addXp(createdUser.id, 600);
    const profile = localStore.getUserProfile(createdUser.id);
    assert.equal(profile.xp, 600);
    assert.equal(profile.level, Math.floor(600 / 250) + 1); // Level 3
  });

  test('Achievement catalogue and progress are server-derived', () => {
    assert.ok(createdUser);
    const progress = localStore.getAchievementProgress(createdUser.id);
    assert.ok(progress.length >= 5);
    assert.equal(progress.some((item) => item.achievement.id === 'five-games'), true);
    assert.equal(progress.some((item) => item.unlocked), false);
  });

  test('Session creation, token lookup and expiration handling', () => {
    assert.ok(createdUser);
    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60);
    localStore.createSession(createdUser.id, token, expiresAt);

    const sessionLookup = localStore.findSessionByToken(token);
    assert.ok(sessionLookup);
    assert.equal(sessionLookup.user.id, createdUser.id);

    localStore.deleteSession(token);
    assert.equal(localStore.findSessionByToken(token), null);
  });

  // --- 3. Quiz Management & Security ---
  console.log('\n3. Verifying Quiz Management & Privacy Guardrails:');
  let testQuiz = null;
  let testClassroom = null;

  test('Quiz creation and question storage', () => {
    testQuiz = localStore.saveQuiz({
      title: 'Verification Quiz on Thermodynamics',
      description: 'Entropy, enthalpy and heat engines',
      subject: 'Science',
      difficulty: 'Hard',
      creatorId: createdUser?.id,
      questions: [
        {
          prompt: 'What is the absolute zero temperature in Celsius?',
          options: ['-273.15°C', '0°C', '-100°C', '-459.67°C'],
          correctIndex: 0,
          explanation: '0 Kelvin corresponds to exactly -273.15°C.',
          hints: ['Think of Lord Kelvin scale.'],
          timeLimit: 20,
        },
      ],
    });
    assert.ok(testQuiz.id);
    assert.equal(testQuiz.questions.length, 1);
    assert.equal(testQuiz.questions[0].correctIndex, 0);
  });

  test('Classroom creation, invite code and student roster join', () => {
    assert.ok(createdUser);
    testClassroom = localStore.createClassroom({
      educatorId: createdUser.id,
      name: 'Physics Batch Alpha',
      subject: 'Science',
    });
    assert.ok(testClassroom.id);
    assert.ok(testClassroom.code);

    const joinResult = localStore.joinClassroom(createdUser.id, testClassroom.code);
    assert.equal(joinResult.ok, true);

    const members = localStore.getClassroomMembers(testClassroom.id);
    assert.equal(members.length, 1);
    assert.equal(members[0].studentName, 'Verification Bot');
  });

  test('Classroom assignment enforces quiz ownership and persists schedule', () => {
    assert.ok(createdUser && testQuiz && testClassroom);
    const dueAt = new Date(Date.now() + 86_400_000).toISOString();
    const assignment = localStore.createClassroomAssignment({
      classroomId: testClassroom.id,
      quizId: testQuiz.id,
      educatorId: createdUser.id,
      dueAt,
    });
    assert.equal(assignment.ok, true);
    assert.equal(assignment.assignment.dueAt, dueAt);
    const visible = localStore.getClassroomAssignments(testClassroom.id, createdUser.id);
    assert.equal(visible.ok, true);
    assert.equal(visible.assignments.length, 1);
    assert.equal(visible.assignments[0].quiz.id, testQuiz.id);
  });

  test('Classroom analytics are owner-scoped and aggregate assignments', () => {
    assert.ok(createdUser && testClassroom);
    const analytics = localStore.getClassroomAnalytics(testClassroom.id, createdUser.id);
    assert.equal(analytics.ok, true);
    assert.equal(analytics.summary.enrolledStudents, 1);
    assert.equal(analytics.summary.assignments, 1);
    assert.equal(analytics.assignments[0].completions, 0);
    const unauthorized = localStore.getClassroomAnalytics(testClassroom.id, 'not-the-educator');
    assert.equal(unauthorized.ok, false);
  });

  test('Leaderboard generation ordered by total XP', () => {
    const leaderboard = localStore.getLeaderboard(5);
    assert.ok(Array.isArray(leaderboard));
    assert.ok(leaderboard.length >= 1);
    for (let i = 0; i < leaderboard.length - 1; i += 1) {
      assert.ok(leaderboard[i].xp >= leaderboard[i + 1].xp, 'Leaderboard must be sorted descending');
    }
  });

  test('Content reporting mechanism and status update', () => {
    assert.ok(testQuiz);
    const report = localStore.createReport({
      reporterId: createdUser?.id,
      targetType: 'quiz',
      targetId: testQuiz.id,
      reason: 'Testing moderation pipeline functionality',
    });
    assert.ok(report.id);
    assert.equal(report.status, 'pending');

    const updated = localStore.updateReportStatus(report.id, 'resolved');
    assert.equal(updated.status, 'resolved');
  });

  test('Administrative suspension can be restored and is auditable', () => {
    assert.ok(createdUser);
    const suspended = localStore.updateUserSuspension(createdUser.id, true, 'Verification suspension');
    assert.equal(suspended.suspensionReason, 'Verification suspension');
    assert.ok(suspended.suspendedAt);
    const restored = localStore.updateUserSuspension(createdUser.id, false);
    assert.equal(restored.suspendedAt, null);
    assert.equal(localStore.getAuditLogs(5).every((log) => !log.metadata?.password), true);
  });

  test('User account deletion and data purge (DPDP compliance)', () => {
    assert.ok(createdUser);
    const deleteOk = localStore.deleteUser(createdUser.id);
    assert.equal(deleteOk, true);
    assert.equal(localStore.findUserById(createdUser.id), null);
    assert.equal(localStore.getUserProfile(createdUser.id), null);
  });

  console.log(`\n======================================================`);
  console.log(`  TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log(`======================================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runComprehensiveTests();
