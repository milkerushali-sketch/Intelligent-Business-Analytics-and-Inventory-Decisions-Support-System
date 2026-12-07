import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

const BIGINT_MAX = 9223372036854775807n;
const MAX_DOCUMENT_BYTES = 1_000_000;
const MAX_QUESTION_CHARS = 2000;
const MAX_TOP_K = 10;
const DEFAULT_CHUNK_CHARS = 1200;
const DEFAULT_OVERLAP_CHARS = 160;
const SUPPORTED_EXTENSIONS = new Set(['.md', '.txt']);

function validateBusinessId(value) {
  if (
    typeof value !== 'string'
    || !/^[1-9]\d{0,18}$/.test(value)
    || BigInt(value) > BIGINT_MAX
  ) {
    throw new TypeError('businessId must be a positive database ID.');
  }
  return value;
}

function validateDocumentId(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) {
    throw new TypeError('documentId must be a generated document identifier.');
  }
  return value;
}

function validateVector(value) {
  if (
    !Array.isArray(value)
    || value.length === 0
    || value.length > 8192
    || !value.every((component) => (
      typeof component === 'number' && Number.isFinite(component)
    ))
  ) {
    throw new TypeError('Embedding vectors must contain finite numeric values.');
  }
  const magnitude = Math.hypot(...value);
  if (magnitude === 0) {
    throw new TypeError('Embedding vectors must have non-zero magnitude.');
  }
  return value.slice();
}

function validateEmbeddingBatch(vectors, expectedCount) {
  if (!Array.isArray(vectors) || vectors.length !== expectedCount) {
    throw new TypeError('Embedding provider returned an unexpected result count.');
  }
  const validated = vectors.map(validateVector);
  const dimensions = new Set(validated.map((vector) => vector.length));
  if (dimensions.size !== 1) {
    throw new TypeError('Embedding provider returned inconsistent vector dimensions.');
  }
  return validated;
}

async function extractDocument(documentRoot, relativePath) {
  if (
    typeof relativePath !== 'string'
    || !relativePath.trim()
    || path.isAbsolute(relativePath)
  ) {
    throw new TypeError('relativePath must name a supported document under the configured root.');
  }

  const extension = path.extname(relativePath).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.has(extension)) {
    throw new TypeError('Only UTF-8 Markdown and plain-text documents are supported.');
  }

  const resolvedRoot = await realpath(documentRoot);
  const candidatePath = path.resolve(resolvedRoot, relativePath);
  const resolvedPath = await realpath(candidatePath);
  const pathFromRoot = path.relative(resolvedRoot, resolvedPath);
  if (
    !pathFromRoot
    || pathFromRoot === '..'
    || pathFromRoot.startsWith(`..${path.sep}`)
    || path.isAbsolute(pathFromRoot)
  ) {
    throw new TypeError('Document path must remain inside the configured document root.');
  }

  const fileStats = await stat(resolvedPath);
  if (!fileStats.isFile() || fileStats.size > MAX_DOCUMENT_BYTES) {
    throw new TypeError('Document must be a file no larger than 1 MB.');
  }

  const contents = await readFile(resolvedPath);
  const text = contents.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(contents)) {
    throw new TypeError('Document must contain valid UTF-8 text.');
  }
  if (!text.trim() || text.includes('\u0000')) {
    throw new TypeError('Document must contain non-empty text.');
  }

  return {
    text: text.replace(/\r\n?/g, '\n').trim(),
    sourcePath: pathFromRoot.split(path.sep).join('/'),
    sourceName: path.basename(resolvedPath),
  };
}

