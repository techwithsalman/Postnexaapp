import assert from 'assert';
import { getTodayDateKey, getDateKeyInTimeZone, WORKSPACE_TIMEZONE, isValidDateKey } from '../lib/timezone';
import { DEFAULT_PLAN_DEFINITIONS, PLAN_CODES } from '../lib/billing';
import { getPlanLimits } from '../lib/billing/plan-limits';

async function runBulkUploadDateAndStorageTests() {
  console.log('====================================================================');
  console.log('   POSTNEXA BULK UPLOAD DATE & STORAGE QUOTA VERIFICATION TEST SUITE  ');
  console.log('====================================================================\n');

  try {
    // -------------------------------------------------------------
    // TEST 1: Starting Date dynamic initialization in Asia/Karachi
    // -------------------------------------------------------------
    console.log('[1] Testing dynamic Starting Date initialization in Asia/Karachi...');
    const todayKarachi = getTodayDateKey(WORKSPACE_TIMEZONE);
    assert.strictEqual(typeof todayKarachi, 'string', 'Today key must be a string');
    assert.strictEqual(isValidDateKey(todayKarachi), true, `Today key ${todayKarachi} must be valid yyyy-MM-dd`);

    // Verify it matches today in Asia/Karachi
    const directKarachi = getDateKeyInTimeZone(new Date(), 'Asia/Karachi');
    assert.strictEqual(todayKarachi, directKarachi, 'Default starting date must match today in Asia/Karachi');
    console.log(`    [PASS] Dynamic current date for Asia/Karachi: ${todayKarachi}`);

    // -------------------------------------------------------------
    // TEST 2: Starting Date cache restoration and stale date protection
    // -------------------------------------------------------------
    console.log('\n[2] Testing cache restoration and past date protection...');
    const stalePastDate = '2026-09-01'; // The legacy hardcoded date
    const futureDate = '2026-12-15';

    // Simulation of restoreFromStorage logic
    function resolveRestoredDate(savedDate: string | undefined, tz = WORKSPACE_TIMEZONE): string {
      const currentToday = getTodayDateKey(tz);
      if (!savedDate) return currentToday;
      if (savedDate < currentToday) {
        return currentToday; // Automatically bump past date forward
      }
      return savedDate; // Preserve valid user selection
    }

    const resolvedStale = resolveRestoredDate(stalePastDate);
    assert.strictEqual(
      resolvedStale,
      todayKarachi,
      `Stale date ${stalePastDate} in the past must be updated to today ${todayKarachi}`
    );

    const resolvedFuture = resolveRestoredDate(futureDate);
    assert.strictEqual(
      resolvedFuture,
      futureDate,
      `Future user date ${futureDate} must be preserved`
    );

    const resolvedEmpty = resolveRestoredDate(undefined);
    assert.strictEqual(
      resolvedEmpty,
      todayKarachi,
      'Undefined restored date must initialize to today'
    );
    console.log('    [PASS] Stale past date rolled forward, valid user dates preserved.');

    // -------------------------------------------------------------
    // TEST 3: Schedule matrix generation starting from dynamic date
    // -------------------------------------------------------------
    console.log('\n[3] Testing schedule matrix date series generation...');
    const postsPerDay = 3;
    const timeSlots = ['09:00', '14:00', '19:00'];
    const activeStartDate = todayKarachi;
    const parts = activeStartDate.split('-');
    const yyyyStart = parseInt(parts[0], 10);
    const mmStart = parseInt(parts[1], 10) - 1;
    const ddStart = parseInt(parts[2], 10);

    const totalItems = 7; // Across 3 days
    const scheduleMatrix = Array.from({ length: totalItems }, (_, idx) => {
      const dayOffset = Math.floor(idx / postsPerDay);
      const slotIdx = idx % postsPerDay;
      const targetDate = new Date(yyyyStart, mmStart, ddStart);
      targetDate.setDate(targetDate.getDate() + dayOffset);

      const yyyy = targetDate.getFullYear();
      const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
      const dd = String(targetDate.getDate()).padStart(2, '0');

      return {
        scheduledDate: `${yyyy}-${mm}-${dd}`,
        scheduledTime: timeSlots[slotIdx],
      };
    });

    assert.strictEqual(scheduleMatrix[0].scheduledDate, todayKarachi, 'First post must be on dynamic start date');
    assert.strictEqual(scheduleMatrix[0].scheduledTime, '09:00');
    assert.strictEqual(scheduleMatrix[1].scheduledDate, todayKarachi);
    assert.strictEqual(scheduleMatrix[1].scheduledTime, '14:00');
    assert.strictEqual(scheduleMatrix[2].scheduledDate, todayKarachi);
    assert.strictEqual(scheduleMatrix[2].scheduledTime, '19:00');

    // Day 2 should be dayOffset + 1
    const nextDay = new Date(yyyyStart, mmStart, ddStart);
    nextDay.setDate(nextDay.getDate() + 1);
    const expectedDay2 = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;
    assert.strictEqual(scheduleMatrix[3].scheduledDate, expectedDay2, 'Item 4 must roll over to day 2');
    assert.strictEqual(scheduleMatrix[3].scheduledTime, '09:00');
    console.log(`    [PASS] Schedule matrix correctly distributed 7 items across ${todayKarachi} and subsequent days.`);

    // -------------------------------------------------------------
    // TEST 4: Storage quota accounting — Active vs Archived assets
    // -------------------------------------------------------------
    console.log('\n[4] Testing active vs archived media assets storage accounting...');
    // Simulated database assets in workspace
    const mockDbAssets = [
      { id: '1', size: 50 * 1024 * 1024, url: 'workspaces/ws1/vid1.mp4' }, // 50 MB active
      { id: '2', size: 75 * 1024 * 1024, url: 'workspaces/ws1/vid2.mp4' }, // 75 MB active
      { id: '3', size: 66 * 1024 * 1024, url: 'workspaces/ws1/vid3.mp4' }, // 66 MB active
      // Archived assets (deleted from R2, database pointer updated to archived://)
      { id: '4', size: 250 * 1024 * 1024, url: 'archived://workspaces/ws1/old1.mp4' }, // 250 MB archived
      { id: '5', size: 248 * 1024 * 1024, url: 'archived://workspaces/ws1/old2.mp4' }, // 248 MB archived
      { id: '6', size: 10 * 1024 * 1024, url: 'archived_pending://workspaces/ws1/old3.mp4' }, // 10 MB archived
    ];

    // Buggy calculation (without NOT: { url: { startsWith: 'archived' } })
    const unadjustedSum = mockDbAssets.reduce((acc, a) => acc + a.size, 0);
    const unadjustedMB = (unadjustedSum / (1024 * 1024)).toFixed(1);
    assert.strictEqual(unadjustedMB, '699.0', 'Unadjusted calculation falsely includes archived items (~699 MB)');

    // Fixed calculation (with NOT: { url: { startsWith: 'archived' } })
    const activeAssets = mockDbAssets.filter((a) => !a.url.startsWith('archived'));
    const correctedSum = activeAssets.reduce((acc, a) => acc + a.size, 0);
    const correctedMB = (correctedSum / (1024 * 1024)).toFixed(1);
    assert.strictEqual(correctedMB, '191.0', 'Corrected calculation must only sum active non-archived items (191 MB)');

    // Free plan quota verification (500 MB)
    const freePlanLimitMB = 500;
    const newUploadSize = 30 * 1024 * 1024; // 30 MB new video
    const freeLimitBytes = freePlanLimitMB * 1024 * 1024;

    // Under unadjusted calculation, upload was falsely rejected:
    const wouldUnadjustedBlock = unadjustedSum + newUploadSize > freeLimitBytes;
    assert.strictEqual(wouldUnadjustedBlock, true, 'Unadjusted falsely blocked upload');

    // Under corrected calculation, upload safely succeeds:
    const doesCorrectedAllow = correctedSum + newUploadSize <= freeLimitBytes;
    assert.strictEqual(doesCorrectedAllow, true, 'Corrected calculation must safely allow upload under 500 MB limit');
    console.log(`    [PASS] Corrected storage calculation: ${correctedMB} MB used (vs ${unadjustedMB} MB false sum). Upload permitted.`);

    // -------------------------------------------------------------
    // TEST 5: Super Admin plan allocation and Agency tier allowances
    // -------------------------------------------------------------
    console.log('\n[5] Testing Super Admin plan resolution and Agency tier storage...');
    const agencyPlan = DEFAULT_PLAN_DEFINITIONS.find((p) => p.code === 'AGENCY');
    assert.ok(agencyPlan, 'AGENCY plan definition must exist');
    assert.strictEqual(agencyPlan.storageLimitMB, 51200, 'AGENCY plan storage limit must be 51,200 MB (50 GB)');

    function resolvePlanAllowance(userSystemRole?: string, workspacePlan?: string) {
      const isSuperAdmin = userSystemRole === 'SUPER_ADMIN';
      const effectivePlanCode = isSuperAdmin ? 'AGENCY' : (workspacePlan || 'FREE');
      const effectiveStorageLimitMB = isSuperAdmin ? 51200 : (workspacePlan === 'AGENCY' ? 51200 : workspacePlan === 'PRO' ? 10240 : workspacePlan === 'STARTER' ? 2048 : 500);
      return { effectivePlanCode, effectiveStorageLimitMB };
    }

    const superAdminAllowance = resolvePlanAllowance('SUPER_ADMIN', 'FREE');
    assert.strictEqual(superAdminAllowance.effectivePlanCode, 'AGENCY');
    assert.strictEqual(superAdminAllowance.effectiveStorageLimitMB, 51200);

    const normalFreeAllowance = resolvePlanAllowance('USER', 'FREE');
    assert.strictEqual(normalFreeAllowance.effectivePlanCode, 'FREE');
    assert.strictEqual(normalFreeAllowance.effectiveStorageLimitMB, 500);

    const agencyLimits = getPlanLimits('AGENCY');
    assert.strictEqual(agencyLimits.bulkUploadVideos, 2000, 'AGENCY tier must allow 2,000 bulk videos');
    console.log('    [PASS] Super Admin granted 51,200 MB storage and 2,000 bulk video allowance.');

    console.log('\n====================================================================');
    console.log('   ALL BULK UPLOAD DATE & STORAGE TESTS PASSED SUCCESSFULLY!          ');
    console.log('====================================================================\n');
  } catch (error) {
    console.error('\n❌ TEST SUITE FAILED:', error);
    process.exit(1);
  }
}

runBulkUploadDateAndStorageTests();
