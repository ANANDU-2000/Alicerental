import { describe, expect, it } from "vitest";
import { rupeesInWords } from "./documents";

describe("rupeesInWords", () => {
  it("uses Indian numbering", () => {
    expect(rupeesInWords(200000)).toBe("Rupees Two Thousand Only");
    expect(rupeesInWords(45000000)).toBe("Rupees Four Lakh Fifty Thousand Only");
    expect(rupeesInWords(123456789)).toBe("Rupees Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Eighty Nine Paise Only");
    expect(rupeesInWords(1500000000)).toBe("Rupees One Crore Fifty Lakh Only");
  });
  it("handles zero and teens", () => {
    expect(rupeesInWords(0)).toBe("Rupees Zero Only");
    expect(rupeesInWords(1115)).toBe("Rupees Eleven and Fifteen Paise Only");
  });
});