function chunkText(
  text,
  {
    documentId,
    sourcePath,
    sourceName,
    chunkChars = DEFAULT_CHUNK_CHARS,
    overlapChars = DEFAULT_OVERLAP_CHARS,
  },
) {
  if (
    !Number.isInteger(chunkChars)
    || chunkChars < 128
    || chunkChars > 10_000
    || !Number.isInteger(overlapChars)
    || overlapChars < 0
    || overlapChars >= chunkChars
  ) {
    throw new RangeError('Chunk size and overlap are outside supported limits.');
  }

  const chunks = [];
  let start = 0;
  while (start < text.length) {
    const hardEnd = Math.min(start + chunkChars, text.length);
    let end = hardEnd;
    if (hardEnd < text.length) {
      const lineBreak = text.lastIndexOf('\n', hardEnd);
      const space = text.lastIndexOf(' ', hardEnd);
      const boundary = Math.max(lineBreak, space);
      if (boundary > start + Math.floor(chunkChars / 2)) end = boundary;
    }

    const rawChunk = text.slice(start, end);
    const leadingWhitespace = rawChunk.length - rawChunk.trimStart().length;
    const trailingWhitespace = rawChunk.length - rawChunk.trimEnd().length;
    const content = rawChunk.trim();
    if (content) {
      const chunkIndex = chunks.length;
      chunks.push({
        business_id: null,
        document_id: documentId,
        chunk_id: `${documentId}:${chunkIndex}`,
        source_path: sourcePath,
        source_name: sourceName,
        chunk_index: chunkIndex,
        start_char: start + leadingWhitespace,
        end_char: end - trailingWhitespace,
        text: content,
      });
    }

    if (end === text.length) break;
    start = Math.max(start + 1, end - overlapChars);
  }
  return chunks;
}

function cosineSimilarity(left, right) {
  if (left.length !== right.length) {
    throw new TypeError('Query and document embedding dimensions do not match.');
  }
  let dotProduct = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (let index = 0; index < left.length; index += 1) {
    dotProduct += left[index] * right[index];
    leftMagnitude += left[index] ** 2;
    rightMagnitude += right[index] ** 2;
  }
  return dotProduct / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude));
}

export class InMemoryVectorStore {
  #chunks = new Map();

