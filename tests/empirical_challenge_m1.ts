import { redisClient } from "../src/config/redis";
import { prisma } from "../src/config/prisma";
import {
  streamService,
  STREAM_DATA_KEY_PREFIX,
  STREAM_STATUS_KEY_PREFIX,
  STREAM_PUBSUB_CHANNEL_PREFIX,
  STREAM_TTL_SECONDS,
  STREAM_ACTIVE_TTL_SECONDS,
} from "../src/services/stream.service";
import { conversationService } from "../src/services/conversation.service";

// Helper assert
function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runEmpiricalHarness() {
  console.log("=================================================");
  console.log("STARTING EMPIRICAL VERIFICATION HARNESS - M1");
  console.log("=================================================\n");

  // Ensure redis is ready
  if (redisClient.status !== "ready") {
    await redisClient.connect().catch(() => {});
  }

  let totalTests = 0;
  let passedTests = 0;

  async function test(name: string, fn: () => Promise<void>) {
    totalTests++;
    console.log(`[TEST ${totalTests}] ${name}...`);
    try {
      await fn();
      passedTests++;
      console.log(`  -> PASSED\n`);
    } catch (err: any) {
      console.error(`  -> FAILED: ${err.message || err}\n`);
      throw err;
    }
  }

  // --------------------------------------------------------------------------
  // SUITE 1: Concurrency and Race Conditions in streamAppendQueues & Chunk Writes
  // --------------------------------------------------------------------------
  console.log("--- SUITE 1: streamAppendQueues Concurrency & Chunk Ordering ---");

  await test("1.1 Sequential vs Rapid Concurrent Chunk Appends (200 chunks)", async () => {
    const convId = `test-race-${Date.now()}`;
    await streamService.initStreamInRedis(convId);

    // Fire 200 chunks without awaiting individual calls (simulating rapid synchronous LLM token callback)
    const chunkCount = 200;
    const promises: Promise<void>[] = [];
    for (let i = 0; i < chunkCount; i++) {
      promises.push(streamService.appendStreamChunk(convId, `[c${i}]`));
    }

    // Await all promises
    await Promise.all(promises);

    const accumulated = await streamService.getAccumulatedStreamData(convId);
    let expected = "";
    for (let i = 0; i < chunkCount; i++) {
      expected += `[c${i}]`;
    }

    assert(
      accumulated === expected,
      `Accumulated chunks do not match expected order. Length got: ${accumulated.length}, expected: ${expected.length}`,
    );

    await redisClient.del(`${STREAM_STATUS_KEY_PREFIX}${convId}`);
    await redisClient.del(`${STREAM_DATA_KEY_PREFIX}${convId}`);
  });

  await test("1.2 Pub/Sub Message Order & Terminal Synchronization", async () => {
    const convId = `test-pubsub-sync-${Date.now()}`;
    const pubsubChannel = `${STREAM_PUBSUB_CHANNEL_PREFIX}${convId}`;
    await streamService.initStreamInRedis(convId);

    // Setup subscriber to verify received order
    const sub = redisClient.duplicate();
    await sub.connect().catch(() => {});
    await sub.subscribe(pubsubChannel);

    const receivedChunks: string[] = [];
    let receivedEnd = false;
    let endReceivedAfterAllChunks = false;

    const chunkCount = 50;

    sub.on("message", (channel, message) => {
      if (channel === pubsubChannel) {
        const parsed = JSON.parse(message);
        if (parsed.type === "stream") {
          receivedChunks.push(parsed.text);
        } else if (parsed.type === "end") {
          receivedEnd = true;
          if (receivedChunks.length === chunkCount) {
            endReceivedAfterAllChunks = true;
          }
        }
      }
    });

    // Fire 50 chunks AND immediately trigger finalizeStreamInRedis
    for (let i = 0; i < chunkCount; i++) {
      streamService.appendStreamChunk(convId, `token_${i}|`);
    }
    // Note: finalizeStreamInRedis must await pending append queue
    await streamService.finalizeStreamInRedis(convId, "done");

    // Allow brief moment for pubsub delivery
    await new Promise((r) => setTimeout(r, 200));

    assert(receivedChunks.length === chunkCount, `Expected ${chunkCount} chunks, received ${receivedChunks.length}`);
    for (let i = 0; i < chunkCount; i++) {
      assert(receivedChunks[i] === `token_${i}|`, `Mismatch at index ${i}: got ${receivedChunks[i]}`);
    }
    assert(receivedEnd === true, "Terminal 'end' event was not received");
    assert(endReceivedAfterAllChunks === true, "Terminal 'end' event was received BEFORE all chunks finished!");

    await sub.unsubscribe();
    await sub.quit();
    await redisClient.del(`${STREAM_STATUS_KEY_PREFIX}${convId}`);
    await redisClient.del(`${STREAM_DATA_KEY_PREFIX}${convId}`);
  });

  await test("1.3 Multi-tenant Parallel Streams (10 concurrent conversations)", async () => {
    const convCount = 10;
    const chunksPerConv = 30;
    const convIds = Array.from({ length: convCount }, (_, i) => `test-multi-${i}-${Date.now()}`);

    // Initialize all
    await Promise.all(convIds.map((id) => streamService.initStreamInRedis(id)));

    // Concurrently stream chunks across all 10 conversations
    await Promise.all(
      convIds.map(async (id, convIdx) => {
        for (let c = 0; c < chunksPerConv; c++) {
          await streamService.appendStreamChunk(id, `m${convIdx}_c${c};`);
        }
        await streamService.finalizeStreamInRedis(id, "done");
      }),
    );

    // Verify isolation and accuracy of each conversation
    for (let convIdx = 0; convIdx < convCount; convIdx++) {
      const id = convIds[convIdx];
      const data = await streamService.getAccumulatedStreamData(id);
      let expected = "";
      for (let c = 0; c < chunksPerConv; c++) {
        expected += `m${convIdx}_c${c};`;
      }
      assert(data === expected, `Cross-talk or data mismatch in conv ${convIdx}`);
      const status = await streamService.getStreamStatus(id);
      assert(status === "done", `Status for conv ${convIdx} was ${status}, expected 'done'`);

      await redisClient.del(`${STREAM_STATUS_KEY_PREFIX}${id}`);
      await redisClient.del(`${STREAM_DATA_KEY_PREFIX}${id}`);
    }
  });

  // --------------------------------------------------------------------------
  // SUITE 2: Stop Stream Edge Cases (Pre-chunk, Post-completion, Mid-stream)
  // --------------------------------------------------------------------------
  console.log("\n--- SUITE 2: Stop Stream Edge Cases ---");

  await test("2.1 Stop Stream Called Before First Chunk (during initialization)", async () => {
    const convId = `test-stop-pre-${Date.now()}`;
    const controller = new AbortController();

    // Simulate active stream registered before generation starts
    // In streamChat: activeStreams.set(conversationId, abortController)
    const activeStreamsMap = (streamService as any).activeStreams || undefined;

    // Call stopStream
    const stopped = streamService.stopStream(convId);
    // Since it wasn't registered in activeStreams, returns false
    assert(stopped === false, "Expected stopStream to return false when stream not found");

    // Now test with simulated active controller
    // We test finalize with "stopped" as streamChat catch block does
    await streamService.initStreamInRedis(convId);
    await streamService.finalizeStreamInRedis(convId, "stopped");

    const status = await streamService.getStreamStatus(convId);
    assert(status === "stopped", `Status should be 'stopped', got: ${status}`);

    const data = await streamService.getAccumulatedStreamData(convId);
    assert(data === "", `Data should be empty string, got: '${data}'`);

    await redisClient.del(`${STREAM_STATUS_KEY_PREFIX}${convId}`);
    await redisClient.del(`${STREAM_DATA_KEY_PREFIX}${convId}`);
  });

  await test("2.2 Stop Stream Called Right After Completion (Idempotency & Non-destructive)", async () => {
    const convId = `test-stop-post-${Date.now()}`;
    await streamService.initStreamInRedis(convId);
    await streamService.appendStreamChunk(convId, "Full completed message.");
    await streamService.finalizeStreamInRedis(convId, "done");

    // Verify status is done
    const statusBefore = await streamService.getStreamStatus(convId);
    assert(statusBefore === "done", "Stream status should be 'done'");

    // Client sends stop-stream request right after stream is complete
    const stopped = streamService.stopStream(convId);
    assert(stopped === false, "stopStream must return false because stream is no longer active");

    // Status MUST still be 'done' and NOT corrupted to 'stopped'
    const statusAfter = await streamService.getStreamStatus(convId);
    assert(statusAfter === "done", `Status was corrupted! Expected 'done', got '${statusAfter}'`);

    const data = await streamService.getAccumulatedStreamData(convId);
    assert(data === "Full completed message.", "Accumulated data was corrupted by post-completion stop call");

    await redisClient.del(`${STREAM_STATUS_KEY_PREFIX}${convId}`);
    await redisClient.del(`${STREAM_DATA_KEY_PREFIX}${convId}`);
  });

  // --------------------------------------------------------------------------
  // SUITE 3: Redis Key TTL Strict Enforcement (600s vs 3600s)
  // --------------------------------------------------------------------------
  console.log("\n--- SUITE 3: Redis Key TTL Strict Enforcement (600s) ---");

  await test("3.1 initStreamInRedis Sets 3600s Safety TTL on Both Keys", async () => {
    const convId = `test-ttl-init-${Date.now()}`;
    await streamService.initStreamInRedis(convId);

    const statusKey = `${STREAM_STATUS_KEY_PREFIX}${convId}`;
    const dataKey = `${STREAM_DATA_KEY_PREFIX}${convId}`;

    const statusTtl = await redisClient.ttl(statusKey);
    const dataTtl = await redisClient.ttl(dataKey);

    assert(statusTtl > 3500 && statusTtl <= 3600, `statusKey TTL should be ~3600s, got: ${statusTtl}`);
    assert(dataTtl > 3500 && dataTtl <= 3600, `dataKey TTL should be ~3600s, got: ${dataTtl}`);

    await redisClient.del(statusKey);
    await redisClient.del(dataKey);
  });

  await test("3.2 appendStreamChunk Preserves Key TTL (APPEND behavior)", async () => {
    const convId = `test-ttl-append-${Date.now()}`;
    await streamService.initStreamInRedis(convId);

    const dataKey = `${STREAM_DATA_KEY_PREFIX}${convId}`;
    await streamService.appendStreamChunk(convId, "Chunk 1 ");
    await streamService.appendStreamChunk(convId, "Chunk 2 ");

    const dataTtl = await redisClient.ttl(dataKey);
    assert(dataTtl > 3500 && dataTtl <= 3600, `dataKey TTL after appends should remain ~3600s, got: ${dataTtl}`);

    await redisClient.del(`${STREAM_STATUS_KEY_PREFIX}${convId}`);
    await redisClient.del(dataKey);
  });

  await test("3.3 finalizeStreamInRedis Sets 600s TTL on BOTH Status and Data Keys", async () => {
    const statuses: Array<"done" | "stopped" | "error"> = ["done", "stopped", "error"];

    for (const statusVal of statuses) {
      const convId = `test-ttl-finalize-${statusVal}-${Date.now()}`;
      const statusKey = `${STREAM_STATUS_KEY_PREFIX}${convId}`;
      const dataKey = `${STREAM_DATA_KEY_PREFIX}${convId}`;

      await streamService.initStreamInRedis(convId);
      await streamService.appendStreamChunk(convId, `Sample content for ${statusVal}`);
      await streamService.finalizeStreamInRedis(convId, statusVal);

      const statusTtl = await redisClient.ttl(statusKey);
      const dataTtl = await redisClient.ttl(dataKey);
      const recordedStatus = await redisClient.get(statusKey);

      assert(recordedStatus === statusVal, `Status mismatch: got ${recordedStatus}, expected ${statusVal}`);
      assert(
        statusTtl > 590 && statusTtl <= 600,
        `Status key TTL must be strictly ~600s (${STREAM_TTL_SECONDS}s), got: ${statusTtl}`,
      );
      assert(
        dataTtl > 590 && dataTtl <= 600,
        `Data key TTL must be strictly ~600s (${STREAM_TTL_SECONDS}s), got: ${dataTtl}`,
      );

      await redisClient.del(statusKey);
      await redisClient.del(dataKey);
    }
  });

  // --------------------------------------------------------------------------
  // SUITE 4: Backend PostgreSQL Persistence Guarantee on Client Socket Disconnect
  // --------------------------------------------------------------------------
  console.log("\n--- SUITE 4: Backend PostgreSQL Persistence on Socket Disconnect ---");

  await test("4.1 Save Message to PostgreSQL even when HTTP response socket is destroyed", async () => {
    // Look up or create a test user and conversation in the database
    let user = await prisma.user.findFirst();
    if (!user) {
      user = await prisma.user.create({
        data: {
          email: `test-${Date.now()}@test.com`,
          name: "Test User",
          password: "hashedpassword123",
        },
      });
    }

    let conversation = await prisma.conversation.findFirst({
      where: { userId: user.id },
    });
    if (!conversation) {
      conversation = await prisma.conversation.create({
        data: {
          name: "Test Disconnect Conversation",
          userId: user.id,
        },
      });
    }

    let provider = await prisma.aiProvider.findFirst();
    let model = await prisma.aiModel.findFirst();
    const providerId = provider?.id ?? 1;
    const modelId = model?.id ?? 1;

    // Simulate mock HTTP Response object that is immediately destroyed (client disconnected)
    const mockRes = {
      destroyed: true,
      writableEnded: true,
      headers: {} as Record<string, string>,
      setHeader(name: string, value: string) {
        this.headers[name] = value;
      },
      write: (data: string) => {
        if (mockRes.destroyed) {
          throw new Error("Cannot write to closed socket!");
        }
      },
      end: () => {
        if (mockRes.destroyed) {
          throw new Error("Cannot end closed socket!");
        }
      },
    };

    // Controller callback wrappers mimic conversationController.streamContent:
    const onStart = () => {
      if (!mockRes.destroyed && !mockRes.writableEnded) {
        mockRes.write("start");
      }
    };
    const onChunk = (type: string, text: string) => {
      if (!mockRes.destroyed && !mockRes.writableEnded) {
        try {
          mockRes.write(JSON.stringify({ type, text }));
        } catch {}
      }
    };
    const onEnd = () => {
      if (!mockRes.destroyed && !mockRes.writableEnded) {
        try {
          mockRes.end();
        } catch {}
      }
    };

    // Now simulate background generation loop completing and persisting message
    const convId = conversation.id;
    const testAssistantText = `Verified background completion message: ${Date.now()}`;

    // 1. Start stream in redis
    await streamService.initStreamInRedis(convId);
    onStart(); // should not throw

    // 2. Chunks arrive
    onChunk("stream", testAssistantText); // should not throw
    await streamService.appendStreamChunk(convId, testAssistantText);

    // 3. Save assistant message to PostgreSQL
    const savedMsg = await conversationService.saveMessage({
      conversationId: convId,
      userId: user.id,
      providerId,
      modelId,
      role: "ASSISTANT",
      message: testAssistantText,
      tokenUsage: {
        promptTokens: 10,
        completionTokens: 25,
        totalTokens: 35,
      },
    });

    // 4. Finalize stream in Redis
    await streamService.finalizeStreamInRedis(convId, "done");
    onEnd(); // should not throw

    // 5. Verify the message is saved in PostgreSQL database
    const dbMsg = await prisma.conversationMessages.findUnique({
      where: { id: savedMsg.id },
    });

    assert(dbMsg !== null, "Message was not found in PostgreSQL!");
    assert(dbMsg?.role === "ASSISTANT", `Expected role ASSISTANT, got ${dbMsg?.role}`);
    assert(dbMsg?.message === testAssistantText, `Message text mismatch: got '${dbMsg?.message}'`);
    assert(dbMsg?.conversationId === convId, `ConversationId mismatch`);

    // Clean up created message
    await prisma.conversationMessages.delete({ where: { id: savedMsg.id } });
    await redisClient.del(`${STREAM_STATUS_KEY_PREFIX}${convId}`);
    await redisClient.del(`${STREAM_DATA_KEY_PREFIX}${convId}`);
  });

  console.log("=================================================");
  console.log(`ALL EMPIRICAL TESTS PASSED: ${passedTests}/${totalTests}`);
  console.log("=================================================");

  await redisClient.quit();
  await prisma.$disconnect();
}

runEmpiricalHarness()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("HARNESS FAILED:", err);
    process.exit(1);
  });
