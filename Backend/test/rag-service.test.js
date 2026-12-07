import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createRagService,
  InMemoryVectorStore,
} from '../src/services/rag.service.js';

const documentRoot = fileURLToPath(new URL('../docs/', import.meta.url));
const businessId = String(Date.now());
const anotherBusinessId = String(BigInt(businessId) + 1n);

function mockedEmbedTexts(texts) {
  return texts.map((text) => (
    text.trim().toLowerCase() === 'no match' ? [0, 1] : [1, 0]
  ));
}

function service(overrides = {}) {
  return createRagService({
    documentRoot,
    embedTexts: mockedEmbedTexts,
    chunking: { chunkChars: 500, overlapChars: 60 },
    ...overrides,
  });
}

test('ingests an existing project document and returns source-referenced matches', async () => {
  const rag = service();
  const indexed = await rag.ingestDocument({
    businessId,
    relativePath: 'analytics-api.md',
  });

  assert.ok(indexed.chunk_count > 1);
  assert.match(indexed.document_id, /^[a-f0-9]{64}$/);

  const result = await rag.retrieve({
    businessId,
    question: 'sales revenue',
    topK: 5,
    minimumSimilarity: 0.5,
  });

  assert.equal(result.status, 'retrieved');
  assert.ok(result.chunks.length > 0);
  assert.ok(result.chunks.every((chunk) => chunk.business_id === businessId));
  assert.ok(result.chunks.every((chunk) => chunk.document_id === indexed.document_id));
  assert.ok(result.chunks.every((chunk) => chunk.source.path === 'analytics-api.md'));
  assert.ok(result.chunks.every((chunk) => (
    chunk.source.start_char < chunk.source.end_char
  )));
});

test('retrieval and deletion remain scoped to the requested business', async () => {
  const rag = service();
  const firstIndex = await rag.ingestDocument({
    businessId,
    relativePath: 'analytics-api.md',
  });
  const secondIndex = await rag.ingestDocument({
    businessId: anotherBusinessId,
    relativePath: 'analytics-api.md',
  });

  const firstResults = await rag.retrieve({
    businessId,
    question: 'sales revenue',
    minimumSimilarity: 0.5,
  });
  assert.ok(firstResults.chunks.every((chunk) => chunk.business_id === businessId));

  const deletion = rag.deleteDocument({
    businessId,
    documentId: firstIndex.document_id,
  });
  assert.equal(deletion.deleted_chunks, firstIndex.chunk_count);
  assert.equal(
    (await rag.retrieve({
      businessId,
      question: 'sales revenue',
      minimumSimilarity: 0.5,
    })).status,
    'no_documents',
  );
  assert.equal(
    (await rag.retrieve({
      businessId: anotherBusinessId,
      question: 'sales revenue',
      minimumSimilarity: 0.5,
    })).status,
    'retrieved',
  );
  assert.equal(secondIndex.document_id, firstIndex.document_id);
});

test('returns explicit statuses for an empty index and no relevant matches', async () => {
  let embeddingCalls = 0;
  const rag = service({
    embedTexts: async (texts) => {
      embeddingCalls += 1;
      return mockedEmbedTexts(texts);
    },
  });

  assert.deepEqual(
    await rag.retrieve({
      businessId,
      question: 'sales revenue',
      minimumSimilarity: 0.5,
    }),
    { status: 'no_documents', chunks: [] },
  );
  assert.equal(embeddingCalls, 0);

  await rag.ingestDocument({ businessId, relativePath: 'analytics-api.md' });
  assert.equal(
    (await rag.retrieve({
      businessId,
      question: 'no match',
      minimumSimilarity: 0.5,
    })).status,
    'no_relevant_documents',
  );
});

test('re-indexing replaces the document and a failed update preserves the prior index', async () => {
  const vectorStore = new InMemoryVectorStore();
  let failEmbedding = false;
  const rag = service({
    vectorStore,
    embedTexts: async (texts) => {
      if (failEmbedding) return [];
      return mockedEmbedTexts(texts);
    },
  });
  const firstIndex = await rag.ingestDocument({
    businessId,
    relativePath: 'analytics-api.md',
  });
  const repeatedIndex = await rag.ingestDocument({
    businessId,
    relativePath: 'analytics-api.md',
  });
  assert.equal(repeatedIndex.document_id, firstIndex.document_id);
  assert.equal(repeatedIndex.chunk_count, firstIndex.chunk_count);

  failEmbedding = true;
  await assert.rejects(
    rag.ingestDocument({ businessId, relativePath: 'analytics-api.md' }),
    /unexpected result count/,
  );
  failEmbedding = false;

  const result = await rag.retrieve({
    businessId,
    question: 'sales revenue',
    minimumSimilarity: 0.5,
  });
  assert.equal(result.status, 'retrieved');
  assert.ok(result.chunks.every((chunk) => chunk.document_id === firstIndex.document_id));
});

test('rejects invalid business IDs, unsupported files, path escapes, and invalid retrieval inputs', async () => {
  const rag = service();

  await assert.rejects(
    rag.ingestDocument({ businessId: '0', relativePath: 'analytics-api.md' }),
    /positive database ID/,
  );
  await assert.rejects(
    rag.ingestDocument({ businessId, relativePath: 'unknown.sql' }),
    /Only UTF-8 Markdown and plain-text/,
  );
  await assert.rejects(
    rag.ingestDocument({
      businessId,
      relativePath: '../forecasting/requirements.txt',
    }),
    /inside the configured document root/,
  );
  await assert.rejects(
    rag.retrieve({ businessId, question: '   ', minimumSimilarity: 0.5 }),
    /question must contain/,
  );
  await assert.rejects(
    rag.retrieve({ businessId, question: 'sales revenue' }),
    /minimumSimilarity must be provided/,
  );
});
