import assert from "node:assert/strict";
import JSZip from "jszip";
import { installNoExternalFetchTrap, isolateOfflineTestEnv } from "./offline-test-env.js";

isolateOfflineTestEnv();
const fetchTrap = installNoExternalFetchTrap("test-document-processing");

const [{ extractDocument, MAX_DOCUMENT_BYTES }, { sendResendEmail }] = await Promise.all([
  import("../src/documents/extract-document.js"),
  import("../src/email/resend-client.js"),
]);

async function makeDocx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  );
  zip.file(
    "word/document.xml",
    '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>PIOS DOCX fixture</w:t></w:r></w:p></w:body></w:document>'
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

function makePdf(): Buffer {
  const stream = "BT /F1 18 Tf 20 100 Td (PIOS PDF fixture) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${offset.toString().padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf);
}

async function main(): Promise<void> {
  const text = await extractDocument("notes.txt", "text/plain", Buffer.from("Local evidence text."));
  assert.equal(text.text, "Local evidence text.");
  assert.match(text.sha256, /^[0-9a-f]{64}$/);
  console.log("PASS bounded UTF-8 text extraction");

  const docx = await extractDocument(
    "profile.docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    await makeDocx()
  );
  assert.match(docx.text, /PIOS DOCX fixture/);
  assert.equal(docx.pageCount, null);
  console.log("PASS DOCX text extraction without HTML rendering");

  const pdf = await extractDocument("report.pdf", "application/pdf", makePdf());
  assert.match(pdf.text, /PIOS PDF fixture/);
  assert.equal(pdf.pageCount, 1);
  console.log("PASS text-based PDF extraction and page count");

  await assert.rejects(
    extractDocument("spoof.pdf", "text/plain", Buffer.from("not a PDF")),
    /matching file types/
  );
  await assert.rejects(
    extractDocument("empty.txt", "text/plain", Buffer.alloc(0)),
    /empty/
  );
  await assert.rejects(
    extractDocument("large.txt", "text/plain", Buffer.alloc(MAX_DOCUMENT_BYTES + 1)),
    /20 MB.*limit for Telegram incoming files/
  );
  await assert.rejects(
    extractDocument("binary.txt", "text/plain", Buffer.from([0xff, 0xfe])),
    TypeError
  );
  console.log("PASS malformed, spoofed, empty and oversized document rejection");

  let capturedHeaders: Headers | undefined;
  let capturedBody: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    capturedHeaders = new Headers(init?.headers);
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response("{}", { status: 200 });
  };
  try {
    await sendResendEmail({
      apiKey: "test-api-key",
      from: "PIOS <brief@example.com>",
      to: "owner@example.com",
      subject: "Test brief",
      text: "Stored evidence only.",
      idempotencyKey: "brief:2026-12-26:email",
    });
  } finally {
    fetchTrap.reinstall();
  }
  assert.equal(capturedHeaders?.get("authorization"), "Bearer test-api-key");
  assert.equal(capturedHeaders?.get("idempotency-key"), "brief:2026-12-26:email");
  assert.equal(capturedBody?.text, "Stored evidence only.");
  assert.equal(fetchTrap.getAttemptCount(), 0, "Expected 0 outbound fetch attempts");
  console.log("PASS Resend adapter request and idempotency key with mocked transport (0 outbound HTTP requests)");
}

main()
  .catch((error: unknown) => {
    console.error("document processing test failed:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    fetchTrap.restore();
  });
