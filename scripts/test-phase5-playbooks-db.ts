import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import pg from "pg";
import { installNoExternalFetchTrap } from "./offline-test-env.js";

const { prepareIsolatedDbEnv, assertDisposableTestDatabase } =
  await import("./test-db-guard.js");
const testDbUrl = prepareIsolatedDbEnv();
assert.ok(testDbUrl.length > 0);

const fetchTrap = installNoExternalFetchTrap("test-phase5-playbooks-db");

const { db, pool } = await import("../src/db/client.js");
const { playbookExecutions } = await import("../src/db/schema.js");
const {
  isPlaybookDbPersistenceEnabled,
  startPlaybookExecution,
  finishPlaybookExecution,
  updatePlaybookDeliveryStatus,
} = await import("../src/intelligence/playbooks/executor.js");

await assertDisposableTestDatabase(db);

const suffix = randomUUID();
const seed = Number.parseInt(suffix.replace(/-/g, "").slice(0, 8), 16) % 100000;
const chatId = 950000000 + seed;
let createdId: string | null = null;

const baselineRes = (await db.execute(
  sql`SELECT count(*)::int AS cnt FROM playbook_executions`
)) as { rows?: Array<{ cnt?: number }> };
const baselineCount = Number(baselineRes.rows?.[0]?.cnt ?? 0);

assert.equal(
  isPlaybookDbPersistenceEnabled(),
  false,
  "Expected executor DB persistence to stay disabled under NODE_ENV=test"
);
const prevNodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "development";
assert.equal(isPlaybookDbPersistenceEnabled(), true);

try {
  const started = await startPlaybookExecution({
    chatId,
    telegramUpdateId: 700001,
    telegramMessageId: 800001,
    originalMessage: `phase5 db verify ${suffix}`,
    normalizedMessage: `phase5 db verify ${suffix}`,
    languageResourceVersion: "test",
    interpretationSource: "deterministic",
    playbookId: "research-methodology",
    playbookVersion: "1.0.0",
    intent: "GET_RESEARCH_INFORMATION",
    inputSummary: {
      topic: "phase5",
      selectionReason: 'Single active candidate "research-methodology" for intent GET_RESEARCH_INFORMATION',
      rejectedRecommendations: [
        {
          playbookId: "research-library",
          reason: 'Playbook "research-library" has status "planned" and cannot execute',
          source: "recommended",
        },
      ],
      capabilityCheck: {
        passed: true,
        required: ["stored_news", "document_search", "gemini_analysis"],
        missing: [],
      },
      approvalCheck: {
        required: null,
        declared: false,
        confirmed: false,
      },
      frontmatterValidated: true,
      validatedAssets: ["news-source-evaluation", "quality-gate-checklist"],
    },
    capabilitiesInvoked: ["searchStoredNews"],
  });

  createdId = started.id;
  assert.equal(started.durablyRecorded, true);

  const finished = await finishPlaybookExecution(started, {
    capabilitiesInvoked: ["searchStoredNews", "gemini_analysis"],
    qualityChecks: [
      {
        id: "evidence_basis_disclosed",
        label: "Evidence basis disclosed",
        outcome: "passed",
        evidence: "Synthetic Phase 5 DB verification",
      },
    ],
    deliveryStatus: "pending",
  });
  assert.equal(finished.durablyRecorded, true);
  assert.equal(finished.status, "completed");

  await updatePlaybookDeliveryStatus(started.id, {
    deliveryStatus: "delivered",
    error: null,
  });

  // Read back using a completely fresh pg.Client connection to prove durable commit.
  const verifyClient = new pg.Client({ connectionString: testDbUrl });
  await verifyClient.connect();
  try {
    const readBack = await verifyClient.query(
      `SELECT playbook_id, status, delivery_status, input_summary, capabilities_invoked
       FROM playbook_executions WHERE id = $1`,
      [started.id]
    );
    assert.equal(readBack.rows.length, 1);
    const row = readBack.rows[0]!;
    assert.equal(row.playbook_id, "research-methodology");
    assert.equal(row.status, "completed");
    assert.equal(row.delivery_status, "delivered");
    assert.equal(row.input_summary.frontmatterValidated, true);
    assert.equal(row.input_summary.rejectedRecommendations.length, 1);
    assert.equal(row.input_summary.rejectedRecommendations[0].playbookId, "research-library");
    assert.deepEqual(row.input_summary.capabilityCheck, {
      passed: true,
      required: ["stored_news", "document_search", "gemini_analysis"],
      missing: [],
    });
    assert.deepEqual(row.input_summary.validatedAssets, ["news-source-evaluation", "quality-gate-checklist"]);
    assert.deepEqual(row.capabilities_invoked, ["searchStoredNews", "gemini_analysis"]);
  } finally {
    await verifyClient.end();
  }

  console.log("PASS playbook_executions persists enriched Phase 5 inputSummary and final delivery status");
} finally {
  process.env.NODE_ENV = prevNodeEnv;
  if (createdId) {
    await db.delete(playbookExecutions).where(eq(playbookExecutions.id, createdId));
  }
  const afterRes = (await db.execute(
    sql`SELECT count(*)::int AS cnt FROM playbook_executions`
  )) as { rows?: Array<{ cnt?: number }> };
  const afterCount = Number(afterRes.rows?.[0]?.cnt ?? 0);
  await pool.end();
  assert.equal(afterCount, baselineCount, `Expected baseline playbook_executions count ${baselineCount}, got ${afterCount}`);
}

assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
fetchTrap.restore();
console.log(`PASS teardown restored baseline playbook_executions count=${baselineCount} (0 outbound HTTP requests)`);
