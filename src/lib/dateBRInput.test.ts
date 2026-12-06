import { describe, expect, it } from "./testCompat.ts";
import {
  brazilianDateToISO,
  calendarDateToISO,
  isoToBrazilianDate,
  maskBrazilianDate,
  parseISOCalendarDate,
} from "./dateBRInput.ts";

describe("Campos de data brasileiros", () => {
  it("apresenta dd/mm/aaaa sem converter por UTC", () => {
    expect(isoToBrazilianDate("2026-10-23")).toBe("23/10/2026");
    expect(isoToBrazilianDate("2026-01-01")).toBe("01/01/2026");
  });

  it("salva as datas como ISO aceito pelo sistema", () => {
    expect(brazilianDateToISO("23/10/2026")).toBe("2026-10-23");
    expect(calendarDateToISO(new Date(2026, 9, 23))).toBe("2026-10-23");
  });

  it("rejeita dias e meses impossíveis", () => {
    expect(brazilianDateToISO("31/02/2026")).toBeNull();
    expect(brazilianDateToISO("00/01/2026")).toBeNull();
    expect(brazilianDateToISO("01/13/2026")).toBeNull();
    expect(parseISOCalendarDate("2026-02-29")).toBeUndefined();
  });

  it("respeita os anos bissextos", () => {
    expect(brazilianDateToISO("29/02/2028")).toBe("2028-02-29");
    expect(brazilianDateToISO("29/02/2027")).toBeNull();
  });

  it("aplica máscara de digitação sem trocar mês e dia", () => {
    expect(maskBrazilianDate("23102026")).toBe("23/10/2026");
    expect(maskBrazilianDate("23/10/2026")).toBe("23/10/2026");
    expect(maskBrazilianDate("2310")).toBe("23/10");
  });
});
