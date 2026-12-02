// Pure smoke for src/lib/tests/check-answer.ts (roadmap Phase 3.1.3).
// Run: npx tsx scripts/check-answer-smoke.ts

import {
  checkAnswer,
  parseNumber,
  type QuestionForCheck,
} from "../src/lib/tests/check-answer";

let failed = 0;
function expect(label: string, got: unknown, want: unknown) {
  if (got !== want) {
    failed++;
    console.error(`FAIL ${label}: got ${String(got)}, want ${String(want)}`);
  }
}

const closed: QuestionForCheck = {
  kind: "closed",
  options: [
    { id: "a", isCorrect: false },
    { id: "b", isCorrect: true },
    { id: "c", isCorrect: false },
  ],
};
expect("closed correct", checkAnswer(closed, { optionId: "b" }), true);
expect("closed wrong", checkAnswer(closed, { optionId: "a" }), false);
expect("closed unknown id", checkAnswer(closed, { optionId: "zzz" }), false);
expect("closed empty", checkAnswer(closed, {}), false);
expect("closed null", checkAnswer(closed, { optionId: null }), false);

const text = (t: string, ...alts: string[]): QuestionForCheck => ({
  kind: "open",
  answers: [t, ...alts].map((x) => ({ text: x, matchMode: "text", tolerance: null })),
});
expect("text exact", checkAnswer(text("Toshkent"), { text: "Toshkent" }), true);
expect("text case", checkAnswer(text("Toshkent"), { text: "toshKENT" }), true);
expect("text trim", checkAnswer(text("Toshkent"), { text: "  Toshkent \n" }), true);
expect("text inner spaces", checkAnswer(text("a b"), { text: "a    b" }), true);
expect("text wrong", checkAnswer(text("Toshkent"), { text: "Samarqand" }), false);
expect("text empty", checkAnswer(text("x"), { text: "" }), false);
expect("text only spaces", checkAnswer(text(" "), { text: "   " }), false);
expect("text alt answer", checkAnswer(text("ha", "yes"), { text: "YES" }), true);
expect("text nfkc fullwidth", checkAnswer(text("abc"), { text: "ａｂｃ" }), true);

const num = (t: string, tolerance: number | null = null): QuestionForCheck => ({
  kind: "open",
  answers: [{ text: t, matchMode: "number", tolerance }],
});
expect("num exact", checkAnswer(num("12"), { text: "12" }), true);
expect("num comma", checkAnswer(num("0.5"), { text: "0,5" }), true);
expect("num fraction", checkAnswer(num("0.5"), { text: "1/2" }), true);
expect("num fraction expected", checkAnswer(num("1/3"), { text: "2/6" }), true);
expect("num negative", checkAnswer(num("-3"), { text: "-3" }), true);
expect("num unicode minus", checkAnswer(num("-3"), { text: "−3" }), true);
expect("num sign mismatch", checkAnswer(num("-3"), { text: "3" }), false);
expect("num leading plus", checkAnswer(num("3"), { text: "+3" }), true);
expect("num trailing zeros", checkAnswer(num("2"), { text: "2.000" }), true);
expect("num thousands space", checkAnswer(num("1000"), { text: "1 000" }), true);
expect("num float noise", checkAnswer(num("0.3"), { text: "0.1+0.2" }), false);
expect("num tolerance in", checkAnswer(num("3.14", 0.01), { text: "3.1416" }), true);
expect("num tolerance out", checkAnswer(num("3.14", 0.001), { text: "3.15" }), false);
expect("num not a number", checkAnswer(num("5"), { text: "besh" }), false);
expect("num div by zero", checkAnswer(num("1"), { text: "1/0" }), false);
expect("num empty", checkAnswer(num("0"), { text: "" }), false);
expect("num zero", checkAnswer(num("0"), { text: "0" }), true);
expect("num dot only", parseNumber("."), null);
expect("num leading dot", parseNumber(".5"), 0.5);
expect("num two commas", parseNumber("1,2,3"), null);
expect("num letters", parseNumber("1e3"), null);

if (failed > 0) {
  console.error(`\ncheck-answer smoke: ${failed} FAILED`);
  process.exit(1);
}
console.log("check-answer smoke: PASSED");
