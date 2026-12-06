import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { listZipEntries, readChatZip, readZipEntry } from "./zipRead.ts";

/** Monta um .zip de verdade (cabeçalhos locais, diretório central e fim), com cada arquivo armazenado (0) ou comprimido (8). */
function buildZip(files: Array<{ name: string; data: Buffer; deflate?: boolean }>) {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const body = file.deflate ? deflateRawSync(file.data) : file.data;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(file.deflate ? 8 : 0, 8);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(file.data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(file.deflate ? 8 : 0, 10);
    central.writeUInt32LE(body.length, 20); central.writeUInt32LE(file.data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const centralBuffer = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(centralBuffer.length, 12); end.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...locals, centralBuffer, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer;
}

test("lê o .zip exportado pelo WhatsApp: pega o texto da conversa e conta a mídia", async () => {
  const chat = "12/10/2026 14:32 - Maria: Oi, ainda está disponível?\n12/10/2026 14:40 - Corretor: Olá, Maria! Sim.\n";
  const zip = buildZip([
    { name: "Conversa do WhatsApp com Maria.txt", data: Buffer.from(chat, "utf8"), deflate: true },
    { name: "IMG-20261012-WA0001.jpg", data: Buffer.from([1, 2, 3, 4]) },
    { name: "PTT-20261012-WA0002.opus", data: Buffer.from([5, 6]) },
  ]);
  const result = await readChatZip(zip);
  assert.equal(result.text, chat);
  assert.equal(result.textFiles, 1);
  assert.equal(result.mediaFiles, 2);
});

test("iPhone: _chat.txt armazenado sem compressão também funciona", async () => {
  const zip = buildZip([{ name: "_chat.txt", data: Buffer.from("[12/10/26 14:32:10] Maria: oi\n", "utf8") }]);
  assert.match((await readChatZip(zip)).text, /Maria: oi/);
});

test("arquivo que não é .zip ou sem texto dentro dá erro claro", async () => {
  assert.throws(() => listZipEntries(new Uint8Array(50).buffer), /inválido/);
  await assert.rejects(readChatZip(buildZip([{ name: "foto.jpg", data: Buffer.from([1]) }])), /Não encontrei o texto/);
});

test("ZIP com tamanho descompactado real superior ao declarado é bloqueado antes de ocupar memória", async () => {
  const zip = buildZip([{ name: "_chat.txt", data: Buffer.alloc(12_000, 65), deflate: true }]);
  const view = new DataView(zip);
  for (let index = 0; index < zip.byteLength - 46; index += 1) {
    if (view.getUint32(index, true) === 0x02014b50) {
      view.setUint32(index + 24, 128, true); // Tamanho declarado falsificado.
      break;
    }
  }
  const entry = listZipEntries(zip)[0]!;
  assert.equal(entry.size, 128);
  await assert.rejects(readZipEntry(zip, entry, 512), /grande demais/);
});

test("ZIP normal continua legível e com apenas uma mensagem de texto", async () => {
  const raw = "31/10/2026 09:00 - Corretor: Posso agendar uma visita?";
  const zip = buildZip([{ name: "_chat.txt", data: Buffer.from(raw, "utf8"), deflate: true }]);
  assert.equal((await readChatZip(zip)).text, raw);
});