  replaceDocument({ businessId, documentId, chunks, embeddings }) {
    const business = validateBusinessId(businessId);
    const document = validateDocumentId(documentId);
    if (
      !Array.isArray(chunks)
      || chunks.length === 0
      || !Array.isArray(embeddings)
      || chunks.length !== embeddings.length
    ) {
      throw new TypeError('Each stored chunk must have exactly one embedding.');
    }

    const nextChunks = new Map(this.#chunks);
    for (const [key, chunk] of nextChunks) {
      if (chunk.business_id === business && chunk.document_id === document) {
        nextChunks.delete(key);
      }
    }
    for (const [index, chunk] of chunks.entries()) {
      const embedding = validateVector(embeddings[index]);
      nextChunks.set(
        JSON.stringify([business, document, chunk.chunk_index]),
        { ...chunk, business_id: business, embedding },
      );
    }
    this.#chunks = nextChunks;
    return chunks.length;
  }

  hasBusiness(businessId) {
    const business = validateBusinessId(businessId);
    for (const chunk of this.#chunks.values()) {
      if (chunk.business_id === business) return true;
    }
    return false;
  }

  search(businessId, queryVector, { topK, minimumSimilarity }) {
    const business = validateBusinessId(businessId);
    if (!Number.isInteger(topK) || topK < 1 || topK > MAX_TOP_K) {
      throw new RangeError(`topK must be between 1 and ${MAX_TOP_K}.`);
    }
    if (
      !Number.isFinite(minimumSimilarity)
      || minimumSimilarity < 0
      || minimumSimilarity > 1
    ) {
      throw new RangeError('minimumSimilarity must be between 0 and 1.');
    }
    const query = validateVector(queryVector);

    return [...this.#chunks.values()]
      .filter((chunk) => chunk.business_id === business)
      .map((chunk) => ({
        ...chunk,
        similarity: cosineSimilarity(query, chunk.embedding),
      }))
      .filter((chunk) => chunk.similarity >= minimumSimilarity)
      .sort((left, right) => (
        right.similarity - left.similarity
        || left.document_id.localeCompare(right.document_id)
        || left.chunk_index - right.chunk_index
      ))
      .slice(0, topK)
      .map(({ embedding, ...chunk }) => ({
        ...chunk,
        similarity: Number(chunk.similarity.toFixed(6)),
      }));
  }

  deleteDocument(businessId, documentId) {
    const business = validateBusinessId(businessId);
    const document = validateDocumentId(documentId);
    const nextChunks = new Map(this.#chunks);
    let deletedChunks = 0;
    for (const [key, chunk] of nextChunks) {
      if (chunk.business_id === business && chunk.document_id === document) {
        nextChunks.delete(key);
        deletedChunks += 1;
      }
    }
    this.#chunks = nextChunks;
    return deletedChunks;
  }
}

export function createRagService({
  documentRoot,
  embedTexts,
  vectorStore = new InMemoryVectorStore(),
  chunking = {},
}) {
  if (typeof documentRoot !== 'string' || !documentRoot.trim()) {
    throw new TypeError('An approved documentRoot is required.');
  }
  if (typeof embedTexts !== 'function') {
    throw new TypeError('An embedding provider must be supplied by the caller.');
  }

  return {
    async ingestDocument({ businessId, relativePath }) {
      const business = validateBusinessId(businessId);
      const document = await extractDocument(documentRoot, relativePath);
      const documentId = createHash('sha256')
        .update(document.sourcePath)
        .digest('hex');
      const chunks = chunkText(document.text, {
        ...chunking,
        documentId,
        sourcePath: document.sourcePath,
        sourceName: document.sourceName,
      }).map((chunk) => ({ ...chunk, business_id: business }));
      if (chunks.length === 0) {
        throw new TypeError('Document did not produce any text chunks.');
      }

      const embeddings = validateEmbeddingBatch(
        await embedTexts(chunks.map((chunk) => chunk.text)),
        chunks.length,
      );
      vectorStore.replaceDocument({
        businessId: business,
        documentId,
        chunks,
        embeddings,
      });
      return {
        business_id: business,
        document_id: documentId,
        source_path: document.sourcePath,
        chunk_count: chunks.length,
      };
    },

    async retrieve({
      businessId,
      question,
      topK = 5,
      minimumSimilarity,
    }) {
      const business = validateBusinessId(businessId);
      if (
        typeof question !== 'string'
        || !question.trim()
        || question.length > MAX_QUESTION_CHARS
      ) {
        throw new TypeError('question must contain 1 to 2000 characters.');
      }
      if (minimumSimilarity === undefined) {
        throw new TypeError('minimumSimilarity must be provided for retrieval.');
      }
      if (!Number.isInteger(topK) || topK < 1 || topK > MAX_TOP_K) {
        throw new RangeError(`topK must be between 1 and ${MAX_TOP_K}.`);
      }
      if (
        !Number.isFinite(minimumSimilarity)
        || minimumSimilarity < 0
        || minimumSimilarity > 1
      ) {
        throw new RangeError('minimumSimilarity must be between 0 and 1.');
      }
      if (!vectorStore.hasBusiness(business)) {
        return { status: 'no_documents', chunks: [] };
      }

      const [queryEmbedding] = validateEmbeddingBatch(
        await embedTexts([question.trim()]),
        1,
      );
      const chunks = vectorStore.search(business, queryEmbedding, {
        topK,
        minimumSimilarity,
      });
      return {
        status: chunks.length ? 'retrieved' : 'no_relevant_documents',
        chunks: chunks.map((chunk) => ({
          business_id: chunk.business_id,
          document_id: chunk.document_id,
          chunk_id: chunk.chunk_id,
          source: {
            path: chunk.source_path,
            name: chunk.source_name,
            chunk_index: chunk.chunk_index,
            start_char: chunk.start_char,
            end_char: chunk.end_char,
          },
          text: chunk.text,
          similarity: chunk.similarity,
        })),
      };
    },

    deleteDocument({ businessId, documentId }) {
      const business = validateBusinessId(businessId);
      const document = validateDocumentId(documentId);
      return {
        business_id: business,
        document_id: document,
        deleted_chunks: vectorStore.deleteDocument(business, document),
      };
    },
  };
}
