export const MAX_MUSIC_XML_BYTES = 2_097_152;
const MAX_XML_DEPTH = 64;
const MAX_XML_NODES = 100_000;
const MAX_PARTS = 64;
const MAX_MEASURES = 512;
const STANDARD_MUSICXML_DOCTYPE = /^<!DOCTYPE\s+score-partwise\s+PUBLIC\s+["']-\/\/Recordare\/\/DTD MusicXML [0-9.]+ Partwise\/\/EN["']\s+["']https?:\/\/www\.musicxml\.(?:com|org)\/dtds\/partwise\.dtd["']\s*>$/i;

export type MusicXmlPart = { id: string; name: string; measures: Element[] };
export type MusicXmlScore = { title: string; parts: MusicXmlPart[] };

const fail = (detail: string): never => { throw new Error(`Archivo MusicXML inválido: ${detail}`); };

function decodeUtf8(bytes: Uint8Array): string {
  if (bytes.length > MAX_MUSIC_XML_BYTES) fail("el archivo supera el máximo de 2 MiB");
  if (bytes.length >= 2 && ((bytes[0] === 0x50 && bytes[1] === 0x4b) || (bytes[0] === 0x4d && bytes[1] === 0x5a))) fail("los archivos MXL comprimidos no están admitidos");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    return fail("el contenido no es UTF-8 válido");
  }
}

function removeStandardDoctype(xml: string): string {
  if (!/<!DOCTYPE\b/i.test(xml)) return xml;
  const match = xml.match(/<!DOCTYPE\b[^>]*>/i);
  if (!match) return fail("no se permiten DTD internos ni referencias externas");
  const doctype = match[0];
  const doctypeStart = xml.indexOf(doctype);
  if (!STANDARD_MUSICXML_DOCTYPE.test(doctype) || xml.slice(doctypeStart + doctype.length).includes("<!DOCTYPE")) {
    fail("no se permiten DTD internos ni referencias externas");
  }
  return xml.slice(0, doctypeStart) + xml.slice(doctypeStart + doctype.length);
}

function validateEntities(xml: string): void {
  const withoutMarkup = xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g, "");
  if (/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/i.test(withoutMarkup)) fail("se encontró una entidad XML no permitida");
}

function enforceXmlShape(xml: string): void {
  const tokens = xml.match(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<[^>]*>/g) ?? [];
  let shape = { depth: 0, nodes: 0 };
  for (const token of tokens) {
    shape = countElementToken(token, shape);
    if (shape.depth > MAX_XML_DEPTH) fail("el documento supera la profundidad máxima");
    if (shape.nodes > MAX_XML_NODES) fail("el documento supera el máximo de nodos");
  }
  if (shape.depth !== 0) fail("la estructura XML está malformada");
}

function countElementToken(token: string, shape: { depth: number; nodes: number }): { depth: number; nodes: number } {
  if (isXmlNonElementToken(token)) return shape;
  if (token.startsWith("</")) {
    const depth = shape.depth - 1;
    if (depth < 0) fail("la estructura XML está malformada");
    return { depth, nodes: shape.nodes };
  }
  return { depth: shape.depth + Number(!token.endsWith("/>")), nodes: shape.nodes + 1 };
}

function isXmlNonElementToken(token: string): boolean {
  return token.startsWith("<!--") || token.startsWith("<![CDATA[") || token.startsWith("<?") || token.startsWith("<!");
}

function children(parent: Element, name: string): Element[] {
  return Array.from(parent.children).filter((child) => child.localName === name);
}

function firstChild(parent: Element, name: string): Element | undefined { return children(parent, name)[0]; }

function readDeclaredParts(partList: Element): Map<string, string> {
  const scoreParts = children(partList, "score-part");
  if (scoreParts.length === 0 || scoreParts.length > MAX_PARTS) fail("la cantidad de partes está fuera de rango");
  const declared = new Map<string, string>();
  for (const item of scoreParts) {
    const id = item.getAttribute("id")?.trim() ?? "";
    if (!id || declared.has(id)) fail("los IDs de parte deben ser únicos y no vacíos");
    declared.set(id, firstChild(item, "part-name")?.textContent?.trim() || id);
  }
  return declared;
}

function readParts(root: Element, declared: Map<string, string>): MusicXmlPart[] {
  const parts: MusicXmlPart[] = [];
  const seen = new Set<string>();
  for (const element of children(root, "part")) {
    const id = element.getAttribute("id")?.trim() ?? "";
    if (!declared.has(id) || seen.has(id)) fail("las partes deben coincidir con part-list y tener IDs únicos");
    const measures = children(element, "measure");
    if (measures.length > MAX_MEASURES) fail("una parte supera el máximo de 512 compases");
    const name = declared.get(id);
    if (name === undefined) return fail("falta el nombre de una parte declarada");
    parts.push({ id, name, measures });
    seen.add(id);
  }
  if (parts.length !== declared.size) fail("part-list y las partes del documento no coinciden");
  return parts;
}

function readTitle(root: Element): string {
  const workTitle = firstChild(firstChild(root, "work") ?? root, "work-title")?.textContent?.trim();
  const movementTitle = firstChild(root, "movement-title")?.textContent?.trim();
  return workTitle || movementTitle || "";
}

function readScore(document: Document): MusicXmlScore {
  const root = document.documentElement;
  if (root.localName !== "score-partwise") fail("solo se admite score-partwise");
  const partList = firstChild(root, "part-list");
  if (!partList) return fail("falta part-list");
  const declared = readDeclaredParts(partList);
  return { title: readTitle(root), parts: readParts(root, declared) };
}

/** Parses bounded local UTF-8 MusicXML without resolving DTDs, entities, or external references. */
export function readMusicXmlFile(bytes: Uint8Array): MusicXmlScore {
  const xml = removeStandardDoctype(decodeUtf8(bytes));
  validateEntities(xml);
  enforceXmlShape(xml);
  if (typeof DOMParser === "undefined") fail("DOMParser no está disponible");
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) fail("el XML está malformado");
  return readScore(document);
}
