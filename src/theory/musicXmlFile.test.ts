import { describe, expect, it } from "vitest";
import { MAX_MUSIC_XML_BYTES, readMusicXmlFile } from "./musicXmlFile";

const score = (parts = "<part id=\"P1\"><measure number=\"1\"><attributes/></measure></part>") => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise xmlns="http://www.musicxml.org/ns/musicxml" version="4.0"><work><work-title>Prueba</work-title></work>
<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>${parts}</score-partwise>`;
const bytes = (xml: string) => new TextEncoder().encode(xml);

describe("readMusicXmlFile", () => {
  it("lee un score namespaced, título, nombre e incluye los elementos de compás", () => {
    const result = readMusicXmlFile(bytes(score()));
    expect(result.title).toBe("Prueba");
    expect(result.parts).toHaveLength(1);
    expect(result.parts[0]).toMatchObject({ id: "P1", name: "Piano" });
    expect(result.parts[0].measures[0].localName).toBe("measure");
  });

  it("tolera la declaración pública estándar sin cargarla", () => {
    const xml = score().replace("<score-partwise", '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd"><score-partwise');
    expect(readMusicXmlFile(bytes(xml)).parts).toHaveLength(1);
  });

  it.each([
    ["MXL", new Uint8Array([0x50, 0x4b, 3, 4])],
    ["UTF-8 inválido", new Uint8Array([0xc3, 0x28])],
  ])("rechaza %s", (_label, input) => expect(() => readMusicXmlFile(input)).toThrow("MusicXML inválido"));

  it("rechaza tamaño excesivo, DTD con entidad y entidad no estándar", () => {
    expect(() => readMusicXmlFile(new Uint8Array(MAX_MUSIC_XML_BYTES + 1))).toThrow(/2 MiB/);
    expect(() => readMusicXmlFile(bytes(`<!DOCTYPE score-partwise [<!ENTITY x SYSTEM "file:///etc/passwd">]>${score()}`))).toThrow(/DTD internos/);
    expect(() => readMusicXmlFile(bytes(score().replace("Prueba", "&custom;")))).toThrow(/entidad XML/);
  });

  it("rechaza XML inválido y raíces ajenas", () => {
    expect(() => readMusicXmlFile(bytes("<score-partwise>"))).toThrow(/malformada/);
    expect(() => readMusicXmlFile(bytes(score().replaceAll("score-partwise", "score-timewise")))).toThrow(/solo se admite/);
  });

  it("exige IDs únicos y partes correspondientes al part-list", () => {
    expect(() => readMusicXmlFile(bytes(score().replace("</part-list>", '<score-part id="P1"><part-name>Otro</part-name></score-part></part-list>')))).toThrow(/IDs de parte/);
    expect(() => readMusicXmlFile(bytes(score().replace('id="P1"><measure', 'id="P2"><measure')))).toThrow(/coincidir/);
  });

  it("limita profundidad, nodos y cantidad de compases", () => {
    const nested = `<x>${"<x>".repeat(64)}</x>`;
    expect(() => readMusicXmlFile(bytes(score().replace("<attributes/>", nested)))).toThrow(/profundidad/);
    const manyMeasures = Array.from({ length: 513 }, (_, i) => `<measure number="${i + 1}"/>`).join("");
    expect(() => readMusicXmlFile(bytes(score(`<part id="P1">${manyMeasures}</part>`)))).toThrow(/512 compases/);
    expect(() => readMusicXmlFile(bytes(score().replace("<attributes/>", "<x/>".repeat(100_000))))).toThrow(/máximo de nodos/);
  });
});
